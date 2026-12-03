import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { compilePreset, importNativeSource } from '../openchamber/native-config/native-preset.mjs';
import { parse } from '../openchamber/native-config/native-primitives.mjs';
import { readBehaviorSettings, updateBehaviorSettings } from '../openchamber/service/behavior-settings.mjs';

const base = path.join(os.homedir(), '.cache/omo-coworkers-tests/layer-review-fixes');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
const plain = value => JSON.parse(JSON.stringify(value));
function fixture(config) {
  const root = fs.mkdtempSync(path.join(base, 'target-')), directory = fs.mkdtempSync(path.join(base, 'private-'));
  const file = path.join(root, 'oh-my-opencode-slim.jsonc'); fs.writeFileSync(file, JSON.stringify(config), { mode: 0o600 });
  return { root, directory, file, wb: new NativeWorkbench({ root, directory }) };
}
function save(wb, doc) {
  const s = wb.snapshot(); return wb.save({ expectedRevision: s.revision, mutationId: crypto.randomUUID(), layerRevision: s.layers.revision,
    text: JSON.stringify(doc), settings: { ...s.settings, allowGlobalWrites: true } });
}
function preview(wb) { return wb.preview({ revision: wb.snapshot().revision, mode: 'publish' }); }
const refused = (fn, code) => assert.throws(fn, error => error.code === code);

test('R1 exact Oracle agents/Council inputs remove omitted supported fields and replace entire permission while carrying only unknown extras', () => {
  const source = { agents: { oracle: { model: 'p/m', permission: { read: 'ask' } } } };
  const target = { preset: 'selected', presets: { selected: { agents: { oracle: { model: 'p/m', temperature: 0.9,
    permission: { bash: 'deny', read: 'allow' }, options: { private: 'keep' }, skills: ['old'], inheritModelFrom: 'session' } } } } };
  const result = compilePreset(JSON.stringify(source), JSON.stringify(target), { layered: true });
  assert.deepEqual(plain(parse(importNativeSource(result.text)).agents.oracle), { model: 'p/m', permission: { read: 'ask' }, options: { private: 'keep' } });
  const councilSource = { agents: { oracle: { model: 'p/m' } }, council: { presets: { default: { one: { model: 'p/m', permission: { read: 'ask' } } } } } };
  const councilTarget = { agents: { oracle: { model: 'p/m' } }, council: { presets: { default: { one: { model: 'p/m', temperature: 0.9,
    permission: { bash: 'deny', read: 'allow' }, secret: 'keep' } } } } };
  const council = compilePreset(JSON.stringify(councilSource), JSON.stringify(councilTarget), { layered: true });
  assert.deepEqual(plain(council.config.council.presets.default.one), { model: 'p/m', permission: { read: 'ask' }, secret: 'keep' });
  delete source.agents.oracle.permission;
  const omitted = compilePreset(JSON.stringify(source), JSON.stringify(target), { layered: true });
  assert.equal(parse(importNativeSource(omitted.text)).agents.oracle.permission, undefined);
  source.agents.oracle = { inheritModelFrom: 'session', skills: [] };
  const inherit = compilePreset(JSON.stringify(source), JSON.stringify(target), { layered: true });
  const actual = parse(importNativeSource(inherit.text)).agents.oracle;
  assert.equal(actual.model, undefined); assert.equal(actual.inheritModelFrom, 'session'); assert.deepEqual(actual.skills, []);
});

test('R1 real fixed candidate removes supported source omissions, preserves secrets privately opaque, and respects root authority/skills/model', () => {
  const { wb, file } = fixture({ preset: 'selected', presets: { selected: { agents: { oracle: { model: 'p/m',
    temperature: 0.9, permission: { bash: 'deny', read: 'allow' }, options: { private: 'UNPROJECTED_SECRET' } } } } } });
  save(wb, { agents: { oracle: { model: 'p/m', permission: { read: 'ask' } } } }); const p = preview(wb);
  assert.equal(JSON.stringify(p).includes('UNPROJECTED_SECRET'), false);
  for (const name of fs.readdirSync(wb.directory)) if (fs.statSync(path.join(wb.directory, name)).isFile())
    assert.equal(fs.readFileSync(path.join(wb.directory, name), 'utf8').includes('UNPROJECTED_SECRET'), false);
  assert.equal(wb.operation({ operationId: crypto.randomUUID(), previewId: p.previewId, revision: p.revision,
    diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: [] }).operation.state, 'applied');
  const effective = parse(importNativeSource(fs.readFileSync(file, 'utf8'))).agents.oracle;
  assert.equal(effective.temperature, undefined); assert.deepEqual(plain(effective.permission), { read: 'ask' });
  assert.equal(effective.options.private, 'UNPROJECTED_SECRET');
  for (const [source, root] of [
    [{ permission: { '*': 'deny' } }, { permission: { bash: 'allow' } }],
    [{ skills: ['keep'] }, { skills_remove: ['keep'] }],
    [{ inheritModelFrom: 'session' }, { model: 'p/root' }],
  ]) {
    assert.ok(compilePreset(JSON.stringify({ agents: { oracle: source } }), JSON.stringify({ agents: { oracle: root } }), { layered: true }));
    refused(() => compilePreset(JSON.stringify({ agents: { oracle: source } }), JSON.stringify({ agents: { oracle: root } })), 'ROOT_AGENT_OVERRIDES');
  }
});

test('R2 real previews expose atomic ordered top/nested permissions for agent and Council, with unchanged assets', () => {
  for (const [before, after] of [[{ '*': 'deny', bash: 'allow' }, { bash: 'allow', '*': 'deny' }],
    [{ bash: { '*': 'deny', 'git *': 'allow' } }, { bash: { 'git *': 'allow', '*': 'deny' } }]]) for (const kind of ['agent', 'council']) {
    const agent = permission => ({ model: 'p/m', permission });
    const source = permission => kind === 'agent' ? { agents: { oracle: agent(permission) } } :
      { agents: { oracle: { model: 'p/m' } }, council: { presets: { default: { one: agent(permission) } } } };
    const initial = source(before), config = { preset: 'omo-coworkers', presets: { 'omo-coworkers': { agents: initial.agents } },
      ...(initial.council ? { council: initial.council } : {}) };
    const { wb, file } = fixture(config);
    for (const resource of wb.promptResources.prompts) wb.native.atomic(resource.path, resource.text);
    save(wb, initial); const first = preview(wb); assert.deepEqual(first.changes, []);
    save(wb, source(after)); const second = preview(wb);
    assert.deepEqual(second.assets, first.assets); assert.ok(second.assets.every(asset => asset.beforeHash === asset.hash));
    assert.notEqual(second.candidateHash, first.candidateHash);
    const change = second.changes.find(item => item.keys.at(-1) === 'permission'); assert.ok(change);
    assert.equal(second.changes.length, 1); assert.equal(JSON.stringify(change.before), JSON.stringify(before));
    assert.equal(JSON.stringify(change.after), JSON.stringify(after));
    assert.equal(wb.operation({ operationId: crypto.randomUUID(), previewId: second.previewId, revision: second.revision,
      diffDigest: second.diffDigest, targetId: second.writeTarget.targetId, confirmations: [] }).operation.state, 'applied');
    const actual = parse(importNativeSource(fs.readFileSync(file, 'utf8')));
    assert.equal(JSON.stringify(kind === 'agent' ? actual.agents.oracle.permission : actual.council.presets.default.one.permission), JSON.stringify(after));
  }
});

test('R3 save and replacement receipts bind validated baseline despite native/behavior commit-window drift; retry/replay never mint fresh tokens', () => {
  for (const kind of ['save', 'importNative', 'resetDefaults', 'adoptLayers']) for (const drift of ['native', 'behavior']) {
    const { wb, root, file } = fixture({ preset: 'selected', presets: { selected: { agents: { oracle: { model: 'p/m', temperature: 0.9 } } } } });
    if (kind === 'adoptLayers') { const meta = wb.read('metadata.json'); delete meta.provenance; meta.revision = 1; wb.put('metadata.json', meta); }
    const initial = wb.snapshot(), original = wb.commit.bind(wb); let committed = false;
    wb.commit = (...args) => {
      original(...args);
      if (!committed) {
        committed = true;
        if (drift === 'native') fs.writeFileSync(file, '{"preset":"selected","presets":{"selected":{"agents":{"oracle":{"model":"p/m","temperature":0.2}}}}}');
        else updateBehaviorSettings({ root, revision: readBehaviorSettings({ root }).revision, claudeGuardEnabled: false, vibeguardEnabled: true });
      }
    };
    const body = kind === 'save' ? { expectedRevision: initial.revision, mutationId: crypto.randomUUID(), text: initial.draft.text,
      settings: { ...initial.settings, allowGlobalWrites: true }, layerRevision: initial.layers.revision } :
      { expectedRevision: initial.revision, mutationId: crypto.randomUUID(), confirm: true, layerRevision: initial.layers.revision,
        ...(kind === 'adoptLayers' ? { choice: 'global' } : {}) };
    const receipt = wb[kind](body);
    assert.equal(receipt.layers.revision, initial.layers.revision);
    assert.equal(receipt.layers.lowerText, initial.layers.lowerText);
    assert.deepEqual(receipt.layers.global.behavior, initial.layers.global.behavior);
    const expectedTemperature = kind === 'resetDefaults' ? undefined : 0.9;
    assert.equal(parse(receipt.draft.text).agents.oracle.temperature, expectedTemperature);
    assert.equal(receipt.settings.vibeguardEnabled, false);
    if (kind !== 'resetDefaults') assert.deepEqual(receipt.layers.draft.nativeOverrides, []);
    assert.deepEqual(wb[kind](body), { ok: true, revision: receipt.revision, replayed: true });
    const savedProvenance = wb.read('metadata.json').provenance;
    // A follow-up gate-only save or an in-flight local edit with the receipt
    // baseline must fail before deriving any overrides from inherited memory.
    for (const edited of [false, true]) {
      const doc = parse(receipt.draft.text); if (edited) doc.agents.oracle.description = 'in-flight';
      refused(() => wb.save({ expectedRevision: receipt.revision, mutationId: crypto.randomUUID(), text: JSON.stringify(doc),
        settings: receipt.settings, layerRevision: receipt.layers.revision }), 'LAYER_REVISION_STALE');
    }
    assert.deepEqual(wb.read('metadata.json').provenance, savedProvenance);
    const fresh = wb.snapshot(); assert.notEqual(fresh.layers.revision, receipt.layers.revision);
    if (kind !== 'resetDefaults' && drift === 'native') assert.equal(parse(fresh.draft.text).agents.oracle.temperature, 0.2);
    if (drift === 'behavior') assert.equal(fresh.settings.vibeguardEnabled, true);
  }
});

test('R1/R2 installed 3.0.8 loader and actual native permission evaluator agree with layered removals and order-only changes', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT; if (!installed) return t.skip('OMO_SLIM_PACKAGE_ROOT must select installed 3.0.8');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, '3.0.8');
  const index = fs.readFileSync(path.join(installed, 'dist/index.js'), 'utf8');
  const rules = ['v1PermKeyToV2', 'adaptPermissions', 'normalizePattern', 'sourceVariants', 'patternMatches', 'evaluateRules'].map(name => {
    const found = index.match(new RegExp(`^function ${name}\\([^]*?^}`, 'm')); assert.ok(found, name); return found[0];
  });
  const defaults = index.match(/^var V2_DEFAULT_PERMISSIONS = \[[^]*?^\];/m); assert.ok(defaults);
  const ruleScript = defaults[0] + '\n' + rules.join('\n') + '\n({adaptPermissions,evaluateRules})';
  const { root } = fixture({});
  const script = `import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm';
    import {loadPluginConfig} from ${JSON.stringify(pathToFileURL(path.join(installed, 'dist/chunks/plugin-3x21gfn2.js')).href)};
    import {compilePreset} from ${JSON.stringify(new URL('../openchamber/native-config/native-preset.mjs', import.meta.url).href)};
    const {adaptPermissions,evaluateRules}=vm.runInNewContext(${JSON.stringify(ruleScript)});
    const file='oh-my-opencode-slim.jsonc';
    for(const [before,after] of [[{'*':'deny',bash:'allow'},{bash:'allow','*':'deny'}],[{bash:{'*':'deny','git *':'allow'}},{bash:{'git *':'allow','*':'deny'}}]]) {
      const target={preset:'selected',presets:{selected:{agents:{oracle:{model:'p/m',temperature:.9,permission:before,options:{private:'keep'}}}}},council:{presets:{default:{one:{model:'p/m',temperature:.9,permission:before,secret:'keep'}}}}};
      const source={agents:{oracle:{model:'p/m',permission:after}},council:{presets:{default:{one:{model:'p/m',permission:after}}}}};
      const candidate=compilePreset(JSON.stringify(source),JSON.stringify(target),{layered:true}); fs.writeFileSync(file,candidate.text);
      const actual=loadPluginConfig(process.cwd(),{silent:true});
      assert.equal(actual.agents.oracle.temperature,undefined); assert.equal(actual.agents.oracle.options.private,'keep');
      assert.equal(JSON.stringify(actual.agents.oracle.permission),JSON.stringify(after));
      assert.equal(evaluateRules(adaptPermissions(before),'shell','git status'),'allow');
      assert.equal(evaluateRules(adaptPermissions(actual.agents.oracle.permission),'shell','git status'),'deny');
      assert.equal(candidate.config.council.presets.default.one.temperature,undefined);
      assert.equal(JSON.stringify(candidate.config.council.presets.default.one.permission),JSON.stringify(after));
      assert.equal(candidate.config.council.presets.default.one.secret,'keep');
      assert.equal(actual.council.presets.default.one.temperature,undefined);
      // Pinned CouncillorConfigSchema transforms members to model/variant/prompt;
      // candidate preservation does not imply these extra fields execute there.
      assert.equal(actual.council.presets.default.one.permission,undefined);
      assert.equal(actual.council.presets.default.one.secret,undefined);
    }
    console.log('PASS installed loader: agent omissions/options; native evaluator: top/nested agent order allow -> deny; compiled Council order/extras preserved; loader strips Council permission/secret (no Council runtime authority claim)');`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8', timeout: 15000,
    env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, XDG_CONFIG_HOME: root, XDG_CACHE_HOME: root, XDG_DATA_HOME: root,
      XDG_STATE_HOME: root, OPENCODE_CONFIG_DIR: root, OPENCODE_DISABLE_PROJECT_CONFIG: '1', OMO_DISABLE_POSTHOG: '1' } });
  fs.writeFileSync(path.join(base, 'native-parity.log'), child.stdout + child.stderr);
  assert.equal(child.status, 0, child.stderr); assert.match(child.stdout, /PASS installed loader/);
});
