import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { parse, hash } from '../openchamber/native-config/native-primitives.mjs';
import { compilePreset } from '../openchamber/native-config/native-preset.mjs';
import { readBehaviorSettings, updateBehaviorSettings } from '../openchamber/service/behavior-settings.mjs';
import { createService } from '../openchamber/service/main.mjs';

const base = path.join(os.homedir(), '.cache/omo-coworkers-tests/config-layers');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
function fixture(config = {}) {
  const root = fs.mkdtempSync(path.join(base, 'global-')), directory = fs.mkdtempSync(path.join(base, 'private-'));
  const file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, typeof config === 'string' ? config : JSON.stringify(config), { mode: 0o600 });
  return { root, directory, file, wb: new NativeWorkbench({ root, directory }) };
}
function save(wb, change = value => value, settings = {}, extra = {}) {
  const s = wb.snapshot(), value = change(parse(s.draft.text));
  return wb.save({ expectedRevision: s.revision, mutationId: crypto.randomUUID(), layerRevision: s.layers.revision,
    text: typeof value === 'string' ? value : JSON.stringify(value), settings: { ...s.settings, ...settings }, ...extra });
}
function preview(wb) {
  const p = wb.preview({ revision: wb.snapshot().revision, mode: 'publish' });
  return { p, request: { operationId: crypto.randomUUID(), previewId: p.previewId, revision: p.revision,
    diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: [] } };
}
const refuses = (fn, code) => assert.throws(fn, error => error.code === code);

test('fresh inherits actual non-default editor fields and fills defaults with zero explicit overrides; no root/env secret import', () => {
  const { wb } = fixture({ agents: { oracle: { model: 'fixture/global', temperature: 0,
    prompt: 'global prompt', description: 'global description', skills_include_local: false, skills_add: [], skills_remove: [], permission: { '*': 'ask' },
    options: { privateOption: 'AGENT_SECRET' } }, custom: { model: 'fixture/custom', variant: 'high' } },
    acpAgents: { claude: { command: 'custom', env: { ANTHROPIC_MODEL: 'global', API_KEY: 'ENV_SECRET' } } },
    unrelated: 'ROOT_SECRET' });
  const s = wb.snapshot(), doc = s.layers.effective.config;
  assert.equal(doc.agents.oracle.model, 'fixture/global'); assert.equal(doc.agents.oracle.temperature, 0);
  assert.equal(doc.agents.oracle.skills_include_local, false); assert.equal(doc.agents.oracle.prompt, 'global prompt');
  assert.equal(doc.agents.custom.model, 'fixture/custom'); assert.ok(doc.agents.fixer.model);
  assert.equal(doc.acpAgents.claude.env.ANTHROPIC_MODEL, 'global');
  assert.deepEqual(doc.agents.oracle.skills_add, []);
  assert.equal(s.layers.mode, 'layered'); assert.deepEqual(s.layers.draft.nativeOverrides, []);
  assert.equal(s.settings.allowGlobalWrites, false);
  for (const secret of ['ROOT_SECRET', 'ENV_SECRET', 'AGENT_SECRET']) assert.equal(JSON.stringify(s).includes(secret), false);
});

test('explicit default differs from global; clear reveals global and later global follows without new overrides', () => {
  const { wb, file } = fixture({ preset: 'selected', presets: { selected: { agents: { oracle: { model: 'fixture/global' } } } } });
  const defaultModel = parse(wb.defaultText).agents.oracle.model;
  save(wb, doc => { doc.agents.oracle.model = defaultModel; return doc; });
  assert.ok(wb.snapshot().layers.draft.nativeOverrides.some(o => o.path.join('.') === 'agents.oracle.model' && o.value === defaultModel));
  save(wb, doc => { doc.agents.oracle.model = 'fixture/global'; return doc; });
  assert.deepEqual(wb.snapshot().layers.draft.nativeOverrides, []);
  fs.writeFileSync(file, '{"preset":"selected","presets":{"selected":{"agents":{"oracle":{"model":"fixture/later"}}}}}');
  assert.equal(parse(wb.snapshot().draft.text).agents.oracle.model, 'fixture/later');
});

test('token binds identity/hash/defaults/behavior; stale and old saves cannot mutate; frozen replay succeeds', () => {
  const { wb, file, root } = fixture(); const s = wb.snapshot();
  const body = { expectedRevision: 0, mutationId: 'frozen_mutation', text: s.draft.text, settings: s.settings, layerRevision: s.layers.revision };
  fs.writeFileSync(file, '{"unrelated":true}');
  refuses(() => wb.save(body), 'LAYER_REVISION_STALE'); assert.equal(wb.snapshot().revision, 0);
  refuses(() => wb.save({ ...body, layerRevision: undefined }), 'LAYER_REVISION_STALE');
  const current = wb.snapshot(); body.layerRevision = current.layers.revision; wb.save(body);
  fs.writeFileSync(file, '{}'); assert.equal(wb.save(body).replayed, true);
  const latest = wb.snapshot();
  updateBehaviorSettings({ root, revision: readBehaviorSettings({ root }).revision, claudeGuardEnabled: false, vibeguardEnabled: true });
  refuses(() => wb.save({ ...body, expectedRevision: latest.revision, mutationId: 'behavior_stale', layerRevision: latest.layers.revision }), 'LAYER_REVISION_STALE');
});

test('invalid autosave retains provenance across WAL/restart and valid correction restores explicit false/empty/absence', () => {
  const { wb, root, directory } = fixture({ preset: 'selected', presets: { selected: { agents: { oracle: { description: 'global', temperature: 1 } } } } });
  save(wb, doc => { doc.agents.oracle.description = 'private'; doc.agents.oracle.skills = []; doc.agents.oracle.skills_include_local = false;
    doc.privateExtra = { nullable: null, empty: '' }; delete doc.agents.oracle.temperature; return doc; });
  const explicit = wb.snapshot().layers.draft.nativeOverrides;
  assert.ok(explicit.some(item => item.omitted && item.path.join('.') === 'agents.oracle.temperature'));
  const s = wb.snapshot(); wb.save({ expectedRevision: s.revision, mutationId: 'invalid_autosave', text: '{', settings: s.settings, layerRevision: s.layers.revision });
  const restarted = new NativeWorkbench({ root, directory }); assert.equal(restarted.snapshot().draft.text, '{');
  assert.deepEqual(restarted.snapshot().layers.draft.nativeOverrides, explicit);
  assert.throws(() => preview(restarted));
  const atomic = restarted.disk.atomic.bind(restarted.disk);
  restarted.disk.atomic = (name, ...args) => { if (name === 'metadata.json') throw Error('fixture interruption'); return atomic(name, ...args); };
  const next = restarted.snapshot();
  assert.throws(() => restarted.save({ expectedRevision: next.revision, mutationId: 'wal_autosave', text: '{"agents":{"oracle":{"model":"fixture/wal"}}}', settings: next.settings, layerRevision: next.layers.revision }));
  const recovered = new NativeWorkbench({ root, directory }); assert.equal(parse(recovered.snapshot().draft.text).agents.oracle.model, 'fixture/wal');
  assert.equal(recovered.snapshot().revision, 3); assert.ok(recovered.read('metadata.json').provenance);
});

test('legacy raw survives and publication blocks until adoption with private backup; global choice inherits', () => {
  const { wb, root, directory } = fixture({ agents: { oracle: { model: 'fixture/global' } } });
  const text = '// legacy bytes\n{"agents":{"oracle":{"model":"fixture/legacy"}}}\n';
  const meta = wb.read('metadata.json'), beforeHash = meta.hash; delete meta.provenance; meta.revision = 1; meta.hash = hash(text); wb.commit(text, meta, beforeHash);
  const legacy = new NativeWorkbench({ root, directory }); const s = legacy.snapshot();
  assert.equal(s.layers.mode, 'legacy-unresolved'); assert.equal(s.draft.text, text);
  refuses(() => preview(legacy), 'LEGACY_LAYERS_UNRESOLVED');
  legacy.adoptLayers({ expectedRevision: 1, mutationId: 'adopt_saved', confirm: true, choice: 'saved', layerRevision: s.layers.revision });
  assert.equal(legacy.snapshot().layers.mode, 'layered'); assert.equal(parse(legacy.snapshot().draft.text).agents.oracle.model, 'fixture/legacy');
  assert.equal(fs.readFileSync(path.join(directory, 'native-v1/legacy-draft-backup.jsonc'), 'utf8'), text);
});

test('three behavior switches inherit and explicit overrides remain distinct from private OFF', () => {
  const { wb, root } = fixture();
  updateBehaviorSettings({ root, revision: readBehaviorSettings({ root }).revision, claudeGuardEnabled: true, confirmEnable: true, vibeguardEnabled: true, staleReasoningEnabled: true });
  assert.deepEqual(wb.snapshot().settings, { allowGlobalWrites: false, claudeGuardEnabled: true, vibeguardEnabled: true, staleReasoningEnabled: true });
  save(wb, doc => doc, { claudeGuardEnabled: false, vibeguardEnabled: false, staleReasoningEnabled: false });
  assert.deepEqual(wb.snapshot().layers.draft.behaviorOverrides, { claudeGuardEnabled: false, vibeguardEnabled: false, staleReasoningEnabled: false });
  save(wb, doc => doc, { claudeGuardEnabled: true, vibeguardEnabled: true, staleReasoningEnabled: true });
  assert.deepEqual(wb.snapshot().layers.draft.behaviorOverrides, {});
  assert.equal(wb.snapshot().settings.allowGlobalWrites, false);
});

test('fixed preview publishes default fills and preserves unknown selected effective options and Council fields without private persistence', () => {
  const global = { preset: 'child', presets: { parent: { agents: { oracle: { options: { customOption: 'SELECTED_SECRET' }, model: 'fixture/parent' } } },
    child: { extends: 'parent', agents: { fixer: { description: 'selected' } } } },
    council: { presets: { default: { extra: { model: 'fixture/seat', temperature: 0, secret: 'COUNCIL_SECRET' } } } }, unrelated: 'ROOT_SECRET' };
  const { wb, file, directory } = fixture(global);
  const s = wb.snapshot(), doc = parse(s.draft.text);
  assert.deepEqual(Object.keys(doc.council.presets.default), ['extra']); assert.equal(doc.council.presets.default.extra.temperature, 0);
  assert.equal(doc.agents.oracle.model, 'fixture/parent');
  save(wb, doc => doc, { allowGlobalWrites: true });
  const { p, request } = preview(wb);
  for (const secret of ['SELECTED_SECRET', 'COUNCIL_SECRET', 'ROOT_SECRET']) {
    assert.equal(JSON.stringify(p).includes(secret), false);
    for (const name of fs.readdirSync(path.join(directory, 'native-v1'))) if (fs.statSync(path.join(directory, 'native-v1', name)).isFile())
      assert.equal(fs.readFileSync(path.join(directory, 'native-v1', name), 'utf8').includes(secret), false);
  }
  save(wb, doc => { doc.agents.oracle.description = 'later'; return doc; });
  assert.equal(wb.operation(request).operation.state, 'applied');
  const target = parse(fs.readFileSync(file, 'utf8'));
  assert.equal(target.presets['omo-coworkers'].agents.oracle.options.customOption, 'SELECTED_SECRET');
  assert.equal(target.presets['omo-coworkers'].agents.oracle.description, undefined);
  assert.equal(target.council.presets.default.extra.secret, 'COUNCIL_SECRET');
  assert.equal(target.council.presets.default.extra.temperature, 0);
  assert.equal(target.presets['omo-coworkers'].agents.designer.model, parse(wb.defaultText).agents.designer.model);
  assert.equal(target.unrelated, 'ROOT_SECRET');
});

test('target/behavior drift rejects fixed operation and unsupported selected marketplace is finite unavailable', () => {
  const { wb, file } = fixture(); save(wb, doc => doc, { allowGlobalWrites: true }); const { request } = preview(wb);
  fs.writeFileSync(file, '{"different":true}'); refuses(() => wb.operation(request), 'CONFLICT');
  const other = fixture({ preset: 'market', presets: { market: { agents: { oracle: {} }, marketplace: { agents: ['external'] } } } });
  assert.equal(other.wb.snapshot().layers.global.available, false);
  refuses(() => preview(other.wb), 'GLOBAL_UNAVAILABLE');
});

test('explicit replacements bind token, import is supported global with fills and reset selects defaults', () => {
  const { wb } = fixture({ preset: 'selected', presets: { selected: { agents: { oracle: { model: 'fixture/global' } } } }, unrelated: 'secret' });
  const replace = (method, mutationId) => { const s = wb.snapshot(); return wb[method]({ expectedRevision: s.revision, mutationId, confirm: true, layerRevision: s.layers.revision }); };
  replace('resetDefaults', 'reset_defaults'); assert.equal(parse(wb.snapshot().draft.text).agents.oracle.model, parse(wb.defaultText).agents.oracle.model);
  assert.ok(wb.snapshot().layers.draft.nativeOverrides.length);
  replace('importNative', 'import_native'); assert.equal(parse(wb.snapshot().draft.text).agents.oracle.model, 'fixture/global');
  assert.deepEqual(wb.snapshot().layers.draft.nativeOverrides, []); assert.equal(parse(wb.snapshot().draft.text).unrelated, undefined);
});

test('layered compiler preserves JSONC sibling spans and roster removal, permission order and skill checks', () => {
  const target = '// kept\r\n{"unrelated" : {"value":3}, "agents":{"oracle":{"permission":{"*":"deny"}}}, "council":{"presets":{"default":{"gone":{"model":"fixture/a"},"stay":{"model":"fixture/b","extra":4}}}}}';
  const source = '{"agents":{"oracle":{"permission":{"*":"deny"},"skills":[]}},"council":{"presets":{"default":{"stay":{"model":"fixture/b"}}}}}';
  const candidate = compilePreset(source, target, { layered: true });
  assert.ok(candidate.text.startsWith('// kept\r\n')); assert.ok(candidate.text.includes('"unrelated" : {"value":3}'));
  assert.deepEqual(JSON.parse(JSON.stringify(candidate.config.council.presets.default)), { stay: { model: 'fixture/b', extra: 4 } });
  assert.equal(compilePreset('{"agents":{"oracle":{"permission":{"*":"allow"}}}}', target, { layered: true }).config.agents.oracle.permission['*'], 'deny');
});

test('invalid actual global is unavailable rather than silently absent; pinned schema limits remain unchanged', () => {
  for (const entry of [{ maxTokens: 7 }, { enabled: false }, { prompt: '' }, { description: '' }]) {
    const { wb, file } = fixture({ agents: { oracle: entry } });
    const before = fs.readFileSync(file, 'utf8'), s = wb.snapshot();
    assert.equal(s.layers.global.available, false); assert.ok(s.blockers.includes('INVALID_NATIVE_CONFIG'));
    refuses(() => preview(wb), 'GLOBAL_UNAVAILABLE'); assert.equal(fs.readFileSync(file, 'utf8'), before);
  }
});

test('preview rejects injected drift between resolution and pinning before persisting preview', () => {
  const { wb, file } = fixture({ agents: { oracle: { model: 'fixture/old' } } });
  save(wb, doc => doc, { allowGlobalWrites: true });
  const original = wb.target.bind(wb); let reads = 0;
  wb.target = () => { if (++reads === 2) fs.writeFileSync(file, '{"agents":{"oracle":{"model":"fixture/new"}}}'); return original(); };
  refuses(() => wb.preview({ revision: 1, mode: 'publish' }), 'LAYER_REVISION_STALE');
  assert.equal(wb.load('preview.json'), null); assert.equal(parse(fs.readFileSync(file, 'utf8')).agents.oracle.model, 'fixture/new');
});

test('missing behavior legacy-env changes bind layer token even with identical missing revision', () => {
  const previous = process.env.OMO_COWORKERS_ENABLE_CLAUDE_GUARD;
  try {
    delete process.env.OMO_COWORKERS_ENABLE_CLAUDE_GUARD;
    const { wb } = fixture(), before = wb.snapshot();
    process.env.OMO_COWORKERS_ENABLE_CLAUDE_GUARD = '1';
    const after = wb.snapshot(); assert.notEqual(after.layers.revision, before.layers.revision);
    assert.equal(after.settings.claudeGuardEnabled, true);
    refuses(() => wb.save({ expectedRevision: 0, mutationId: 'legacy_env_stale', text: before.draft.text,
      settings: before.settings, layerRevision: before.layers.revision }), 'LAYER_REVISION_STALE');
  } finally { if (previous === undefined) delete process.env.OMO_COWORKERS_ENABLE_CLAUDE_GUARD; else process.env.OMO_COWORKERS_ENABLE_CLAUDE_GUARD = previous; }
});

test('explicit global adoption backs up unresolved bytes; old legacy save is retained but layered token cannot be bypassed', () => {
  const { wb, directory } = fixture({ agents: { oracle: { model: 'fixture/global' } } });
  const meta = wb.read('metadata.json'), before = meta.hash; delete meta.provenance;
  const raw = '// private unresolved\n{"agents":{"oracle":{"model":"fixture/legacy"}}}';
  meta.revision = 1; meta.hash = hash(raw); wb.commit(raw, meta, before);
  const receipt = wb.save({ expectedRevision: 1, mutationId: 'legacy_old_save', text: raw, settings: { ...meta.settings, claudeGuardEnabled: true } });
  assert.equal(receipt.layers.mode, 'legacy-unresolved');
  const s = wb.snapshot(); wb.adoptLayers({ expectedRevision: 2, mutationId: 'inherit_global', confirm: true, choice: 'global', layerRevision: s.layers.revision });
  assert.deepEqual(wb.snapshot().layers.draft, { nativeOverrides: [], behaviorOverrides: {} });
  assert.equal(wb.snapshot().layers.effective.config.agents.oracle.model, 'fixture/global');
  assert.equal(wb.snapshot().settings.allowGlobalWrites, false);
  assert.equal(fs.readFileSync(path.join(directory, 'native-v1/legacy-draft-backup.jsonc'), 'utf8'), raw);
  refuses(() => wb.save({ expectedRevision: 3, mutationId: 'missing_layer_token', text: raw, settings: wb.snapshot().settings }), 'LAYER_REVISION_STALE');
});

test('JSONC private comments and unknown explicit sibling spans survive inherited refresh; behavior drift vetoes reviewed operation', () => {
  const { wb, root, file } = fixture();
  const s = wb.snapshot(), raw = '// private comment\r\n' + s.draft.text.replace('"disabled_agents": []', '"private_extra" : { "null": null, "empty": "" },\n  "disabled_agents": []');
  wb.save({ expectedRevision: 0, mutationId: 'jsonc_private_save', text: raw, settings: { ...s.settings, allowGlobalWrites: true }, layerRevision: s.layers.revision });
  fs.writeFileSync(file, '{"agents":{"oracle":{"temperature":0.2}}}');
  const refreshed = wb.snapshot(); assert.ok(refreshed.draft.text.startsWith('// private comment\r\n'));
  assert.ok(refreshed.draft.text.includes('"private_extra" : { "null": null, "empty": "" }'));
  const { request } = preview(wb);
  updateBehaviorSettings({ root, revision: readBehaviorSettings({ root }).revision, claudeGuardEnabled: false, staleReasoningEnabled: true });
  refuses(() => wb.operation(request), 'CONFLICT'); assert.equal(wb.load(`operation-${request.operationId}.json`), null);
});

test('layer token also binds defaults hash and target identity even when target contents match', () => {
  const { wb, file } = fixture(), s = wb.snapshot();
  const body = { expectedRevision: 0, mutationId: 'token_identity', layerRevision: s.layers.revision, text: s.draft.text, settings: s.settings };
  wb.defaultText += ' ';
  refuses(() => wb.save(body), 'LAYER_REVISION_STALE');
  wb.defaultText = wb.defaultText.slice(0, -1);
  fs.writeFileSync(file + '.replacement', '{}', { mode: 0o600 }); fs.renameSync(file + '.replacement', file);
  refuses(() => wb.save(body), 'LAYER_REVISION_STALE'); assert.equal(wb.snapshot().revision, 0);
});

test('authenticated adopt route returns layers and finite legacy/token rejection without global writes', async t => {
  const { wb, root, directory, file } = fixture(), meta = wb.read('metadata.json'), beforeHash = meta.hash;
  delete meta.provenance; meta.revision = 1; wb.commit(wb.defaultText, meta, beforeHash);
  const token = crypto.randomUUID(), server = createService({ token, root, dataDir: directory, workbench: wb, catalog: { dispose() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async body => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/workbench/adopt-layers`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, value: await response.json() };
  };
  const body = { expectedRevision: 1, mutationId: 'http_adopt_layer', confirm: true, choice: 'global' };
  const rejected = await call(body); assert.equal(rejected.status, 409); assert.equal(rejected.value.error.code, 'LAYER_REVISION_STALE');
  const result = await call({ ...body, layerRevision: wb.snapshot().layers.revision });
  assert.equal(result.status, 200); assert.equal(result.value.layers.mode, 'layered'); assert.equal(result.value.revision, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('unavailable actual global still permits private OFF with exact token while retaining source and provenance across restart', () => {
  for (const unavailable of ['{"agents":{"oracle":{"maxTokens":7}}}',
    '{"preset":"p","presets":{"p":{"agents":{"oracle":{}},"marketplace":{"agents":["external"]}}}}']) {
    const { wb, file, root, directory } = fixture({ agents: { oracle: { model: 'fixture/global' } } });
    save(wb, doc => { doc.agents.oracle.description = 'private edit'; return doc; }, { allowGlobalWrites: true, vibeguardEnabled: true });
    const before = wb.snapshot(), stored = wb.readState(); fs.writeFileSync(file, unavailable);
    const current = wb.snapshot(); assert.equal(current.layers.global.available, false);
    const body = { expectedRevision: current.revision, mutationId: 'unavailable_safe_off', text: current.draft.text,
      settings: { ...current.settings, allowGlobalWrites: false }, layerRevision: current.layers.revision };
    refuses(() => wb.save({ ...body, layerRevision: before.layers.revision }), 'LAYER_REVISION_STALE');
    refuses(() => wb.save({ ...body, settings: { ...body.settings, allowGlobalWrites: true } }), 'GLOBAL_UNAVAILABLE');
    refuses(() => wb.save({ ...body, text: '{' }), 'GLOBAL_UNAVAILABLE');
    refuses(() => wb.save({ ...body, settings: { ...body.settings, vibeguardEnabled: false } }), 'GLOBAL_UNAVAILABLE');
    const receipt = wb.save(body); assert.equal(receipt.settings.allowGlobalWrites, false);
    assert.equal(wb.save(body).replayed, true);
    const restarted = new NativeWorkbench({ root, directory }); assert.equal(restarted.snapshot().settings.allowGlobalWrites, false);
    assert.deepEqual(restarted.read('metadata.json').provenance, stored.meta.provenance);
    assert.equal(restarted.readState().text, stored.text);
    refuses(() => preview(restarted), 'GLOBAL_UNAVAILABLE'); assert.equal(restarted.load('preview.json'), null);
    assert.equal(fs.readFileSync(file, 'utf8'), unavailable);
    fs.writeFileSync(file, '{"agents":{"oracle":{"model":"fixture/recovered"}}}');
    assert.equal(restarted.snapshot().layers.effective.config.agents.oracle.model, 'fixture/recovered');
    assert.equal(parse(restarted.snapshot().draft.text).agents.oracle.description, 'private edit');
    assert.equal(restarted.snapshot().settings.allowGlobalWrites, false);
  }
});
