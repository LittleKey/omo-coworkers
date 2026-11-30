import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initialDraft, recommendations, validateDraft, validateState, WorkbenchState } from '../openchamber/native-config/workbench-state.mjs';
import { projectDraft, importNativeDraft } from '../openchamber/native-config/workbench-projection.mjs';
import { Workbench } from '../openchamber/native-config/workbench.mjs';

const fixtures = path.resolve('.opencode/work/workbench-fixtures');
fs.mkdirSync(fixtures, { recursive: true, mode: 0o700 });
const directory = () => fs.mkdtempSync(path.join(fixtures, 'defaults-'));

test('new defaults project finite portable native leaves while preserving external domains', () => {
  const draft = validateDraft(initialDraft());
  assert.ok(Object.values(draft.roles).every(role => role.enabled));
  assert.deepEqual(draft.settings, { allowGlobalWrites: false, claudeGuardEnabled: false });
  assert.equal(draft.roles.oracle.model, 'magpie/auto/gemini-4-neon');
  assert.equal(draft.roles.oracle.variant, 'high');
  const native = { provider: { opaque: 'keep' }, council: { default_preset: 'personal', presets: {
    personal: { seats: [{ model: 'custom/seat', variant: 'custom' }] } } },
    agents: { 'councillor-personal': { model: 'custom/seat' } },
    acpAgents: { claude: { env: { UNKNOWN: 'opaque', ANTHROPIC_MODEL: 'protected-model',
      CLAUDE_CODE_EFFORT_LEVEL: 'protected-effort' } } } };
  const result = projectDraft(JSON.stringify(native), draft), after = JSON.parse(result.text);
  assert.deepEqual(after.provider, native.provider);
  assert.deepEqual(after.council, native.council);
  assert.deepEqual(after.agents['councillor-personal'], native.agents['councillor-personal']);
  assert.deepEqual(after.acpAgents.claude.env, { ...native.acpAgents.claude.env,
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1',
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '0' });
  for (const id of ['claude', 'antigravity']) {
    assert.equal(draft.roles[id].requestedVariant, 'high');
    const role = after.acpAgents[id];
    assert.equal(role.timeoutMs, 3600000);
    assert.equal(role.permissionMode, 'ask');
    assert.equal(role.command, id === 'claude' ? 'claude-agent-acp' : 'agy');
    assert.deepEqual(role.args, id === 'claude' ? [] : ['acp']);
    for (const key of ['cwd', 'variant', 'requestedVariant']) assert.equal(Object.hasOwn(role, key), false);
  }
  assert.deepEqual(after.disabled_agents, []);
  assert.ok(result.entries.every(({ keys }) => keys[0] === 'disabled_agents' ||
    keys[0] === 'agents' && ['model', 'variant', 'skills', 'mcps'].includes(keys[2]) ||
    keys[0] === 'acpAgents' && ['wrapperModel', 'command', 'args', 'cwd', 'permissionMode', 'timeoutMs', 'env'].includes(keys[2])));
  native.acpAgents.claude.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS = 'custom';
  assert.throws(() => projectDraft(JSON.stringify(native), draft), e => e.code === 'INVALID_VALUE');
});

test('old persisted drafts and metadata survive reopen and model-only recommendation adoption', () => {
  const root = directory(), data = directory(), store = new WorkbenchState(data);
  const old = structuredClone(store.state);
  old.draft.recommendationVersion = '8.0.2';
  old.draft.roles.observer.enabled = false;
  old.draft.roles.oracle.model = 'custom/model';
  old.draft.roles.claude.timeoutMs = 0;
  old.draft.roles.claude.requestedVariant = 'old-intent';
  old.draft.roles.claude.behaviorEnv = { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' };
  old.recommendationBase.version = '8.0.2';
  old.recommendationBase.roles.claude.requestedVariant = 'medium';
  old.revision = 1;
  old.mutations = [{ id: 'old_save_1', hash: 'a'.repeat(64), revision: 1 }];
  old.writeConsent = { targetId: 'b'.repeat(64), fileIdentity: 'c'.repeat(64) };
  old.published = { revision: 1, operationId: 'old_publish_1', appliedDraft: structuredClone(old.draft),
    nativeHash: 'd'.repeat(64), createdAt: 123 };
  store.persist(validateState(old));
  const file = path.join(data, 'workbench-state.json'), bytes = fs.readFileSync(file);
  const reopened = new Workbench({ root, directory: data });
  assert.deepEqual(reopened.private.state, old);
  assert.deepEqual(fs.readFileSync(file), bytes);
  const draft = reopened.private.snapshot().draft;
  // Submit a model-only adoption through the existing save contract.
  draft.roles.designer = { ...draft.roles.designer, ...recommendations.roles.designer };
  draft.recommendationVersion = recommendations.version;
  reopened.save({ expectedRevision: 1, mutationId: 'adopt_models_1', draft });
  const next = new WorkbenchState(data).state;
  assert.deepEqual(next.recommendationBase, recommendations);
  assert.equal(next.draft.roles.observer.enabled, false);
  assert.equal(next.draft.roles.oracle.model, 'custom/model');
  assert.equal(next.draft.roles.claude.timeoutMs, 0);
  assert.equal(next.draft.roles.claude.requestedVariant, 'old-intent');
  assert.deepEqual(next.draft.roles.claude.behaviorEnv, old.draft.roles.claude.behaviorEnv);
  assert.deepEqual(next.published, old.published);
  assert.deepEqual(next.writeConsent, old.writeConsent);
  assert.deepEqual(next.mutations[0], old.mutations[0]);
  for (const [id, role] of Object.entries(next.recommendationBase.roles))
    assert.ok(Object.keys(role).every(key => (['claude', 'antigravity'].includes(id) ?
      ['wrapperModel', 'requestedVariant'] : ['model', 'variant']).includes(key)));
});

test('native import retains explicit old behavior rather than applying fresh draft defaults', () => {
  const draft = importNativeDraft(JSON.stringify({ disabled_agents: ['observer'], agents: {
    oracle: { model: 'custom/native', variant: 'custom' } }, acpAgents: { claude: {
    timeoutMs: 0, env: { CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '0', UNKNOWN: 'never-import' } } } }));
  assert.equal(draft.roles.observer.enabled, false);
  assert.equal(draft.roles.oracle.model, 'custom/native');
  assert.equal(draft.roles.claude.timeoutMs, 0);
  assert.deepEqual(draft.roles.claude.behaviorEnv, { CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '0' });
  assert.equal(JSON.stringify(draft).includes('never-import'), false);
});

test('command-only native ACP entries preserve absent optional behavior', () => {
  for (const env of [undefined, {}, { CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '0' }]) {
    const claude = { command: 'local-claude', ...(env === undefined ? {} : { env }) };
    const native = { acpAgents: { claude, antigravity: { command: 'local-agy' } } };
    const draft = importNativeDraft(JSON.stringify(native));
    for (const id of ['claude', 'antigravity']) {
      assert.equal(draft.roles[id].timeoutMs, 0);
      assert.equal(draft.roles[id].permissionMode, 'ask');
      assert.equal(Object.hasOwn(draft.roles[id], 'wrapperModel'), false);
      assert.equal(Object.hasOwn(draft.roles[id], 'cwd'), false);
    }
    assert.deepEqual(draft.roles.claude.behaviorEnv, env);
    assert.equal(Object.hasOwn(draft.roles.antigravity, 'behaviorEnv'), false);
    // Supply the required wrapper explicitly to inspect projection of imported behavior.
    for (const id of ['claude', 'antigravity']) draft.roles[id].wrapperModel = 'custom/wrapper';
    const after = JSON.parse(projectDraft(JSON.stringify(native), draft).text);
    assert.deepEqual(after.acpAgents.claude.env, env);
    assert.equal(after.acpAgents.claude.timeoutMs, 0);
    assert.equal(after.acpAgents.antigravity.timeoutMs, 0);
  }
  const invalid = JSON.stringify({ acpAgents: { claude: { command: 'local-claude',
    env: { CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: 'noncanonical' } } } });
  assert.throws(() => importNativeDraft(invalid), e => e.code === 'INVALID_VALUE');
  assert.throws(() => projectDraft(invalid, initialDraft()), e => e.code === 'INVALID_VALUE');
  const absent = importNativeDraft('{}');
  assert.equal(absent.roles.claude.timeoutMs, 0);
  assert.equal(Object.hasOwn(absent.roles.claude, 'behaviorEnv'), false);
  assert.equal(absent.roles.claude.wrapperModel, recommendations.roles.claude.wrapperModel);
  assert.equal(initialDraft().roles.claude.timeoutMs, 3600000);
});
