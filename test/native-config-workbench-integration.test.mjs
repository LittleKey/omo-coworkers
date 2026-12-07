import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createModelCatalog } from '../openchamber/service/model-catalog.mjs';
import { createService } from '../openchamber/service/main.mjs';
import { modelId } from '../openchamber/panel/model.js';
import { parse, hash } from '../openchamber/native-config/native-primitives.mjs';
import { readBehaviorSettings } from '../openchamber/service/behavior-settings.mjs';

const fixtures = path.join(process.env.HOME, '.cache/omo-coworkers-tests/workbench-fixtures');
fs.mkdirSync(fixtures, { recursive: true, mode: 0o700 });
const directory = () => fs.mkdtempSync(path.join(fixtures, 'integration-'));

test('mocked fixed CLI → real service/models → panel opaque modelId', async () => {
  const token = 'integration-token-16', selected = directory();
  const catalog = createModelCatalog({
    runCli: async (args, { context }) => {
      assert.equal(context, selected);
      if (args.length !== 1) assert.deepEqual(args,
        ['api', 'GET', `/api/model?${new URLSearchParams({ 'location[directory]': selected })}`]);
      return args.length === 1 ? 'magpie/agy-cli/gemini/opaque'
        : JSON.stringify({ location: { directory: selected }, data: [{ providerID: 'magpie', modelID: 'agy-cli/gemini/opaque',
          variants: [{ id: 'high', settings: { token: 'never' } }, { id: 'low' }] }] });
    },
  });
  const server = createService({ root: directory(), dataDir: directory(), token, catalog });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const get = () => fetch(`http://127.0.0.1:${server.address().port}/models?directory=${encodeURIComponent(selected)}`,
    { headers: { authorization: `Bearer ${token}` } }).then(r => r.json());
  try {
    const result = await get();
    assert.equal(result.status, 'available');
    assert.equal(modelId(result.models[0]), 'magpie/agy-cli/gemini/opaque');
    assert.deepEqual(result.models[0].variants, ['high', 'low']);
    assert.equal(JSON.stringify(result).includes('underlying-alias'), false);
    assert.equal(JSON.stringify(result).includes('never'), false);
    assert.equal(result.runtimeBinding.configRoot, 'unverified');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('actual authenticated v5 HTTP source autosave → incremental preset preview → machine checks → readback', async () => {
  const root = directory(), dataDir = directory(), token = 'integration-token-16';
  const file = path.join(root, 'oh-my-opencode-slim.jsonc');
  const unmanagedSecret = 'fixture-unprojected-unmanaged-secret-8d326f71';
  const before = JSON.stringify({ preset: 'team.v1', presets: { 'team.v1': { oracle: { model: 'user/model' } } },
    unmanaged: { secret: unmanagedSecret } });
  fs.writeFileSync(file, before, { mode: 0o600 });
  const catalog = { async get() { return { models: [], status: 'unbound' }; }, dispose() {} };
  const server = createService({ root, dataDir, token, catalog });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const call = async (method, route, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, value: await response.json() };
  };
  try {
    const initial = (await call('GET', '/workbench')).value;
    assert.equal(initial.apiVersion, 5);
    const candidate = JSON.parse(initial.draft.text);
    candidate.agents.oracle.model = 'magpie/agy-cli/model/with/slashes';
    const text = JSON.stringify(candidate);
    const saved = await call('PATCH', '/workbench/draft', {
      expectedRevision: 0, layerRevision: initial.layers.revision, mutationId: 'integration_save', text,
      settings: {allowGlobalWrites:true,claudeGuardEnabled:false,vibeguardEnabled:true,staleReasoningEnabled:true},
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.value.settings.vibeguardEnabled, true);
    assert.equal(saved.value.settings.staleReasoningEnabled, true);
    assert.equal(readBehaviorSettings({ root }).vibeguardEnabled, false, 'private autosave does not activate the feature');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(fs.existsSync(path.join(root, 'oh-my-opencode-slim/oracle_append.md')), false);
    const preview = (await call('POST', '/workbench/preview', { revision: 1, mode: 'publish' })).value;
    assert.ok(preview.changes.some(c => c.keys[0] === 'presets' && c.keys[1] === 'omo-coworkers' && c.kind === 'added'));
    assert.ok(!preview.changes.some(c => c.keys[0] === 'presets' && c.keys[1] === 'team.v1'));
    // Publication is gated by the service's own machine checks; no attestation list is issued.
    assert.deepEqual(preview.requiredConfirmations, []);
    assert.ok(preview.checks.every(item => item.status === 'passed'));
    assert.deepEqual(preview.blockers, []);
    assert.deepEqual(preview.checks.map(item => item.code), ['sourceValidated', 'candidateCompiled', 'targetBound', 'promptAssetsChecked', 'behaviorReadable', 'recoveryClear', 'writeSwitch']);
    assert.ok(preview.assets.some(c => c.path.endsWith('oracle_append.md')));
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const request = { operationId: 'integration_operation', previewId: preview.previewId,
      revision: 1, diffDigest: preview.diffDigest, targetId: preview.writeTarget.targetId,
      confirmations: [] };
    const denied = await call('POST', '/workbench/operations', { ...request, confirmations: ['managedPresetWrite'] });
    assert.equal(denied.status, 409);
    assert.equal(denied.value.error.code, 'CONFIRMATION_REQUIRED');
    assert.deepEqual(denied.value.error.disposition, { operationStarted: false });
    const applied = await call('POST', '/workbench/operations', request);
    assert.equal(applied.status, 200);
    assert.equal(applied.value.operation.state, 'applied');
    const behavior = readBehaviorSettings({ root });
    assert.equal(behavior.claudeGuardEnabled, false);
    assert.equal(behavior.vibeguardEnabled, true);
    assert.equal(behavior.staleReasoningEnabled, true);
    assert.equal(behavior.runtimeConfirmed, false);
    assert.equal(behavior.reloadRequired, true);
    assert.equal((await call('GET', '/workbench/operations/integration_operation')).value.operation.state, 'applied');
    assert.equal((await call('POST', '/workbench/operations', request)).value.operation.state, 'applied');
    const native = parse(fs.readFileSync(file, 'utf8'));
    for (const key of ['claudeGuardEnabled', 'vibeguardEnabled', 'staleReasoningEnabled']) assert.equal(JSON.stringify(native).includes(key), false);
    assert.equal(native.presets['omo-coworkers'].agents.oracle.model, 'magpie/agy-cli/model/with/slashes');
    assert.equal(native.unmanaged.secret, unmanagedSecret);
    assert.equal(native.presets['team.v1'].oracle.model, 'user/model');
    assert.equal(hash(fs.readFileSync(file,'utf8')), preview.candidateHash);
    assert.ok(native.presets['omo-coworkers'].agents['document-writer'].description);
    assert.ok(fs.readFileSync(path.join(root, 'oh-my-opencode-slim/oracle_append.md'), 'utf8').length);
    const final = (await call('GET', '/workbench')).value;
    assert.equal(final.revision, 1);
    assert.equal(final.capabilities.restore, false);
    assert.equal(final.published.operationId, 'integration_operation');
    // Bundled routing text legitimately contains “preserve”; check the exact
    // unmanaged fixture secret across every response field, including layer text.
    assert.equal(JSON.stringify(final).includes(unmanagedSecret), false);
    for (const projected of [parse(final.draft.text), final.layers.global.config,
      final.layers.presetBase.config, final.layers.effective.config]) {
      assert.equal(Object.hasOwn(projected, 'unmanaged'), false);
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});
