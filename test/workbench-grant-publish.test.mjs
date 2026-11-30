import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Workbench } from '../openchamber/native-config/workbench.mjs';
import { initialDraft, digest } from '../openchamber/native-config/workbench-state.mjs';
import { projectDraft } from '../openchamber/native-config/workbench-projection.mjs';
import { parse } from '../openchamber/native-config/generator.mjs';

const base = path.resolve('.opencode/work/role-grant-native-publish/fixtures');
fs.mkdirSync(base, { recursive: true });
const dir = () => fs.mkdtempSync(path.join(base, 'publish-'));
const legacy = () => initialDraft({ grantDefaults: false });
test('explicitly selected installed OMO 3.0.8 loader consumes published literal grant arrays', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT;
  if (!installed) return t.skip('OMO_SLIM_PACKAGE_ROOT not supplied; installed loader parity unavailable');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, '3.0.8');
  const draft = legacy(); draft.roles.fixer.skills = ['*', '!literal', '*']; draft.roles.fixer.mcps = [];
  const root = dir(), file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, projectDraft('{}', draft).text, { mode: 0o600 });
  const script = `import assert from 'node:assert/strict'; import {pathToFileURL} from 'node:url';
    const native=await import(pathToFileURL(${JSON.stringify(path.join(installed, 'dist/chunks/plugin-3x21gfn2.js'))}));
    const config=native.loadPluginConfigFromPath(${JSON.stringify(file)});
    assert.deepEqual(config.agents.fixer.skills, ['*','!literal','*']);
    assert.deepEqual(config.agents.fixer.mcps, []);`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, XDG_CACHE_HOME: root,
      XDG_CONFIG_HOME: root, XDG_DATA_HOME: root, XDG_STATE_HOME: root,
      OPENCODE_CONFIG_DIR: root, OMO_DISABLE_POSTHOG: '1' }, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
});
const rejects = (fn, code) => assert.throws(fn, error => error.code === code);
function fixture(text = '{}', draft = legacy()) {
  const root = dir(), directory = dir(), file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, text, { mode: 0o600 });
  const wb = new Workbench({ root, directory });
  draft.settings.allowGlobalWrites = true;
  wb.save({ expectedRevision: 0, mutationId: 'mutation_start', draft });
  return { root, directory, file, wb };
}
function preview(wb) {
  const p = wb.preview({ revision: wb.snapshot().revision, mode: 'publish' });
  return { p, request: { operationId: 'operation_grants', previewId: p.previewId, revision: p.revision,
    diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: p.requiredConfirmations } };
}

test('literal grant source paths preserve JSONC comments, siblings, opaque roles and unselected presets', () => {
  for (const nested of [false, true]) {
    const role = { fixer: { skills: ['old'], mcps: ['server'], unknown: 'keep' } };
    const native = { preset: 'a.b', presets: { 'a.b': nested ? { agents: role } : role,
      opaque: { arbitrary: false } }, agents: { 'councillor-seat': { skills: ['seat'] } },
      council: { seats: ['keep'] }, acpAgents: { claude: { unknown: 'keep' } } };
    const text = '// keep comment\n' + JSON.stringify(native);
    const draft = legacy(); draft.roles.fixer.skills = ['*', '!literal', '*', ' spaced ']; draft.roles.fixer.mcps = [];
    const projected = projectDraft(text, draft), result = JSON.parse(JSON.stringify(parse(projected.text)));
    const selected = nested ? result.presets['a.b'].agents.fixer : result.presets['a.b'].fixer;
    assert.deepEqual(selected.skills, draft.roles.fixer.skills); assert.deepEqual(selected.mcps, []);
    assert.equal(selected.unknown, 'keep'); assert.ok(projected.text.includes('// keep comment'));
    assert.deepEqual(result.presets.opaque, native.presets.opaque);
    assert.deepEqual(result.council, native.council);
    assert.deepEqual(result.agents['councillor-seat'], native.agents['councillor-seat']);
    assert.equal(result.acpAgents.claude.unknown, 'keep');
    assert.deepEqual(projected.entries.find(cell => cell.keys.at(-1) === 'skills').keys,
      ['presets', 'a.b', ...(nested ? ['agents'] : []), 'fixer', 'skills']);
    assert.ok(projected.changes.every(change => change.classification === 'cold'));
    native.agents.fixer = { skills: ['direct'] };
    const direct = parse(projectDraft(JSON.stringify(native), draft).text);
    assert.deepEqual(direct.agents.fixer.skills, draft.roles.fixer.skills);
    assert.deepEqual((nested ? direct.presets['a.b'].agents : direct.presets['a.b']).fixer.skills, ['old']);
  }
});

test('missing private grants preserve native values and unsupported unmanaged modifiers', () => {
  const native = { agents: { fixer: { skills: ['external'], mcps: ['external'], skills_add: [] } } };
  const draft = legacy();
  assert.deepEqual(parse(projectDraft(JSON.stringify(native), draft).text).agents.fixer.skills, ['external']);
  draft.roles.fixer.skills = [];
  rejects(() => projectDraft(JSON.stringify(native), draft), 'COMPLEX_GRANT_SOURCE');
});

test('default grants publish only after preview and explicit risk confirmation; restart/replay decodes grant journals', () => {
  const draft = initialDraft(), { wb, root, directory, file } = fixture('{}', draft);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  const { p, request } = preview(wb);
  assert.ok(p.risks.includes('roleGrants')); assert.ok(p.requiredConfirmations.includes('roleGrants'));
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  rejects(() => wb.operation({ ...request, confirmations: request.confirmations.filter(v => v !== 'roleGrants') }), 'CONFIRMATION_REQUIRED');
  // A refused operation may be retried because no journal was committed.
  assert.equal(wb.operation(request).operation.state, 'applied');
  assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).agents.fixer.skills, ['use-modern-go']);
  const reopened = new Workbench({ root, directory });
  assert.equal(reopened.status(request.operationId).operation.state, 'applied');
  assert.equal(reopened.operation(request).operation.state, 'applied');
  assert.ok(!preview(reopened).p.risks.includes('roleGrants'));
});

test('empty array revokes; missing field relinquishes without deleting native grants', () => {
  const draft = legacy(); draft.roles.fixer.skills = [];
  const { wb, file } = fixture('{"agents":{"fixer":{"skills":["old"],"mcps":["preserve"]}}}', draft);
  const { request } = preview(wb); wb.operation(request);
  assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).agents.fixer.skills, []);
  assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).agents.fixer.mcps, ['preserve']);
  const next = wb.snapshot().draft; delete next.roles.fixer.skills;
  wb.save({ expectedRevision: 1, mutationId: 'mutation_unset', draft: next });
  assert.ok(!preview(wb).p.risks.includes('roleGrants'));
  assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).agents.fixer.skills, []);
});

test('wrong binding, external drift and latest write gate refuse native grant writes', () => {
  for (const scenario of ['wrong', 'drift', 'off', 'stale']) {
    const draft = legacy(); draft.roles.fixer.skills = ['new'];
    const { wb, file } = fixture('{}', draft), { request } = preview(wb);
    if (scenario === 'wrong') {
      rejects(() => wb.operation({ ...request, diffDigest: 'bad' }), 'STALE_PREVIEW');
    } else if (scenario === 'drift') {
      fs.writeFileSync(file, '{"external":"third"}');
      rejects(() => wb.operation(request), 'CONFLICT');
    } else if (scenario === 'stale') {
      preview(wb); rejects(() => wb.operation(request), 'STALE_PREVIEW');
    } else {
      const next = wb.snapshot().draft; next.settings.allowGlobalWrites = false;
      wb.save({ expectedRevision: 1, mutationId: 'mutation_gate', draft: next });
      rejects(() => wb.operation(request), 'READ_ONLY');
    }
    assert.equal(parse(fs.readFileSync(file, 'utf8')).agents, undefined);
  }
});

test('hot apply refuses grant arrays even with trusted runtime evidence', () => {
  const draft = legacy(); draft.roles.fixer.skills = ['new'];
  const { wb } = fixture('{}', draft);
  wb.runtimeEvidence = { version: '3.0.8', rootBound: true, noProjectShadow: true,
    gates: { liveConfigRefresh: true, presetRouting: true }, registeredEnabled: ['fixer'] };
  rejects(() => wb.preview({ revision: 1, mode: 'hot' }), 'HOT_UNVERIFIED');
});

test('response loss permits conditional restore of original absent or preset array grants', () => {
  for (const original of ['{}', '{"preset":"a.b","presets":{"a.b":{"agents":{"fixer":{"skills":["original"]}}}}}']) {
    const draft = legacy(); draft.roles.fixer.skills = [];
    const { wb, file, root, directory } = fixture(original, draft), { request } = preview(wb);
    const atomic = wb.native.atomic.bind(wb.native);
    wb.native.atomic = (...args) => { const result = atomic(...args); if (args[0].endsWith('.jsonc')) throw new Error('lost response'); return result; };
    const result = wb.operation(request);
    assert.equal(result.operation.state, 'unknown');
    assert.equal(result.operation.recovery.action, 'conditional-restore');
    wb.native.atomic = atomic;
    const restored = wb.restore(request.operationId, { confirm: true, recoveryDigest: result.operation.recovery.digest });
    assert.equal(restored.operation.state, 'restored');
    const after = parse(fs.readFileSync(file, 'utf8'));
    if (original === '{}') assert.equal(Object.hasOwn(after.agents?.fixer ?? {}, 'skills'), false);
    else assert.deepEqual(after.presets['a.b'].agents.fixer.skills, ['original']);
    assert.equal(new Workbench({ root, directory }).status(request.operationId).operation.state, 'restored');
  }
});

test('unknown operation recovery never clobbers third-value drift; restart resolves after-write response loss', () => {
  for (const drift of [false, true]) {
    const draft = legacy(); draft.roles.fixer.skills = ['new'];
    const { wb, file, root, directory } = fixture('{}', draft), { request } = preview(wb);
    const atomic = wb.native.atomic.bind(wb.native);
    wb.native.atomic = (...args) => { const result = atomic(...args); if (args[0].endsWith('.jsonc')) throw new Error('lost response'); return result; };
    const result = wb.operation(request);
    assert.equal(result.operation.state, 'unknown');
    if (drift) {
      fs.writeFileSync(file, '{"agents":{"fixer":{"skills":["third"]}},"external":true}');
      rejects(() => wb.restore(request.operationId, { confirm: true, recoveryDigest: result.operation.recovery.digest }), 'CONFLICT');
      assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).agents.fixer.skills, ['third']);
    } else assert.equal(new Workbench({ root, directory }).status(request.operationId).operation.state, 'applied');
  }
});

test('persisted pre-grant preview cannot authorize new projection effects after upgrade', () => {
  const draft = legacy(); draft.roles.fixer.skills = ['new'];
  const { wb, root, directory, file } = fixture('{}', draft);
  const { request } = preview(wb);
  // Accepted private-editor preview: grant intent was stored but not projected.
  const old = wb.load('workbench-preview.json');
  old.changes = old.changes.filter(change => !/\.(skills|mcps)$/.test(change.field));
  old.diffDigest = digest(old.changes);
  old.risks = old.risks.filter(risk => risk !== 'roleGrants');
  old.requiredConfirmations = old.requiredConfirmations.filter(risk => risk !== 'roleGrants');
  wb.put('workbench-preview.json', old);
  const oldRequest = { ...request, diffDigest: old.diffDigest, confirmations: old.requiredConfirmations };
  const reopened = new Workbench({ root, directory });
  const nativeBefore = fs.readFileSync(file, 'utf8'), filesBefore = fs.readdirSync(root);
  rejects(() => reopened.operation(oldRequest), 'STALE_PREVIEW');
  assert.equal(fs.readFileSync(file, 'utf8'), nativeBefore);
  assert.deepEqual(fs.readdirSync(root).filter(name => name !== '.omo-coworkers'), filesBefore);
  // Acquiring the existing native lock may create its otherwise empty parent.
  assert.deepEqual(fs.readdirSync(path.join(root, '.omo-coworkers')), []);
  assert.equal(fs.existsSync(path.join(directory, `operation-${request.operationId}.json`)), false);
  const fresh = preview(reopened);
  assert.ok(fresh.p.requiredConfirmations.includes('roleGrants'));
  assert.equal(reopened.operation(fresh.request).operation.state, 'applied');
  assert.deepEqual(parse(fs.readFileSync(file, 'utf8')).agents.fixer.skills, ['new']);
});

test('recomputed effects and risks must match stored review before WAL', () => {
  for (const tamper of ['changes', 'risks']) {
    const draft = legacy(); draft.roles.fixer.skills = ['new'];
    const { wb, directory, file } = fixture('{}', draft), { request } = preview(wb);
    const stored = wb.load('workbench-preview.json');
    if (tamper === 'changes') {
      stored.changes.find(change => change.field === 'agents.fixer.skills').after = ['different'];
      stored.diffDigest = digest(stored.changes);
    } else {
      stored.risks.push('guardEnable'); stored.requiredConfirmations.push('guardEnable');
    }
    wb.put('workbench-preview.json', stored);
    rejects(() => wb.operation({ ...request, diffDigest: stored.diffDigest,
      confirmations: stored.requiredConfirmations }), 'STALE_PREVIEW');
    assert.equal(fs.readFileSync(file, 'utf8'), '{}');
    assert.equal(fs.existsSync(path.join(directory, `operation-${request.operationId}.json`)), false);
  }
});
