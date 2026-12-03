import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readBehaviorSettings, updateBehaviorSettings } from '../openchamber/service/behavior-settings.mjs';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { harness, makeEvent, content } from './panel-harness.mjs';
import { createDraftQueue } from '../openchamber/panel/model.js';

const base = path.join(process.env.HOME, '.cache/omo-coworkers-tests/optional-plugin-migration/settings/fixtures');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
const FLAGS = ['claudeGuardEnabled', 'vibeguardEnabled', 'staleReasoningEnabled'];
const off = { claudeGuardEnabled: false, vibeguardEnabled: false, staleReasoningEnabled: false };
const source = '{"agents":{"oracle":{"model":"fixture/model"}}}';
const project = value => Object.fromEntries(FLAGS.map(key => [key, value[key]]));
function fixture(t) {
  const folder = fs.mkdtempSync(path.join(base, 'case-'));
  const root = path.join(folder, 'root'), directory = path.join(folder, 'private');
  fs.mkdirSync(root, { mode: 0o700 }); fs.mkdirSync(directory, { mode: 0o700 });
  const options = { root, home: folder, env: {} };
  const file = path.join(root, '.omo-coworkers/behavior.json');
  const wb = new NativeWorkbench({ root, directory });
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return { root, directory, options, file, wb };
}
function save(wb, flags = off) {
  return wb.save({ expectedRevision: wb.snapshot().revision, layerRevision: wb.snapshot().layers.revision, mutationId: crypto.randomUUID(), text: source,
    settings: { allowGlobalWrites: true, ...flags } });
}
function preview(wb) {
  const p = wb.preview({ revision: wb.snapshot().revision, mode: 'publish' });
  return { p, body: { operationId: crypto.randomUUID(), previewId: p.previewId, revision: p.revision,
    diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: [] } };
}
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };

test('v1 behavior reads preserve bytes and both Claude choices; v2 writes preserve omitted latest flags under CAS', t => {
  const { options, file } = fixture(t);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  for (const claude of [false, true]) {
    const bytes = ` { "version": 1, "claudeGuardEnabled": ${claude}, "writerTransformEnabled": false }\n`;
    fs.writeFileSync(file, bytes, { mode: 0o600 });
    const before = readBehaviorSettings(options);
    assert.deepEqual(project(before), { ...off, claudeGuardEnabled: claude });
    assert.equal(fs.readFileSync(file, 'utf8'), bytes);
    const first = updateBehaviorSettings({ ...options, revision: before.revision, claudeGuardEnabled: claude, confirmEnable: claude,
      vibeguardEnabled: true, staleReasoningEnabled: false });
    assert.equal(JSON.parse(fs.readFileSync(file)).version, 2);
    assert.deepEqual(project(first), { claudeGuardEnabled: claude, vibeguardEnabled: true, staleReasoningEnabled: false });
    assert.throws(() => updateBehaviorSettings({ ...options, revision: before.revision, claudeGuardEnabled: false, staleReasoningEnabled: true }), { code: 'CONFLICT' });
    // An older Claude-only caller with the latest revision cannot reset the new unrelated flag.
    const next = updateBehaviorSettings({ ...options, revision: first.revision, claudeGuardEnabled: claude, confirmEnable: claude });
    assert.deepEqual(project(next), project(first));
    assert.equal(next.runtimeConfirmed, false); assert.equal(next.reloadRequired, true);
  }
});

test('invalid v2 flags fail closed; no legacy environment or global rules can enable the two new features', t => {
  const { options, file } = fixture(t);
  assert.deepEqual(project(readBehaviorSettings({ ...options, env: { OMO_COWORKERS_ENABLE_CLAUDE_GUARD: '1', VIBEGUARD_ENABLED: '1' } })), { ...off, claudeGuardEnabled: true });
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  for (const patch of [{ vibeguardEnabled: 'true' }, { staleReasoningEnabled: null }, { writerTransformEnabled: true }]) {
    fs.writeFileSync(file, JSON.stringify({ version: 2, ...off, writerTransformEnabled: false, ...patch }), { mode: 0o600 });
    const read = readBehaviorSettings(options);
    assert.equal(read.source, 'blocked'); assert.deepEqual(project(read), off);
  }
});

test('legacy two-key private metadata is only projected on read; saves preserve newer flags and replay identity', t => {
  const { wb, root, directory } = fixture(t);
  save(wb);
  const meta = wb.read('metadata.json'); delete meta.provenance; meta.settings = { allowGlobalWrites: true, claudeGuardEnabled: true };
  wb.put('metadata.json', meta);
  const file = path.join(wb.directory, 'metadata.json'), before = fs.readFileSync(file, 'utf8');
  const reloaded = new NativeWorkbench({ root, directory });
  assert.deepEqual(reloaded.snapshot().settings, { allowGlobalWrites: true, ...off, claudeGuardEnabled: true });
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  save(wb, { ...off, vibeguardEnabled: true });
  const body = { expectedRevision: wb.snapshot().revision, mutationId: crypto.randomUUID(), text: source,
    settings: { allowGlobalWrites: true, claudeGuardEnabled: true } };
  const saved = wb.save(body);
  assert.equal(saved.settings.vibeguardEnabled, true);
  assert.equal(wb.save(body).replayed, true);
  assert.equal(wb.snapshot().settings.vibeguardEnabled, true);
});

test('three independent effects bind preview/digest/WAL/readback without entering native JSON; response loss queries only', t => {
  const { wb, options, root } = fixture(t);
  for (const key of FLAGS) {
    updateBehaviorSettings({ ...options, revision: readBehaviorSettings(options).revision, ...off });
    const flags = { ...off, [key]: true }; save(wb, flags);
    const { p, body } = preview(wb), stored = wb.read('preview.json');
    assert.equal(stored.format, 10);
    assert.deepEqual(project(stored.settings), flags);
    assert.ok(p.changes.some(change => change.keys.join('.') === `@metadata.${key}` && change.after === true));
    assert.ok(p.warnings.some(warning => /重新加载|重载|本地行为/.test(warning.message)));
    // Ignore the POST reply (as with response loss); retry/query must never re-apply effects.
    wb.operation(body);
    const journal = wb.read(`operation-${body.operationId}.json`);
    assert.equal(journal.format, 6); assert.deepEqual(project(journal.effects), flags);
    assert.equal(wb.status(body.operationId).operation.state, 'applied');
    assert.deepEqual(project(readBehaviorSettings(options)), flags);
    const native = fs.readFileSync(path.join(root, journal.relative), 'utf8');
    for (const flag of FLAGS) assert.equal(native.includes(flag), false);
    const current = readBehaviorSettings(options);
    const newer = updateBehaviorSettings({ ...options, revision: current.revision, ...off, vibeguardEnabled: true, staleReasoningEnabled: true });
    const bytes = fs.readFileSync(path.join(root, '.omo-coworkers/behavior.json'), 'utf8');
    assert.equal(wb.operation(body).operation.state, 'applied');
    assert.equal(wb.status(body.operationId).operation.state, 'applied');
    assert.equal(fs.readFileSync(path.join(root, '.omo-coworkers/behavior.json'), 'utf8'), bytes);
    assert.deepEqual(project(readBehaviorSettings(options)), project(newer));
  }
});

test('late saves and replace receipts preserve independently edited values of all four queue settings', async () => {
  const initial = { allowGlobalWrites: true, ...off };
  const snapshot = { apiVersion: 5, revision: 1, draft: { text: source, hash: 'initial' }, settings: initial };
  const gate = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
  let saveGate = gate(), sent;
  const queue = createDraftQueue(snapshot, body => { sent = body; return saveGate.promise; }, () => {}, () => 0, () => {});
  queue.editText(source + '\n'); const saving = queue.flush(); await tick();
  for (const [key, value] of Object.entries(initial)) queue.editSetting(key, !value);
  saveGate.resolve({ ok: true, revision: 2, draft: { text: sent.text, hash: 'saved' }, settings: sent.settings });
  await saving;
  assert.deepEqual(queue.state.memory.settings, { allowGlobalWrites: false, claudeGuardEnabled: true, vibeguardEnabled: true, staleReasoningEnabled: true });
  // Flush late edits, then simulate an import/reset reply arriving after another set of edits.
  saveGate = gate(); const late = queue.flush(); await tick();
  saveGate.resolve({ ok: true, revision: 3, draft: { text: sent.text, hash: 'late' }, settings: sent.settings }); await late;
  const replacing = gate(); const replacingPromise = queue.replace(() => replacing.promise, () => { throw Error('not replayed'); }); await tick();
  queue.editSetting('vibeguardEnabled', false); queue.editSetting('allowGlobalWrites', true);
  const returned = { allowGlobalWrites: false, claudeGuardEnabled: false, vibeguardEnabled: true, staleReasoningEnabled: false };
  replacing.resolve({ ok: true, revision: 4, draft: { text: source, hash: 'replace' }, settings: returned }); await replacingPromise;
  assert.deepEqual(queue.state.memory.settings, { allowGlobalWrites: true, claudeGuardEnabled: false, vibeguardEnabled: false, staleReasoningEnabled: false });
  assert.deepEqual(queue.state.saved.settings, returned);
});

test('stale previews and concurrent behavior changes refuse before WAL; legacy journal recovers only its original effects', t => {
  const { wb, options } = fixture(t); save(wb, { ...off, vibeguardEnabled: true });
  const old = preview(wb), record = wb.read('preview.json'); record.format = 7;
  delete record.settings.vibeguardEnabled; delete record.settings.staleReasoningEnabled; wb.put('preview.json', record);
  assert.throws(() => wb.operation(old.body), { code: 'STALE_PREVIEW' });
  assert.equal(wb.load(`operation-${old.body.operationId}.json`), null);
  const current = preview(wb);
  updateBehaviorSettings({ ...options, revision: 'missing', ...off, staleReasoningEnabled: true });
  assert.throws(() => wb.operation(current.body), { code: 'CONFLICT' });
  assert.equal(wb.load(`operation-${current.body.operationId}.json`), null);
  const fresh = preview(wb); wb.operation(fresh.body);
  const journal = wb.read(`operation-${fresh.body.operationId}.json`);
  journal.format = 5; delete journal.effects; journal.state = 'pending'; wb.put(`operation-${fresh.body.operationId}.json`, journal);
  const before = readBehaviorSettings(options).revision;
  assert.equal(wb.status(fresh.body.operationId).operation.state, 'applied');
  assert.equal(readBehaviorSettings(options).revision, before);
});

test('new pending journal requires every effect to match, not just Claude; query never repairs behavior', t => {
  const { wb, options } = fixture(t); save(wb, { ...off, vibeguardEnabled: true });
  const { body } = preview(wb); wb.operation(body);
  const journal = wb.read(`operation-${body.operationId}.json`); journal.state = 'pending'; wb.put(`operation-${body.operationId}.json`, journal);
  const changed = updateBehaviorSettings({ ...options, revision: readBehaviorSettings(options).revision, ...off });
  assert.equal(wb.status(body.operationId).operation.state, 'unknown');
  assert.equal(readBehaviorSettings(options).revision, changed.revision);
});

test('legacy pending and unknown journals recover their original effects, preserve newer flags byte-for-byte and unblock publication', t => {
  for (const state of ['pending', 'unknown']) {
    const { wb, options, file } = fixture(t); save(wb);
    const { body } = preview(wb); wb.operation(body);
    const journal = wb.read(`operation-${body.operationId}.json`);
    journal.format = 5; delete journal.effects; journal.state = state; journal.code = state === 'unknown' ? 'RECOVERY_REQUIRED' : null;
    wb.put(`operation-${body.operationId}.json`, journal);
    const flags = { ...off, vibeguardEnabled: true, staleReasoningEnabled: true };
    updateBehaviorSettings({ ...options, revision: readBehaviorSettings(options).revision, ...flags });
    const bytes = fs.readFileSync(file, 'utf8');
    assert.equal(wb.unresolvedOperations(), true);
    assert.ok(preview(wb).p.blockers.includes('RECOVERY_REQUIRED'));
    assert.equal(wb.status(body.operationId).operation.state, 'applied');
    assert.equal(wb.unresolvedOperations(), false);
    assert.equal(fs.readFileSync(file, 'utf8'), bytes, 'query does not touch the independent flags');
    assert.equal(wb.operation(body).operation.state, 'applied', 'old replay remains a status read');
    assert.equal(fs.readFileSync(file, 'utf8'), bytes);
    // A new private intent retaining those flags can now preview and publish normally.
    save(wb, flags); const next = preview(wb);
    assert.deepEqual(next.p.blockers, []);
    assert.equal(wb.operation(next.body).operation.state, 'applied');
    assert.equal(fs.readFileSync(file, 'utf8'), bytes);
  }
});

test('legacy journal native/assets/root/Claude mismatch never reports applied or changes new flag bytes', t => {
  for (const mismatch of ['native', 'assets', 'root', 'claude']) {
    const { wb, options, file, root } = fixture(t); save(wb);
    const { body } = preview(wb); wb.operation(body);
    const journal = wb.read(`operation-${body.operationId}.json`);
    journal.format = 5; delete journal.effects; journal.state = 'unknown'; journal.code = 'RECOVERY_REQUIRED';
    if (mismatch === 'root') journal.rootId = '0'.repeat(64);
    wb.put(`operation-${body.operationId}.json`, journal);
    const flags = { ...off, claudeGuardEnabled: mismatch === 'claude', vibeguardEnabled: true, staleReasoningEnabled: true };
    updateBehaviorSettings({ ...options, revision: readBehaviorSettings(options).revision, ...flags, confirmEnable: true });
    if (mismatch === 'native') fs.appendFileSync(path.join(root, journal.relative), '\n');
    if (mismatch === 'assets') fs.appendFileSync(path.join(root, journal.assets[0].path), '\nchanged');
    const bytes = fs.readFileSync(file, 'utf8');
    assert.equal(wb.status(body.operationId).operation.state, ['native', 'root'].includes(mismatch) ? 'conflict' : 'unknown', mismatch);
    assert.equal(fs.readFileSync(file, 'utf8'), bytes, mismatch);
  }
});

test('journal6 still requires every exact effect; missing bindings or mismatching each flag cannot recover applied', t => {
  for (const key of FLAGS) {
    const { wb, options, file } = fixture(t); save(wb);
    const { body } = preview(wb); wb.operation(body);
    const journal = wb.read(`operation-${body.operationId}.json`);
    journal.state = 'pending'; delete journal.effects[key]; wb.put(`operation-${body.operationId}.json`, journal);
    assert.throws(() => wb.status(body.operationId), { code: 'RECOVERY_REQUIRED' });
    journal.effects = { ...off }; wb.put(`operation-${body.operationId}.json`, journal);
    updateBehaviorSettings({ ...options, revision: readBehaviorSettings(options).revision, ...off, [key]: true, confirmEnable: true });
    const bytes = fs.readFileSync(file, 'utf8');
    assert.equal(wb.status(body.operationId).operation.state, 'unknown', key);
    assert.equal(fs.readFileSync(file, 'utf8'), bytes);
  }
});

test('actual Settings handlers toggle independently through queue and publication to real NativeWorkbench', async t => {
  const { wb, options } = fixture(t); save(wb);
  const a = await harness({ snapshot: () => wb.snapshot(), receipt: body => wb.save(body),
    previewReply: body => wb.preview(body), operationReply: body => wb.operation(body), queryReply: id => wb.status(id) });
  const ids = ['toggle-claude-guard', 'settings-vibeguard-toggle', 'settings-stale-reasoning-toggle'];
  a.$('tab-settings').click(); await tick();
  for (const [index, id] of ids.entries()) {
    a.$(id).dispatchEvent(makeEvent('click')); await a.save();
    const expected = Object.fromEntries(FLAGS.map((key, n) => [key, n <= index]));
    assert.deepEqual(project(wb.snapshot().settings), expected);
    assert.equal(a.$(id).getAttribute('aria-checked'), 'true');
  }
  a.$('settings-vibeguard-toggle').click(); await a.save();
  assert.deepEqual(project(wb.snapshot().settings), { claudeGuardEnabled: true, vibeguardEnabled: false, staleReasoningEnabled: true });
  assert.deepEqual(project(readBehaviorSettings(options)), off, 'autosave only saves private intent');
  a.$('preview-generate-btn').click(); await tick();
  assert.equal(a.$('publish-exec-btn').disabled, false);
  assert.match(content(a.$('publication-warnings')), /重新加载|重载/);
  a.$('publish-exec-btn').click(); await tick();
  assert.deepEqual(project(readBehaviorSettings(options)), { claudeGuardEnabled: true, vibeguardEnabled: false, staleReasoningEnabled: true });
  assert.equal(readBehaviorSettings(options).runtimeConfirmed, false);
});
