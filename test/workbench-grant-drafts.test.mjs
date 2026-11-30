import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WorkbenchState, initialDraft, validateDraft, validateState, recommendations,
  roleIds } from '../openchamber/native-config/workbench-state.mjs';

const fixtures = path.resolve('.opencode/work/role-grant-drafts/fixtures');
fs.mkdirSync(fixtures, { recursive: true, mode: 0o700 });
const directory = () => fs.mkdtempSync(path.join(fixtures, 'draft-'));
const rejects = (fn, code = 'INVALID_VALUE') => assert.throws(fn, error => error.code === code);
const absent = role => {
  assert.equal(Object.hasOwn(role, 'skills'), false);
  assert.equal(Object.hasOwn(role, 'mcps'), false);
};
const legacyDraft = () => initialDraft({ grantDefaults: false });
const receipt = draft => ({ revision: 0, operationId: 'operation_old', appliedDraft: draft,
  nativeHash: 'a'.repeat(64), createdAt: 1 });

test('initial drafts use packaged grants while model recommendations remain models-only', () => {
  const draft = initialDraft();
  const defaults = JSON.parse(fs.readFileSync(new URL('../openchamber/native-config/recommended-role-grants.json', import.meta.url)));
  for (const id of roleIds) {
    for (const key of ['skills', 'mcps']) {
      assert.equal(Object.hasOwn(draft.roles[id], key), Object.hasOwn(defaults.roles[id] ?? {}, key));
      if (Object.hasOwn(draft.roles[id], key)) assert.deepEqual(draft.roles[id][key], defaults.roles[id][key]);
    }
    absent(recommendations.roles[id]);
  }
  assert.deepEqual(validateDraft(draft), draft);
});

test('ordinary roles accept optional literal arrays with independent cloned values', () => {
  for (const id of roleIds.filter(id => !['claude', 'antigravity'].includes(id))) {
    const draft = initialDraft();
    draft.roles[id].skills = ['*', '!lark-*', '*', ' literal ', '', 'x'.repeat(2048)];
    draft.roles[id].mcps = [];
    const before = structuredClone(draft), validated = validateDraft(draft);
    assert.deepEqual(validated, before);
    assert.equal(Object.hasOwn(validated.roles[id], 'mcps'), true);
    validated.roles[id].skills.push('new');
    validated.roles[id].mcps.push('server');
    assert.deepEqual(draft, before);
  }
});

test('invalid arrays, sparse arrays and unsafe or oversized strings are rejected', () => {
  for (const key of ['skills', 'mcps']) for (const value of [undefined, null, false, 'token', {},
    [1], [null], [undefined], Array(1), ['ok', false], ['x'.repeat(2049)], ['bad\n'], ['bad\u007f']]) {
    const draft = initialDraft();
    draft.roles.fixer[key] = value;
    rejects(() => validateDraft(draft));
  }
});

test('ACP role allowlists continue rejecting both grant fields, including empty arrays', () => {
  for (const id of ['claude', 'antigravity']) for (const key of ['skills', 'mcps']) {
    const draft = initialDraft();
    draft.roles[id][key] = [];
    rejects(() => validateDraft(draft));
  }
});

test('existing total draft byte cap still applies to individually valid grant strings', () => {
  const draft = initialDraft();
  draft.roles.fixer.skills = Array(30).fill('x'.repeat(2048));
  rejects(() => validateDraft(draft), 'TOO_LARGE');
});

test('legacy version-one states reopen without rewriting bytes or metadata', () => {
  for (const metadata of [false, true]) {
    const dir = directory(), store = new WorkbenchState(dir);
    const state = structuredClone(store.state);
    state.draft = legacyDraft();
    if (metadata) {
      state.revision = 1;
      state.mutations = [{ id: 'mutation_old', hash: 'b'.repeat(64), revision: 1 }];
      state.published = receipt(legacyDraft());
      state.writeConsent = { targetId: 'c'.repeat(64), fileIdentity: 'd'.repeat(64) };
    } else delete state.recommendationBase;
    const bytes = JSON.stringify(state, null, 2) + '\n';
    fs.writeFileSync(store.file, bytes);
    const reopened = new WorkbenchState(dir);
    assert.deepEqual(reopened.state, state);
    for (const role of Object.values(reopened.snapshot().draft.roles)) absent(role);
    assert.equal(fs.readFileSync(store.file, 'utf8'), bytes);
    assert.equal(reopened.state.version, 1);
  }
});

test('save, reopen and receipt replay preserve arrays and other-role absence', () => {
  const dir = directory(), store = new WorkbenchState(dir), draft = legacyDraft();
  draft.roles.fixer.skills = ['*', '!pattern', '*', ' literal '];
  draft.roles.fixer.mcps = [];
  draft.roles.councillor.mcps = ['one', 'one'];
  const request = { expectedRevision: 0, mutationId: 'mutation_grants', draft };
  assert.equal(store.save(request).revision, 1);
  const reopened = new WorkbenchState(dir);
  assert.deepEqual(reopened.snapshot().draft, draft);
  const bytes = fs.readFileSync(store.file, 'utf8');
  assert.deepEqual(reopened.save(request), { ok: true, revision: 1, replayed: true });
  assert.equal(fs.readFileSync(store.file, 'utf8'), bytes);
  absent(reopened.snapshot().draft.roles.oracle);
  assert.equal(Object.hasOwn(reopened.snapshot().draft.roles.councillor, 'skills'), false);
});

test('model selection save retains grants and recommendationBase stays models-only', () => {
  const store = new WorkbenchState(directory()), draft = initialDraft();
  draft.roles.fixer.skills = ['*', '!pattern'];
  draft.roles.fixer.mcps = [];
  store.save({ expectedRevision: 0, mutationId: 'mutation_first', draft });
  const next = store.snapshot().draft;
  next.roles.fixer.model = 'provider/selected';
  next.roles.fixer.variant = 'high';
  store.save({ expectedRevision: 1, mutationId: 'mutation_models', draft: next });
  const reopened = new WorkbenchState(store.directory).snapshot();
  assert.deepEqual(reopened.draft.roles.fixer.skills, draft.roles.fixer.skills);
  assert.deepEqual(reopened.draft.roles.fixer.mcps, []);
  assert.equal(reopened.draft.roles.fixer.model, 'provider/selected');
  assert.deepEqual(reopened.recommendationBase, recommendations);
  for (const role of Object.values(reopened.recommendationBase.roles)) absent(role);
});

test('published appliedDraft accepts optional grants and legacy absence; base rejects grants', () => {
  const store = new WorkbenchState(directory());
  for (const grants of [false, true]) {
    const state = structuredClone(store.state), applied = legacyDraft();
    if (grants) { applied.roles.fixer.skills = []; applied.roles.fixer.mcps = ['server']; }
    state.published = receipt(applied);
    assert.equal(validateState(state), state);
    store.persist(state);
    assert.deepEqual(new WorkbenchState(store.directory).snapshot().published.appliedDraft, applied);
  }
  const invalid = structuredClone(store.state);
  invalid.recommendationBase.roles.fixer.skills = [];
  rejects(() => validateState(invalid), 'RECOVERY_REQUIRED');
});
