import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { createService } from '../openchamber/service/main.mjs';
const base = path.join(process.env.HOME, '.cache/omo-coworkers-tests/single-native-chain/fixtures');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
const dir = () => fs.mkdtempSync(path.join(base, 'http-'));

test('HTTP live native lock returns no-WAL proof; fresh publication succeeds and replay mismatch has no proof', async t => {
  const root = dir(), directory = dir();
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(directory, { recursive: true, force: true }); });
  const wb = new NativeWorkbench({ root, directory });
  wb.save({ expectedRevision: 0, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_1', text: '{"agents":{"oracle":{"model":"fixture/model"}}}', settings: { allowGlobalWrites: true, claudeGuardEnabled: false } });
  const p = wb.preview({ revision: 1, mode: 'publish' });
  const body = { operationId: 'operation_1', previewId: p.previewId, revision: 1, diffDigest: p.diffDigest,
    targetId: p.writeTarget.targetId, confirmations: p.requiredConfirmations };
  const lock = path.join(root, '.omo-coworkers/lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid }), { mode: 0o600 });
  const server = createService({ root, dataDir: directory, workbench: wb, token: 'review-token-at-least16', catalog: { dispose() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async (route, value) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method: 'POST', headers: { authorization: ['Bearer', 'review-token-at-least16'].join(' '), 'content-type': 'application/json' }, body: JSON.stringify(value),
    });
    return { status: response.status, value: await response.json() };
  };
  const denied = await call('/workbench/operations', body);
  assert.equal(denied.status, 409); assert.equal(denied.value.error.code, 'LOCKED');
  assert.deepEqual(denied.value.error.disposition, { operationStarted: false });
  assert.equal(wb.load('operation-operation_1.json'), null);
  assert.equal(fs.existsSync(path.join(root, 'oh-my-opencode-slim.jsonc')), false);
  fs.unlinkSync(lock);
  const preview = (await call('/workbench/preview', { revision: 1, mode: 'publish' })).value;
  const next = { ...body, operationId: 'operation_2', previewId: preview.previewId,
    diffDigest: preview.diffDigest, confirmations: preview.requiredConfirmations };
  assert.equal((await call('/workbench/operations', next)).value.operation.state, 'applied');
  const mismatch = await call('/workbench/operations', { ...next, revision: 999 });
  assert.equal(mismatch.value.error.code, 'OPERATION_MISMATCH'); assert.equal(mismatch.value.error.disposition, undefined);
});

test('authenticated catalog context remains readonly and cannot retarget native publication', async t => {
  const root = dir(), directory = dir(); let context, disposed = false;
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(directory, { recursive: true, force: true }); });
  const server = createService({ root, dataDir: directory, token: 'test-token-at-least-16',
    catalog: { async get(options) { context = options; return { models: [], status: 'unbound' }; }, dispose() { disposed = true; } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (route, options = {}) => fetch(url + route, { ...options, headers: { authorization: ['Bearer', 'test-token-at-least-16'].join(' '), 'content-type': 'application/json' } });
  try {
    assert.equal((await fetch(url + '/workbench')).status, 401);
    const before = await (await call('/workbench')).json();
    assert.equal((await call('/workbench/context', { method: 'POST', body: '{"directory":"/claimed/catalog"}' })).status, 200);
    assert.equal(context.directory, '/claimed/catalog');
    assert.deepEqual((await (await call('/workbench')).json()).writeTarget, before.writeTarget);
    assert.equal((await call('/workbench/context', { method: 'POST', body: '{"directory":"/x","root":"/evil"}' })).status, 400);
    assert.equal((await call('/models?refresh=true')).status, 200);
    assert.deepEqual(context, { directory: undefined, refresh: true });
    for (const query of ['refresh=false', 'refresh=true&refresh=true']) assert.equal((await call('/models?' + query)).status, 400);
    assert.deepEqual(fs.readdirSync(root), []);
  } finally { await new Promise(resolve => server.close(resolve)); }
  assert.equal(disposed, true);
});
