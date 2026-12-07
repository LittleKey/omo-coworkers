import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { hash, parse } from '../openchamber/native-config/native-primitives.mjs';
import { createService } from '../openchamber/service/main.mjs';
import { readBehaviorSettings } from '../openchamber/service/behavior-settings.mjs';

const base = path.join(process.env.HOME, '.cache/omo-coworkers-tests/native-json-backend/fixtures');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
const dir = () => fs.mkdtempSync(path.join(base, 'native-'));
const defaults = fs.readFileSync(new URL('../openchamber/native-config/defaults/oh-my-opencode-slim.json', import.meta.url), 'utf8');
const minimal = '{"agents":{"oracle":{"model":"fixture/model"}}}';
const settings = { allowGlobalWrites: true, claudeGuardEnabled: false };
const rejects = (fn, code) => assert.throws(fn, error => error.code === code);
function fixture(text = '{}') {
  const root = dir(), directory = dir(), file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, text, { mode: 0o600 });
  return { root, directory, file, wb: new NativeWorkbench({ root, directory }) };
}
function save(wb, text = defaults, extra = {}) {
  return wb.save({ expectedRevision: wb.snapshot().revision, layerRevision: wb.snapshot().layers.revision, mutationId: `mutation_${crypto.randomUUID()}`, text, settings, ...extra });
}
function preview(wb) {
  const p = wb.preview({ revision: wb.snapshot().revision, mode: 'publish' });
  return { p, request: { operationId: `operation_${crypto.randomUUID()}`, previewId: p.previewId,
    revision: p.revision, diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: p.requiredConfirmations } };
}

test('new namespace starts exact sole bundled native default and leaves legacy bytes untouched', () => {
  const root = dir(), directory = dir(), legacy = path.join(directory, 'workbench-state.json');
  fs.writeFileSync(legacy, 'legacy private secret', { mode: 0o600 });
  const wb = new NativeWorkbench({ root, directory });
  assert.equal(wb.snapshot().draft.text, defaults); assert.equal(wb.snapshot().legacyAvailable, true);
  assert.equal(wb.snapshot().settings.allowGlobalWrites, false);
  assert.equal(fs.readFileSync(legacy, 'utf8'), 'legacy private secret');
  assert.equal(fs.statSync(path.join(directory, 'native-v1/native-draft.json')).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(directory, 'native-v1')).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('save retains native text and unknown fields across restart; revisions and mutation replay are bound', () => {
  const { wb, root, directory, file } = fixture();
  const text = '// comment\n{"future_native_key":{"secret":"owned"}}\n';
  const body = { expectedRevision: 0, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_save', text, settings };
  assert.equal(wb.save(body).revision, 1);
  const restarted = new NativeWorkbench({ root, directory });
  assert.equal(restarted.snapshot().draft.text, text);
  assert.deepEqual(restarted.save(body), { ok: true, revision: 1, replayed: true });
  rejects(() => restarted.save({ ...body, text: '{}' }), 'MUTATION_MISMATCH');
  rejects(() => restarted.save({ ...body, mutationId: 'mutation_other' }), 'STALE_REVISION');
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('explicit import/default reset affect private text only and replay does not reread source', () => {
  const { wb, file } = fixture('{"future_native_key":"external"}');
  const body = { expectedRevision: 0, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_import', confirm: true };
   wb.importNative(body); assert.equal(parse(wb.snapshot().draft.text).future_native_key, undefined);
   assert.deepEqual(Object.keys(parse(wb.snapshot().draft.text).agents), Object.keys(parse(defaults).agents));
  fs.writeFileSync(file, '{}');
  assert.equal(wb.importNative(body).replayed, true);
  wb.resetDefaults({ expectedRevision: 1, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_reset', confirm: true });
  assert.equal(wb.snapshot().draft.text, defaults); assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('invalid/duplicate/prototype private text cannot become a publication candidate; oversize is never saved', () => {
  const { wb } = fixture();
  for (const text of ['{', '{"x":1,"x":2}', '{"__proto__":{}}', '{"agents":{"fixer":{"skills":[1]}}}'])
    { save(wb, text); assert.throws(() => preview(wb)); }
  rejects(() => save(wb, ' '.repeat(50001)), 'NATIVE_TEXT_TOO_LARGE');
  assert.equal(wb.snapshot().revision, 4);
});

test('incomplete text and latest OFF autosave across restart; fix text then publish normally', () => {
  const { wb, root, directory, file } = fixture();
  save(wb, '{');
  save(wb, '{', { settings: { ...settings, allowGlobalWrites: false } });
  const restarted = new NativeWorkbench({ root, directory });
  assert.equal(restarted.snapshot().draft.text, '{');
  assert.equal(restarted.snapshot().settings.allowGlobalWrites, false);
  const filesBefore = fs.readdirSync(root);
  assert.throws(() => preview(restarted), error => ['INVALID_JSONC', 'INVALID_NATIVE_CONFIG'].includes(error.code));
  assert.deepEqual(fs.readdirSync(root), filesBefore);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  save(restarted, minimal); const { request } = preview(restarted);
  assert.equal(restarted.operation(request).operation.state, 'applied');
});

test('metadata hash mismatch blocks open; pending private pair completes forward after interrupted save', () => {
  const { wb, root, directory } = fixture();
  const atomic = wb.disk.atomic.bind(wb.disk);
  wb.disk.atomic = (name, ...args) => { if (name === 'metadata.json') throw new Error('private crash'); return atomic(name, ...args); };
  assert.throws(() => save(wb, '{"future_native_key":"new"}'));
  const restarted = new NativeWorkbench({ root, directory });
  assert.equal(restarted.snapshot().draft.text, '{"future_native_key":"new"}');
  assert.equal(restarted.snapshot().revision, 1);
  fs.writeFileSync(path.join(directory, 'native-v1/native-draft.json'), '{}');
  rejects(() => new NativeWorkbench({ root, directory }), 'RECOVERY_REQUIRED');
});

test('real process exit recovers private pair and pending native publication without retrying writes', () => {
  const moduleURL = new URL('../openchamber/native-config/native-workbench.mjs', import.meta.url).href;
  for (const phase of ['private', 'native']) {
    const { wb, root, directory, file } = fixture();
    const text = '{"agents":{"oracle":{"model":"fixture/model"}},"future_native_key":"crash candidate"}';
    if (phase === 'native') save(wb, text);
    const request = phase === 'native' ? preview(wb).request : null;
    const script = `import {NativeWorkbench} from ${JSON.stringify(moduleURL)};
      const wb=new NativeWorkbench(${JSON.stringify({ root, directory })});
      const store=wb.${phase === 'private' ? 'disk' : 'native'}, atomic=store.atomic.bind(store);
      store.atomic=(name,...args)=>{${phase === 'private' ? "if(name==='metadata.json')process.exit(91); return atomic(name,...args);" : "const result=atomic(name,...args); if(name.endsWith('.jsonc'))process.exit(91); return result;"}};
      ${phase === 'private' ? `wb.save({...${JSON.stringify({ expectedRevision: 0, mutationId: 'mutation_crash', text, settings })},layerRevision:wb.snapshot().layers.revision});` : `wb.operation(${JSON.stringify(request)});`}`;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: directory,
      env: { HOME: directory, TMPDIR: directory, XDG_CACHE_HOME: directory }, encoding: 'utf8', timeout: 10000 });
    assert.equal(child.status, 91, child.stderr);
    const restarted = new NativeWorkbench({ root, directory });
    assert.equal(restarted.snapshot().draft.text, text);
    if (phase === 'native') {
      assert.equal(restarted.status(request.operationId).operation.state, 'applied');
      assert.equal(parse(fs.readFileSync(file, 'utf8')).future_native_key, 'crash candidate');
      assert.equal(parse(fs.readFileSync(file, 'utf8')).preset, 'omo-coworkers');
    } else assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  }
});

test('preview preserves unrelated global fields; publication uses pinned incremental source despite later save', () => {
  const { wb, file } = fixture('{"old_unknown":{"secret":"remove"}}');
  const text = '// native source bytes\n{"agents":{"oracle":{"model":"fixture/model"}},"future_native_key":["*","!x","*"]}\n';
  save(wb, text);
  const { p, request } = preview(wb);
  assert.ok(!p.changes.some(c => c.keys[0] === 'old_unknown'));
  // No attestation list: the preview reports machine checks the service runs itself.
  assert.deepEqual(p.requiredConfirmations, []);
  assert.ok(p.checks.every(item => item.status === 'passed'));
  assert.equal(fs.readFileSync(file, 'utf8'), '{"old_unknown":{"secret":"remove"}}');
  // Any echoed attestation (old client format) is refused before the WAL.
  rejects(() => wb.operation({ ...request, confirmations: ['managedPresetWrite'] }), 'CONFIRMATION_REQUIRED');
  assert.equal(wb.load(`operation-${request.operationId}.json`), null);
  // Late autosave cannot change the already reviewed publication bytes.
  save(wb, '{"agents":{"oracle":{"model":"fixture/late"}},"future_native_key":"late"}');
  assert.equal(wb.operation(request).operation.state, 'applied');
  const published = fs.readFileSync(file, 'utf8');
  assert.equal(hash(published), p.candidateHash);
  assert.equal(parse(published).old_unknown.secret, 'remove');
  assert.deepEqual([...parse(published).future_native_key], ['*', '!x', '*']);
  assert.equal(wb.snapshot().draft.text, '{"agents":{"oracle":{"model":"fixture/late"}},"future_native_key":"late"}');
  assert.deepEqual(preview(wb).p.requiredConfirmations, []);
});

test('JSONC takes precedence over JSON and ignored JSON is never overwritten', () => {
  const { wb, root, file } = fixture('{}');
  const json = path.join(root, 'oh-my-opencode-slim.json'); fs.writeFileSync(json, '{"ignored":true}', { mode: 0o600 });
  save(wb, '{"agents":{"oracle":{"model":"fixture/model"}},"future_native_key":"published"}'); const { p, request } = preview(wb);
  assert.equal(p.writeTarget.path, file); wb.operation(request);
  assert.equal(fs.readFileSync(json, 'utf8'), '{"ignored":true}');
});

test('incremental diff omits unrelated secrets and no compiled candidate/global-before copy persists', () => {
  const sentinel = 'old-global-secret-never-backup-8931';
  const { wb, directory } = fixture(JSON.stringify({ env: { SECRET: sentinel } }));
  save(wb, minimal);
  const { p, request } = preview(wb);
  assert.equal(JSON.stringify(p).includes(sentinel), false);
  const verify = folder => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) verify(file);
      else assert.equal(fs.readFileSync(file, 'utf8').includes(sentinel), false, entry.name);
    }
  };
  verify(path.join(directory, 'native-v1'));
  assert.equal(wb.operation(request).operation.state, 'applied');
  verify(path.join(directory, 'native-v1'));
});

test('latest OFF, target drift and legacy preview cannot create WAL or native writes', () => {
  for (const mode of ['off', 'drift', 'legacy']) {
    const { wb, file } = fixture(); save(wb, minimal); const { request } = preview(wb);
    if (mode === 'off') save(wb, minimal, { settings: { ...settings, allowGlobalWrites: false } });
    if (mode === 'drift') fs.writeFileSync(file, '{"third":true}');
    if (mode === 'legacy') { const p = wb.read('preview.json'); p.format = 4; wb.put('preview.json', p); }
    rejects(() => wb.operation(request), mode === 'off' ? 'READ_ONLY' : mode === 'drift' ? 'CONFLICT' : 'STALE_PREVIEW');
    assert.equal(wb.load(`operation-${request.operationId}.json`), null);
  }
});

test('write response loss is unknown then restart query proves applied without before-text backup', () => {
  const { wb, root, directory, file } = fixture('{"before_secret":"never backup"}');
  save(wb, '{"agents":{"oracle":{"model":"fixture/model"}},"future_native_key":"after"}'); const { request } = preview(wb);
  const atomic = wb.native.atomic.bind(wb.native);
  wb.native.atomic = (...args) => { const result = atomic(...args); if (args[0].endsWith('.jsonc')) throw new Error('lost reply'); return result; };
  assert.equal(wb.operation(request).operation.state, 'unknown');
  const opText = fs.readFileSync(path.join(directory, 'native-v1', `operation-${request.operationId}.json`), 'utf8');
  assert.ok(!opText.includes('never backup'));
  const restarted = new NativeWorkbench({ root, directory });
  assert.equal(restarted.status(request.operationId).operation.state, 'applied');
  assert.equal(restarted.operation(request).operation.state, 'applied');
  assert.equal(hash(fs.readFileSync(file, 'utf8')), restarted.snapshot().published.nativeHash);
});

test('partial asset/config failure reports unknown and third-value query conflicts without overwrite', () => {
  const { wb, file } = fixture(); save(wb, '{"agents":{"oracle":{"model":"fixture/model"}},"future_native_key":"new"}'); const { request } = preview(wb);
  const atomic = wb.native.atomic.bind(wb.native);
  wb.native.atomic = (name, ...args) => { if (name.endsWith('.jsonc')) throw new Error('before replacement'); return atomic(name, ...args); };
  assert.equal(wb.operation(request).operation.state, 'unknown');
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  fs.writeFileSync(file, '{"third":true}');
  assert.equal(wb.status(request.operationId).operation.state, 'conflict');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"third":true}');
});

test('official root upgrades warn per resource and publish exact bodies without rewriting equal files', () => {
  const { wb, root } = fixture();
  save(wb, minimal);
  const sources = wb.promptResources.prompts;
  for (const [i, source] of sources.entries()) {
    const target = path.join(root, source.path);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, i === 0 ? source.text : `old official ${i}`, { mode: 0o600 });
  }
  const equal = wb.native.snapshot(sources[0].path), extra = path.join(root, 'oh-my-opencode-slim/custom.md');
  fs.writeFileSync(extra, 'custom content', { mode: 0o600 });
  const { p } = preview(wb);
  const notices = p.warnings.filter(item => item.code === 'OFFICIAL_PROMPT_OVERWRITE');
  assert.equal(notices.length, sources.length - 1);
  for (const source of sources.slice(1)) assert.ok(notices.some(item => item.message.includes(source.path) && item.message.includes('覆盖')));
  assert.deepEqual(preview(wb).p.warnings, p.warnings);
  // A refreshed preview has a new identity; publish the latest reviewed record.
  const latest = preview(wb);
  assert.equal(wb.operation(latest.request).operation.state, 'applied');
  for (const source of sources) assert.equal(fs.readFileSync(path.join(root, source.path), 'utf8'), source.text);
  assert.deepEqual(wb.native.snapshot(sources[0].path), equal);
  assert.equal(fs.readFileSync(extra, 'utf8'), 'custom content');
  assert.equal(wb.read(`operation-${latest.request.operationId}.json`).assets[1].beforeHash, hash('old official 1'));
});

test('official root drift after preview refuses before WAL or writes', () => {
  const { wb, root, file } = fixture(); save(wb, minimal);
  const source = wb.promptResources.prompts[0], target = path.join(root, source.path);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  fs.writeFileSync(target, 'old official', { mode: 0o600 });
  const { request } = preview(wb);
  fs.writeFileSync(target, 'changed after review');
  rejects(() => wb.operation(request), 'STALE_PREVIEW');
  assert.equal(wb.load(`operation-${request.operationId}.json`), null);
  assert.equal(fs.readFileSync(target, 'utf8'), 'changed after review');
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('upgraded official assets recover by observation only and validate beforeHash', () => {
  for (const completed of [false, true]) {
    const { wb, root, directory, file } = fixture(); save(wb, minimal);
    const source = wb.promptResources.prompts[0], target = path.join(root, source.path);
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, 'previous bundled body', { mode: 0o600 });
    const { request } = preview(wb), atomic = wb.native.atomic.bind(wb.native);
    wb.native.atomic = (name, ...args) => {
      if (name.endsWith('.jsonc') && !completed) throw new Error('before config');
      const result = atomic(name, ...args);
      if (name.endsWith('.jsonc')) throw new Error('lost response');
      return result;
    };
    assert.equal(wb.operation(request).operation.state, 'unknown');
    const restarted = new NativeWorkbench({ root, directory });
    restarted.native.atomic = () => { throw new Error('query must never write'); };
    assert.equal(restarted.status(request.operationId).operation.state, completed ? 'applied' : 'unknown');
    assert.equal(fs.readFileSync(target, 'utf8'), source.text);
    if (!completed) assert.equal(fs.readFileSync(file, 'utf8'), '{}');
    const journal = restarted.read(`operation-${request.operationId}.json`);
    journal.assets[0].beforeHash = 'invalid'; restarted.put(`operation-${request.operationId}.json`, journal);
    rejects(() => restarted.status(request.operationId), 'RECOVERY_REQUIRED');
  }
});

test('opposite prompt assets remain blocked with canonical resource diagnostic', () => {
  const { wb, root } = fixture(); save(wb, minimal);
  const source = wb.promptResources.prompts[0], name = path.basename(source.path, '.md');
  const opposite = name.endsWith('_append') ? name.slice(0, -7) : `${name}_append`;
  const target = path.join(root, 'oh-my-opencode-slim', `${opposite}.md`);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  fs.writeFileSync(target, 'personal opposite', { mode: 0o600 });
  assert.throws(() => preview(wb), error => error.code === 'PERSONAL_CONTENT_BLOCKED' && error.resource === source.path);
});

test('guard stays outside native text; enabling it is a listed reminder applied only when that preview is published', () => {
  const { wb, root, file } = fixture();
  save(wb, minimal, { settings: { ...settings, claudeGuardEnabled: true } });
  const { p, request } = preview(wb);
  assert.deepEqual(p.requiredConfirmations, []);
  // The guard change is a reminder the service cannot verify for the user, not a checkbox.
  assert.ok(p.warnings.some(item => item.code === 'GUARD_ENABLE'));
  assert.ok(p.changes.some(c => c.keys.join('/') === '@metadata/claudeGuardEnabled' && c.kind === 'changed' && c.after === true));
  assert.equal(readBehaviorSettings({ root }).claudeGuardEnabled, false);
  // Echoing the old attestation key is refused like any other attestation.
  rejects(() => wb.operation({ ...request, confirmations: ['guardEnable'] }), 'CONFIRMATION_REQUIRED');
  assert.equal(wb.load(`operation-${request.operationId}.json`), null);
  assert.equal(readBehaviorSettings({ root }).claudeGuardEnabled, false);
  assert.equal(wb.operation(request).operation.state, 'applied');
  assert.equal(readBehaviorSettings({ root }).claudeGuardEnabled, true);
  assert.equal(parse(fs.readFileSync(file, 'utf8')).preset, 'omo-coworkers');
  // Turning it off again is the mirror image: reminder, no checkbox, applied on publish.
  save(wb, minimal, { settings: { ...settings, claudeGuardEnabled: false } });
  const off = preview(wb);
  assert.ok(off.p.warnings.some(item => item.code === 'GUARD_DISABLE'));
  assert.deepEqual(off.p.requiredConfirmations, []);
  assert.equal(wb.operation(off.request).operation.state, 'applied');
  assert.equal(readBehaviorSettings({ root }).claudeGuardEnabled, false);
});

test('reviewed bytes/effects/assets cannot change between persisted preview and WAL', () => {
  for (const change of ['bytes', 'effects', 'assets', 'id']) {
    const { wb, file } = fixture(); save(wb, '{"agents":{"oracle":{"model":"fixture/model"}},"future_native_key":"original"}');
    const { request } = preview(wb), stored = wb.read('preview.json');
    if (change === 'bytes') stored.text = '{"future_native_key":"changed"}';
    if (change === 'effects') stored.settings.claudeGuardEnabled = true;
    if (change === 'assets') stored.assets[0].hash = 'a'.repeat(64);
    if (change === 'id') stored.previewId = 'another_preview';
    wb.put('preview.json', stored);
    rejects(() => wb.operation(request), 'STALE_PREVIEW');
    assert.equal(wb.load(`operation-${request.operationId}.json`), null);
    assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  }
});

test('v5 HTTP routes reject v4 save and hot/restore; authenticated text save/reset remain finite', async t => {
  const { root, directory, wb } = fixture(), token = 'private-token-12345678';
  const server = createService({ root, dataDir: directory, token, catalog: { get: async () => ({}), dispose() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (route, body, method = 'POST') => fetch(url + route, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal((await (await call('/health', null, 'GET')).json()).apiVersion, 5);
  assert.equal((await call('/workbench/draft', { expectedRevision: 0, mutationId: 'mutation_old', draft: {} }, 'PATCH')).status, 400);
  assert.equal((await call('/workbench/operations/operation_old/restore', {})).status, 410);
  assert.equal((await call('/workbench/preview', { revision: 0, mode: 'hot' })).status, 400);
  const response = await call('/workbench/draft', { expectedRevision: 0, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_http', text: '{}', settings }, 'PATCH');
  assert.equal(response.status, 200);
  assert.equal((await call('/workbench/reset-defaults', { expectedRevision: 1, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_reset', confirm: true })).status, 200);
});

test('R1 inherited selected prompts are protected until explicit source omission; compiled root/full/append protection remains', () => {
  const { wb } = fixture();
  const full = wb.promptResources.prompts.find(source => source.path.endsWith('/document-writer.md')).text;
  const append = wb.promptResources.prompts.find(source => source.path.endsWith('/oracle_append.md')).text;
  for (const nested of [false, true]) {
    const entries = { 'document-writer': { prompt: 'inherited custom base' } };
    const config = { preset: 'child.literal', presets: { 'parent.literal': nested ? { agents: entries } : entries,
      'child.literal': { extends: 'parent.literal', agents: { fixer: { inheritModelFrom: 'orchestrator' } } },
      unused: { extends: 'missing-unselected', 'document-writer': { prompt: 'opaque' } } } };
    // An unchanged inherited prompt remains protected. Explicitly removing this
    // supported field from the final source removes it from the managed preset.
    const oldSelected = fixture(JSON.stringify(config)); save(oldSelected.wb, oldSelected.wb.snapshot().draft.text);
    rejects(() => preview(oldSelected.wb), 'PERSONAL_CONTENT_BLOCKED');
    save(oldSelected.wb, minimal); assert.ok(preview(oldSelected.wb).p.assets.length);
    config.agents = { 'document-writer': { prompt: 'personal root body' } };
    const rootCustom = fixture(JSON.stringify(config)); save(rootCustom.wb, minimal);
    rejects(() => preview(rootCustom.wb), 'PERSONAL_CONTENT_BLOCKED');
    config.agents['document-writer'].prompt = full;
    const rootFull = fixture(JSON.stringify(config)); save(rootFull.wb, minimal);
    assert.ok(preview(rootFull.wb).p.assets.length);
  }
  save(wb, JSON.stringify({ agents: { oracle: { prompt: append } } }));
  rejects(() => preview(wb), 'PERSONAL_CONTENT_BLOCKED');
  save(wb, JSON.stringify({ agents: { 'document-writer': { prompt: full } } }));
  assert.ok(preview(wb).p.assets.length);
  // The explicit canonical explorer entry wins its legacy alias in the same layer.
  save(wb, JSON.stringify({ agents: { explore: { prompt: 'alias custom' }, explorer: { prompt: 'canonical custom' } } }));
  rejects(() => preview(wb), 'PERSONAL_CONTENT_BLOCKED');
  for (const presets of [{ a: { extends: 'a', agents: {} } }, { a: { extends: 'missing', agents: {} } }]) {
    save(wb, JSON.stringify({ preset: 'a', presets })); rejects(() => preview(wb), 'SOURCE_PRESET_UNSUPPORTED');
  }
});

test('R2 real child death after assets before creating native preset file stays unresolved', () => {
  const { wb, root, directory, file } = fixture();
  fs.unlinkSync(file); // Only this test's freshly created, known fixture target.
  save(wb, minimal); const { request } = preview(wb);
  const moduleURL = new URL('../openchamber/native-config/native-workbench.mjs', import.meta.url).href;
  const script = `import {NativeWorkbench} from ${JSON.stringify(moduleURL)};
    const wb=new NativeWorkbench(${JSON.stringify({ root, directory })});
    const atomic=wb.native.atomic.bind(wb.native);
    wb.native.atomic=(name,...args)=>{if(name.endsWith('.jsonc'))process.exit(92); return atomic(name,...args)};
    wb.operation(${JSON.stringify(request)});`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: directory,
    env: { HOME: directory, TMPDIR: directory, XDG_CACHE_HOME: directory }, encoding: 'utf8', timeout: 10000 });
  assert.equal(child.status, 92, child.stderr);
  const restarted = new NativeWorkbench({ root, directory });
  assert.ok(restarted.promptResources.prompts.every(source => fs.existsSync(path.join(root, source.path))));
  assert.equal(restarted.status(request.operationId).operation.state, 'unknown');
  assert.equal(restarted.status(request.operationId).operation.state, 'unknown');
  assert.equal(restarted.snapshot().published, null);
  assert.equal(fs.existsSync(file), false);
});

test('R1 pinned installed 3.0.8 read-only preset merge parity for prompt precedence', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT;
  if (!installed || !fs.existsSync(path.join(installed, 'package.json'))) return t.skip('OMO_SLIM_PACKAGE_ROOT must select an available installed 3.0.8');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, '3.0.8');
  const work = dir(), moduleURL = new URL(`file://${installed}/dist/chunks/plugin-3x21gfn2.js`).href;
  const script = `import assert from 'node:assert/strict';
    import {resolvePresetDefinition,mergeAgentOverrides} from ${JSON.stringify(moduleURL)};
    for(const nested of [false,true]) {
      const roles={'document-writer':{prompt:'parent'}};
      const presets={'parent.literal':nested?{agents:roles}:roles,
        'child.literal':{extends:'parent.literal','document-writer':{prompt:'flat-child'},agents:{'document-writer':{prompt:'nested-child'}}}};
      const selected=resolvePresetDefinition('child.literal',presets).agents;
      assert.equal(selected['document-writer'].prompt,'nested-child');
      const root=mergeAgentOverrides(selected,{'document-writer':{prompt:'root'},fixer:{inheritModelFrom:'orchestrator'}});
      assert.equal(root['document-writer'].prompt,'root');
      assert.equal(root.fixer.inheritModelFrom,'orchestrator');
    }`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: work,
    env: { HOME: work, TMPDIR: work, XDG_CACHE_HOME: work, XDG_CONFIG_HOME: work, XDG_DATA_HOME: work,
      XDG_STATE_HOME: work, OMO_DISABLE_POSTHOG: '1' }, encoding: 'utf8', timeout: 10000 });
  assert.equal(child.status, 0, child.stderr);
});

test('R5 explicit import resolves flat custom agent named extends into editable source before publication', () => {
  const { wb, file } = fixture();
  const text = '// custom agent, not inheritance\n{\n  "preset": "p",\n  "presets": {"p": {"extends": {"model": "provider/model"}}}\n}\n';
  fs.writeFileSync(file, text);
  wb.importNative({ expectedRevision: 0, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_import_extends', confirm: true });
  const imported = wb.snapshot().draft.text;
  assert.equal(parse(imported).agents.extends.model, 'provider/model');
  assert.equal(Object.hasOwn(parse(imported), 'presets'), false);
  save(wb, imported);
  const { p, request } = preview(wb);
  assert.equal(p.sourceHash, hash(imported));
  assert.equal(wb.snapshot().draft.text, imported);
  assert.equal(wb.read('preview.json').text, imported);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.equal(wb.operation(request).operation.state, 'applied');
  assert.equal(hash(fs.readFileSync(file, 'utf8')), p.candidateHash);
  assert.equal(parse(fs.readFileSync(file, 'utf8')).presets['omo-coworkers'].agents.extends.model, 'provider/model');
});

test('R3 blocked missing-revision behavior source rejects before WAL and any native/assets/guard effect', () => {
  const { wb, root, file } = fixture(); save(wb, minimal); const { request } = preview(wb);
  const behavior = path.join(root, '.omo-coworkers/behavior.json'), outside = path.join(dir(), 'safe-target.json');
  fs.mkdirSync(path.dirname(behavior), { recursive: true, mode: 0o700 });
  fs.writeFileSync(outside, '{"version":1,"claudeGuardEnabled":false}', { mode: 0o600 });
  fs.symlinkSync(outside, behavior);
  const blocked = readBehaviorSettings({ root });
  assert.equal(blocked.source, 'blocked'); assert.equal(blocked.revision, 'missing');
  rejects(() => wb.operation(request), 'UNSAFE_PATH');
  assert.equal(wb.load(`operation-${request.operationId}.json`), null);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  assert.equal(fs.lstatSync(behavior).isSymbolicLink(), true);
  assert.ok(wb.promptResources.prompts.every(source => !fs.existsSync(path.join(root, source.path))));
});

test('R3 pending matching native hash with invalid guard stays unknown until safely observable OFF', () => {
  const { wb, root, directory, file } = fixture(); save(wb, '{"agents":{"oracle":{"model":"fixture/model"}},"future_native_key":"after"}');
  const { request } = preview(wb), atomic = wb.native.atomic.bind(wb.native);
  wb.native.atomic = (...args) => { const result = atomic(...args); if (args[0].endsWith('.jsonc')) throw new Error('response loss'); return result; };
  assert.equal(wb.operation(request).operation.state, 'unknown');
  const behavior = path.join(root, '.omo-coworkers/behavior.json');
  fs.writeFileSync(behavior, '{"invalid":true}', { mode: 0o600 });
  const restarted = new NativeWorkbench({ root, directory });
  assert.equal(readBehaviorSettings({ root }).source, 'blocked');
  assert.equal(restarted.status(request.operationId).operation.state, 'unknown');
  assert.equal(restarted.snapshot().published, null);
  assert.equal(fs.readFileSync(behavior, 'utf8'), '{"invalid":true}');
  fs.writeFileSync(behavior, '{"version":1,"claudeGuardEnabled":false}');
  assert.equal(restarted.status(request.operationId).operation.state, 'applied');
  assert.equal(restarted.snapshot().published.nativeHash, hash(fs.readFileSync(file, 'utf8')));
});
