import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createService } from '../openchamber/service/main.mjs';

test('v5 explicit native import preserves ACP native fields; managed preset publication is gated by machine checks, not attestations', async () => {
  const base = path.join(process.env.HOME, '.cache/omo-coworkers-tests/workbench-fixtures');
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const root = fs.mkdtempSync(path.join(base, 'acp-http-'));
  const dataDir = fs.mkdtempSync(path.join(base, 'acp-private-'));
  const file = path.join(root, 'oh-my-opencode-slim.jsonc');
  const agents = { oracle: { model: 'fixture/oracle', variant: 'high' } };
  fs.writeFileSync(file, JSON.stringify({ agents, acpAgents: { claude: { command: 'personal', permissionMode: 'reject',
    timeoutMs: 2147483647, env: { TOKEN: 'fixture-secret' } } } }), { mode: 0o600 });
  const token = 'a'.repeat(48);
  const server = createService({ root, dataDir, token, catalog: { get: async () => ({models:[]}), dispose() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const call = async (route, body, method = body ? 'POST' : 'GET') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method, headers: {authorization:['Bearer',token].join(' '),'content-type':'application/json'},
      ...(body ? {body:JSON.stringify(body)} : {}) });
    return { status:response.status, body:await response.json() };
  };
  try {
    const initial = (await call('/workbench')).body;
    assert.equal((await call('/workbench/import-native',{expectedRevision:0,layerRevision:initial.layers.revision,mutationId:'http_import_1',confirm:true})).status,200);
    const snapshot = (await call('/workbench')).body;
    const draft = JSON.parse(snapshot.draft.text);
    const defaultOracle = JSON.parse(snapshot.defaults.text).agents.oracle;
    assert.deepEqual(draft.agents.oracle, defaultOracle);
    assert.equal(snapshot.layers.effective.config.agents.oracle.model, agents.oracle.model);
    assert.equal(snapshot.layers.effective.config.agents.oracle.variant, agents.oracle.variant);
    assert.equal(draft.acpAgents.claude.permissionMode, 'reject');
    assert.equal(draft.acpAgents.claude.timeoutMs, 2147483647);
    assert.equal(draft.acpAgents.claude.env.TOKEN, undefined);
    Object.assign(draft.acpAgents.claude, {wrapperModel:'fixture/wrapper',args:['new'],cwd:'relative',permissionMode:'ask'});
    draft.acpAgents.claude.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS='1';
    assert.equal((await call('/workbench/draft', {expectedRevision:1,layerRevision:snapshot.layers.revision,mutationId:'http_save_1',text:JSON.stringify(draft),
      settings:{allowGlobalWrites:true,claudeGuardEnabled:false}},'PATCH')).status,200);
    const previewResponse = await call('/workbench/preview',{revision:2,mode:'publish'});
    assert.equal(previewResponse.status,200);
    const preview = previewResponse.body;
    // No attestation list: the service reports the checks it executed itself.
    assert.deepEqual(preview.requiredConfirmations, []);
    assert.deepEqual(preview.checks.map(item => [item.code, item.status]), [
      ['sourceValidated', 'passed'], ['candidateCompiled', 'passed'], ['targetBound', 'passed'], ['promptAssetsChecked', 'passed'],
      ['behaviorReadable', 'passed'], ['recoveryClear', 'passed'], ['writeSwitch', 'passed']]);
    assert.deepEqual(preview.blockers, []);
    assert.ok(preview.warnings.some(item => item.code === 'MANUAL_RELOAD_REQUIRED'));
    assert.equal(JSON.stringify(preview).includes('fixture-secret'),false);
    const request = { operationId:'http_operation_1',previewId:preview.previewId,revision:2,
      diffDigest:preview.diffDigest,targetId:preview.writeTarget.targetId,confirmations:[] };
    // A client built for the old attestation format is refused before the WAL.
    const legacy = await call('/workbench/operations',{...request,confirmations:['managedPresetWrite']});
    assert.equal(legacy.status,409); assert.equal(legacy.body.error.code,'CONFIRMATION_REQUIRED');
    assert.deepEqual(legacy.body.error.disposition,{operationStarted:false});
    const applied=await call('/workbench/operations',request);
    assert.equal(applied.body.operation.state,'applied');
    assert.equal(applied.body.operation.runtime,'pending');
    const native=JSON.parse(fs.readFileSync(file));
    assert.equal(native.preset, 'omo-coworkers');
    assert.deepEqual(native.agents, agents);
    assert.ok(fs.readFileSync(file, 'utf8').includes('"agents":' + JSON.stringify(agents)));
    assert.deepEqual(native.presets[native.preset].agents.oracle, defaultOracle);
    const published = (await call('/workbench')).body;
    assert.deepEqual(JSON.parse(published.draft.text).agents.oracle, defaultOracle);
    assert.equal(published.layers.effective.config.agents.oracle.model, agents.oracle.model);
    assert.equal(published.layers.effective.config.agents.oracle.variant, agents.oracle.variant);
    assert.equal(native.acpAgents.claude.command, 'personal');
    assert.equal(native.acpAgents.claude.permissionMode, 'ask');
    assert.equal(native.acpAgents.claude.timeoutMs, 2147483647);
    assert.equal(native.acpAgents.claude.wrapperModel, 'fixture/wrapper');
    assert.equal(native.acpAgents.claude.cwd, 'relative');
    assert.equal(native.acpAgents.claude.env.TOKEN,'fixture-secret');
    assert.equal(native.acpAgents.claude.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS,'1');
    assert.equal(native.acpAgents.claude.requestedVariant,undefined);
    assert.deepEqual(native.acpAgents.claude.args,['new']);
    for (const route of ['/undo-preview','/recover','/intent-preview'])
      assert.equal((await call(route,{})).status,410);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
