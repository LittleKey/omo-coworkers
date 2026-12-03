import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { parse, hash } from '../openchamber/native-config/native-primitives.mjs';
import { compilePreset, importNativeSource } from '../openchamber/native-config/native-preset.mjs';
import { rootOverlay } from '../openchamber/native-config/native-layers.mjs';
import { readBehaviorSettings } from '../openchamber/service/behavior-settings.mjs';

const base = path.join(os.homedir(), '.cache/omo-coworkers-tests/root-overlay');
fs.mkdirSync(base, { recursive: true });
function fixture(text) {
  const root = fs.mkdtempSync(path.join(base, 'target-')), directory = fs.mkdtempSync(path.join(base, 'private-'));
  const file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
  return { root, directory, file, wb: new NativeWorkbench({ root, directory }) };
}
function save(wb, text, settings = {}) {
  const s = wb.snapshot();
  return wb.save({ expectedRevision: s.revision, mutationId: crypto.randomUUID(), layerRevision: s.layers.revision,
    text, settings: { ...s.settings, ...settings } });
}
function publish(wb) {
  const p = wb.preview({ revision: wb.snapshot().revision, mode: 'publish' });
  assert.ok(p.warnings.some(item => item.code === 'ROOT_AGENT_OVERRIDES'));
  const result = wb.operation({ operationId: crypto.randomUUID(), previewId: p.previewId, revision: p.revision,
    diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: [] });
  assert.equal(result.operation.state, 'applied');
  return p;
}

test('root model remains byte-exact while unshadowed temperature publishes; source never imports root secrets or inherited intent', () => {
  const rootSpan = '"agents" : {"oracle": {"model" : "p/root", "options":{"secret":"ROOT_SECRET"}}}';
  const { wb, file } = fixture('// global\n{' + rootSpan + ',"preset":"selected","presets":{"selected":{"agents":{"oracle":{"model":"p/preset","temperature":0.1}}}}}');
  const s = wb.snapshot(), source = parse(s.draft.text);
  assert.equal(source.agents.oracle.model, 'p/preset');
  assert.equal(s.layers.global.config.agents.oracle.model, 'p/root');
  assert.equal(s.layers.effective.config.agents.oracle.model, 'p/root');
  assert.deepEqual(s.layers.draft.nativeOverrides, []);
  const locks = s.layers.rootOverlay.readonly.map(item => item.path.join('.'));
  assert.ok(locks.includes('agents.oracle.model')); assert.ok(locks.includes('agents.oracle.inheritModelFrom'));
  assert.ok(!locks.includes('agents.oracle.variant')); assert.ok(!locks.includes('agents.oracle.temperature'));
  source.agents.oracle.temperature = 0.6;
  const text = '// pending comment\r\n' + JSON.stringify({ ...source, privateUnknown: { keep: true } });
  save(wb, text, { allowGlobalWrites: true });
  const p = publish(wb), written = fs.readFileSync(file, 'utf8');
  assert.ok(written.includes(rootSpan));
  assert.equal(parse(written).presets['omo-coworkers'].agents.oracle.temperature, 0.6);
  assert.equal(parse(written).presets['omo-coworkers'].agents.oracle.options, undefined);
  assert.equal(parse(importNativeSource(written)).agents.oracle.model, 'p/root');
  assert.equal(parse(importNativeSource(written)).agents.oracle.temperature, 0.6);
  assert.ok(wb.snapshot().draft.text.startsWith('// pending comment\r\n'));
  assert.equal(parse(wb.snapshot().draft.text).privateUnknown.keep, true);
  assert.equal(JSON.stringify(p).includes('ROOT_SECRET'), false);
  assert.equal(JSON.stringify(wb.snapshot()).includes('ROOT_SECRET'), false);
  for (const name of fs.readdirSync(wb.directory)) if (fs.statSync(path.join(wb.directory, name)).isFile())
    assert.equal(fs.readFileSync(path.join(wb.directory, name), 'utf8').includes('ROOT_SECRET'), false);
});

test('existing layered explicit shadow intent and invalid JSONC survive; old contract token rejects without global drift', () => {
  const { wb, root } = fixture({ agents: { oracle: { model: 'p/root' } } });
  const original = wb.snapshot(), meta = wb.read('metadata.json');
  const explicit = [{ path: ['agents', 'oracle', 'model'], value: 'p/latent' }];
  meta.provenance.nativeOverrides = explicit; meta.revision = 1;
  wb.put('metadata.json', meta);
  const state = wb.snapshot();
  assert.equal(state.layers.mode, 'layered');
  assert.equal(parse(state.draft.text).agents.oracle.model, 'p/latent');
  assert.equal(state.layers.effective.config.agents.oracle.model, 'p/root');
  assert.deepEqual(state.layers.draft.nativeOverrides, explicit);
  const target = wb.target(), behavior = readBehaviorSettings({ root });
  const oldToken = hash(JSON.stringify({ targetId: target.targetId, targetHash: hash(target.text), defaultsHash: hash(wb.defaultText),
    behaviorRevision: behavior.revision, behavior: Object.fromEntries(['claudeGuardEnabled', 'vibeguardEnabled', 'staleReasoningEnabled'].map(key => [key, behavior[key]])),
    behaviorSource: behavior.source, available: true }));
  assert.notEqual(oldToken, original.layers.revision);
  assert.throws(() => wb.save({ expectedRevision: 1, mutationId: 'old_contract_token', layerRevision: oldToken,
    text: state.draft.text, settings: state.settings }), error => error.code === 'LAYER_REVISION_STALE');
  save(wb, '// invalid retained\n{');
  assert.equal(wb.snapshot().draft.text, '// invalid retained\n{');
  assert.deepEqual(wb.snapshot().layers.draft.nativeOverrides, explicit);
  assert.equal(wb.snapshot().layers.effective.config.agents.oracle.model, 'p/root');
  const equal = fixture({ agents: { oracle: { model: 'p/root' } } }).wb;
  const equalMeta = equal.read('metadata.json');
  equalMeta.revision = 1;
  equalMeta.provenance.nativeOverrides = [{ path: ['agents', 'oracle', 'model'], value: parse(equal.defaultText).agents.oracle.model }];
  equal.put('metadata.json', equalMeta);
  save(equal, equal.snapshot().draft.text);
  assert.deepEqual(equal.snapshot().layers.draft.nativeOverrides, equalMeta.provenance.nativeOverrides);
});

test('permission and skills groups retain merge semantics, alias sources, inheritance and independent variant locks', () => {
  const target = { agents: { explore: { model: 'p/alias', skills_add: ['root'], permission: { '*': 'ask' } },
    explorer: { inheritModelFrom: 'session', variant: 'high' } } };
  const source = { agents: { explorer: { model: 'p/base', temperature: 0.2, skills: ['base'],
    permission: { bash: { '*': 'allow', 'rm *': 'deny' }, read: 'allow' } } } };
  const result = compilePreset(JSON.stringify(source), JSON.stringify(target), { layered: true });
  const actual = parse(importNativeSource(result.text)).agents.explorer;
  assert.equal(actual.model, undefined); assert.equal(actual.inheritModelFrom, 'session');
  assert.equal(actual.temperature, 0.2); assert.deepEqual(actual.skills, ['base']); assert.deepEqual(actual.skills_add, ['root']);
  assert.equal(JSON.stringify(actual.permission), JSON.stringify({ read: 'allow', '*': 'ask', bash: { '*': 'ask', 'rm *': 'deny' } }));
  const overlay = rootOverlay(JSON.stringify(target), {});
  assert.ok(overlay.readonly.some(item => item.path.at(-1) === 'skills_remove' && item.sourcePaths.some(p => p.join('.') === 'agents.explore.skills_add')));
  assert.ok(overlay.readonly.some(item => item.path.at(-1) === 'permission'));
  assert.ok(overlay.readonly.some(item => item.path.at(-1) === 'variant'));
  assert.ok(!overlay.readonly.some(item => item.path.at(-1) === 'temperature'));
});

test('installed 3.0.8 loader matches real workbench publication and alias/permission/skills/inherit results', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT;
  if (!installed) return t.skip('OMO_SLIM_PACKAGE_ROOT must select installed 3.0.8');
  const target = { preset: 'selected', presets: { selected: { agents: { oracle: { model: 'p/base', temperature: 0.1 } } } },
    agents: { oracle: { model: 'p/root' } } };
  const { wb, root, file } = fixture(target), source = parse(wb.snapshot().draft.text);
  source.agents.oracle.temperature = 0.7; save(wb, JSON.stringify(source), { allowGlobalWrites: true }); publish(wb);
  const childScript = `import assert from 'node:assert/strict'; import fs from 'node:fs';
    import {loadPluginConfig} from ${JSON.stringify(pathToFileURL(path.join(installed, 'dist/chunks/plugin-3x21gfn2.js')).href)};
    const actual=loadPluginConfig(process.cwd(),{silent:true});
    assert.equal(actual.agents.oracle.model,'p/root'); assert.equal(actual.agents.oracle.temperature,0.7);
    fs.writeFileSync(${JSON.stringify(file)}, JSON.stringify({preset:'test',presets:{test:{agents:{explorer:{model:'p/base',temperature:.2,skills:['base'],permission:{bash:{'*':'allow','rm *':'deny'},read:'allow'}}}}},agents:{explore:{model:'p/alias',skills_add:['root'],permission:{'*':'ask'}},explorer:{inheritModelFrom:'session',variant:'high'}}}));
    const merged=loadPluginConfig(process.cwd(),{silent:true}).agents.explorer;
    assert.equal(merged.model,undefined); assert.equal(merged.inheritModelFrom,'session'); assert.equal(merged.temperature,.2);
    assert.deepEqual(merged.skills,['base']); assert.deepEqual(merged.skills_add,['root']);
    assert.equal(JSON.stringify(merged.permission),JSON.stringify({read:'allow','*':'ask',bash:{'*':'ask','rm *':'deny'}}));
    console.log('PASS native root overlay publication and directives');`;
  const child = spawnSync(process.execPath, ['--max-old-space-size=256', '--input-type=module', '-e', childScript], {
    cwd: root, encoding: 'utf8', timeout: 15000,
    env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, XDG_CONFIG_HOME: root, XDG_CACHE_HOME: root,
      XDG_DATA_HOME: root, XDG_STATE_HOME: root, OPENCODE_CONFIG_DIR: root, OPENCODE_DISABLE_PROJECT_CONFIG: '1', OMO_DISABLE_POSTHOG: '1' } });
  fs.writeFileSync(path.join(base, 'native-parity.log'), child.stdout + child.stderr);
  assert.equal(child.status, 0, child.stderr); assert.match(child.stdout, /PASS native root overlay/);
});

test('F1 resolves preset alias/canonical model inheritance before root in both insertion orders without rewriting private JSONC', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT;
  for (const reverse of [false, true]) {
    const entries = [['explore', { model: 'p/legacy' }], ['explorer', { inheritModelFrom: 'session' }]];
    const source = { agents: Object.fromEntries(reverse ? entries.toReversed() : entries) };
    const text = '// exact pending alias declarations\r\n' + JSON.stringify(source) + '\n';
    const target = '// root stays\n{"agents" : {"explorer":{"temperature":0.4}}}';
    const { wb, file, root } = fixture(target);
    save(wb, text, { allowGlobalWrites: true });
    const snapshot = wb.snapshot(), rawBefore = wb.readState().text;
    assert.equal(rawBefore, text);
    assert.equal(snapshot.draft.text, text);
    assert.equal(snapshot.layers.effective.config.agents.explorer.model, undefined);
    assert.equal(snapshot.layers.effective.config.agents.explorer.inheritModelFrom, 'session');
    assert.equal(snapshot.layers.effective.config.agents.explorer.temperature, 0.4);
    assert.equal(parse(snapshot.draft.text).agents.explore.model, 'p/legacy');
    assert.equal(parse(snapshot.draft.text).agents.explorer.inheritModelFrom, 'session');
    const compiled = compilePreset(text, target, { layered: true });
    assert.deepEqual(JSON.parse(JSON.stringify(parse(importNativeSource(compiled.text)).agents)), snapshot.layers.effective.config.agents);
    publish(wb);
    assert.equal(wb.readState().text, rawBefore);
    const written = fs.readFileSync(file, 'utf8');
    assert.ok(written.includes('"agents" : {"explorer":{"temperature":0.4}}'));
    assert.deepEqual(JSON.parse(JSON.stringify(parse(importNativeSource(written)).agents)), snapshot.layers.effective.config.agents);
    assert.throws(() => compilePreset('{"agents":{"explorer":{"model":"p/source"}}}',
      '{"agents":{"explorer":{"model":"p/root"}}}'), error => error.code === 'ROOT_AGENT_OVERRIDES');
    if (!installed) continue;
    const script = `import assert from 'node:assert/strict';
      import {loadPluginConfig} from ${JSON.stringify(pathToFileURL(path.join(installed, 'dist/chunks/plugin-3x21gfn2.js')).href)};
      const agents=loadPluginConfig(process.cwd(),{silent:true}).agents;
      assert.deepEqual(agents,${JSON.stringify(snapshot.layers.effective.config.agents)});
      assert.equal(agents.explorer.model,undefined); assert.equal(agents.explorer.inheritModelFrom,'session');
      assert.equal(agents.explorer.temperature,.4); console.log('PASS F1 native preset-first alias order ${reverse}');`;
    const child = spawnSync(process.execPath, ['--max-old-space-size=256', '--input-type=module', '-e', script], {
      cwd: root, encoding: 'utf8', timeout: 15000,
      env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, XDG_CONFIG_HOME: root, XDG_CACHE_HOME: root,
        XDG_DATA_HOME: root, XDG_STATE_HOME: root, OPENCODE_CONFIG_DIR: root, OPENCODE_DISABLE_PROJECT_CONFIG: '1', OMO_DISABLE_POSTHOG: '1' } });
    fs.writeFileSync(path.join(base, `f1-native-parity-${reverse}.log`), child.stdout + child.stderr);
    assert.equal(child.status, 0, child.stderr); assert.match(child.stdout, /PASS F1 native preset-first/);
  }
  if (!installed) t.skip('Core fixtures executed; installed parity requires OMO_SLIM_PACKAGE_ROOT');
});
