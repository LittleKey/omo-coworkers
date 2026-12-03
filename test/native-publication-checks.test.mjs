import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { hash } from '../openchamber/native-config/native-primitives.mjs';

// Publication is gated by machine checks the service runs itself. These tests
// prove the pre-WAL boundaries of that format: nothing is journaled or written
// unless the current preview format, its executed checks and the target agree.
const base = path.join(process.env.HOME, '.cache/omo-coworkers-tests/native-json-backend/fixtures');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
const dir = () => fs.mkdtempSync(path.join(base, 'checks-'));
const minimal = '{"agents":{"oracle":{"model":"fixture/model"}}}';
const settings = { allowGlobalWrites: true, claudeGuardEnabled: false };
const CODES = ['sourceValidated', 'candidateCompiled', 'targetBound', 'promptAssetsChecked', 'behaviorReadable', 'recoveryClear', 'writeSwitch'];
const ATTESTATIONS = ['managedPresetWrite', 'nativeCandidateRoot', 'defaultManagedHost', 'workPaused', 'overwriteAuthority', 'userConsent', 'guardChange', 'guardEnable'];
function fixture(text = '{}') {
  const root = dir(), directory = dir(), file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, text, { mode: 0o600 });
  return { root, directory, file, wb: new NativeWorkbench({ root, directory }) };
}
const save = (wb, text = minimal, extra = {}) =>
  wb.save({ expectedRevision: wb.snapshot().revision, layerRevision: wb.snapshot().layers.revision, mutationId: `mutation_${crypto.randomUUID()}`, text, settings, ...extra });
// The current client envelope: no attestation is echoed.
function preview(wb) {
  const p = wb.preview({ revision: wb.snapshot().revision, mode: 'publish' });
  return { p, request: { operationId: `operation_${crypto.randomUUID()}`, previewId: p.previewId,
    revision: p.revision, diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: [] } };
}
const noWal = (wb, request) => assert.equal(wb.load(`operation-${request.operationId}.json`), null);
const refused = (wb, request, code) => assert.throws(() => wb.operation(request), error => error.code === code);

test('preview reports the checks the service executed and reminders it cannot verify; it issues no attestation list', () => {
  const { wb, file } = fixture(); save(wb);
  const { p } = preview(wb), stored = wb.read('preview.json');
  assert.equal(stored.format, 10);
  assert.deepEqual(Object.keys(stored).sort(), ['format', 'previewId', 'revision', 'text', 'sourceHash', 'candidateHash', 'diffDigest',
    'assets', 'settings', 'requiredConfirmations', 'checks', 'warnings', 'target', 'beforeHash', 'behaviorRevision', 'expiresAt'].sort());
  assert.deepEqual(p.requiredConfirmations, []);
  assert.deepEqual(p.checks, CODES.map(code => ({ code, status: 'passed' })));
  assert.deepEqual(p.blockers, []);
  assert.deepEqual(p.warnings.map(item => item.code), ['RUNTIME_BINDING_UNVERIFIED', 'WORK_PAUSED_UNVERIFIED', 'MANUAL_RELOAD_REQUIRED']);
  assert.ok(p.warnings.every(item => typeof item.message === 'string' && item.message.length > 0));
  // The digest formula is unchanged: checks and reminders do not alter what was reviewed.
  assert.equal(p.diffDigest, hash(JSON.stringify({ changes: p.changes, assets: p.assets, candidateHash: p.candidateHash, settings: wb.snapshot().settings })));
  for (const key of ATTESTATIONS) assert.equal(JSON.stringify(p).includes(key), false);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('the write switch is a machine check: OFF fails writeSwitch, blocks the preview and refuses publication before the WAL', () => {
  const { wb, file } = fixture(); save(wb, minimal, { settings: { ...settings, allowGlobalWrites: false } });
  const { p, request } = preview(wb);
  assert.deepEqual(p.checks.find(item => item.code === 'writeSwitch'), { code: 'writeSwitch', status: 'failed' });
  assert.equal(p.checks.filter(item => item.status === 'passed').length, CODES.length - 1);
  assert.deepEqual(p.blockers, ['READ_ONLY']);
  refused(wb, request, 'READ_ONLY');
  noWal(wb, request); assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('a preview that lists a failed check stays unpublishable after the switch is turned on; only a fresh preview publishes', () => {
  const { wb, file } = fixture(); save(wb, minimal, { settings: { ...settings, allowGlobalWrites: false } });
  const stale = preview(wb);
  assert.deepEqual(stale.p.checks.find(item => item.code === 'writeSwitch'), { code: 'writeSwitch', status: 'failed' });
  // The same text is saved again with the switch ON: the draft moves on, the OFF preview stays stored.
  save(wb, minimal, { settings });
  assert.equal(wb.snapshot().settings.allowGlobalWrites, true);
  // The checks inside operation() are recomputed from the preview's own (OFF) settings, so the
  // failed writeSwitch would agree with itself: the failed check itself must refuse the preview.
  refused(wb, stale.request, 'STALE_PREVIEW');
  noWal(wb, stale.request); assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  assert.equal(wb.read('preview.json').previewId, stale.p.previewId, 'a refusal leaves the stored preview as it was');
  // A preview generated from the current state lists every check as passed and publishes once.
  const { p, request } = preview(wb);
  assert.deepEqual(p.checks, CODES.map(code => ({ code, status: 'passed' })));
  assert.deepEqual(p.blockers, []);
  assert.equal(wb.operation(request).operation.state, 'applied');
  assert.notEqual(fs.readFileSync(file, 'utf8'), '{}');
});

test('an unresolved publication fails recoveryClear at preview time and blocks any new publication until it is resolved', () => {
  const { wb, file } = fixture(); save(wb); const first = preview(wb);
  const atomic = wb.native.atomic.bind(wb.native);
  wb.native.atomic = (name, ...args) => { if (name.endsWith('.jsonc')) throw new Error('before replacement'); return atomic(name, ...args); };
  assert.equal(wb.operation(first.request).operation.state, 'unknown');
  const { p, request } = preview(wb);
  assert.deepEqual(p.checks.find(item => item.code === 'recoveryClear'), { code: 'recoveryClear', status: 'failed' });
  assert.deepEqual(p.blockers, ['RECOVERY_REQUIRED']);
  refused(wb, request, 'RECOVERY_REQUIRED');
  noWal(wb, request);
  assert.deepEqual(fs.readdirSync(wb.directory).filter(name => name.startsWith('operation-')), [`operation-${first.request.operationId}.json`]);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('an attestation-era (format 6) preview record is refused before the WAL whatever the client echoes', () => {
  const { wb, file } = fixture(); save(wb); const { request } = preview(wb);
  const { checks, warnings, ...old } = wb.read('preview.json');
  wb.put('preview.json', { ...old, format: 6, requiredConfirmations: ['managedPresetWrite'] });
  for (const confirmations of [['managedPresetWrite'], []]) refused(wb, { ...request, confirmations }, 'STALE_PREVIEW');
  noWal(wb, request); assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('a stored preview whose checks or reminders were altered after review is refused before the WAL', () => {
  for (const change of ['status', 'reminder', 'missing']) {
    const { wb, file } = fixture(); save(wb); const { request } = preview(wb), stored = wb.read('preview.json');
    if (change === 'status') stored.checks[5].status = 'failed';
    if (change === 'reminder') stored.warnings[0].message = 'altered reminder';
    if (change === 'missing') stored.warnings.pop();
    wb.put('preview.json', stored);
    refused(wb, request, 'STALE_PREVIEW');
    noWal(wb, request); assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  }
});

test('echoing any attestation is refused before the WAL; only the empty list publishes, and only once', () => {
  const { wb, file } = fixture(); save(wb); const { p, request } = preview(wb);
  for (const key of [...ATTESTATIONS, 'anything']) {
    const attempt = { ...request, operationId: `operation_${crypto.randomUUID()}`, confirmations: [key] };
    refused(wb, attempt, 'CONFIRMATION_REQUIRED');
    noWal(wb, attempt);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  assert.equal(wb.operation(request).operation.state, 'applied');
  assert.equal(wb.operation(request).operation.state, 'applied');
  assert.equal(hash(fs.readFileSync(file, 'utf8')), p.candidateHash);
  // The journaled operation keeps its own format, so older records stay queryable.
  assert.equal(wb.read(`operation-${request.operationId}.json`).format, 6);
  assert.equal(wb.status(request.operationId).operation.state, 'applied');
});
