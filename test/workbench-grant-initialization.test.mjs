import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WorkbenchState, initialDraft, validateRoleGrantDefaults, roleIds } from '../openchamber/native-config/workbench-state.mjs';
import { Workbench } from '../openchamber/native-config/workbench.mjs';
import { importNativeDraft, projectDraft } from '../openchamber/native-config/workbench-projection.mjs';
import { hash } from '../openchamber/native-config/generator.mjs';

const base = path.resolve('.opencode/work/role-grant-initialization/fixtures');
fs.mkdirSync(base, { recursive: true });
const directory = () => fs.mkdtempSync(path.join(base, 'init-'));
const defaults = JSON.parse(fs.readFileSync(new URL('../openchamber/native-config/recommended-role-grants.json', import.meta.url)));
const legacy = () => initialDraft({ grantDefaults: false });
const grants = draft => Object.fromEntries(roleIds.map(id => [id, Object.fromEntries(
  ['skills', 'mcps'].filter(key => Object.hasOwn(draft.roles[id], key)).map(key => [key, draft.roles[id][key]]))]));
const expected = { ...defaults.roles, claude: {}, antigravity: {} };
const fixture = (native = '{}') => {
  const root = directory(), data = directory(), file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, native, { mode: 0o600 });
  return { root, data, file, wb: new Workbench({ root, directory: data }) };
};

test('new draft defaults are exact and independent; custom initializer gets missing defaults only', () => {
  const first = initialDraft(), second = initialDraft();
  assert.deepEqual(grants(first), expected);
  first.roles.fixer.skills.push('private');
  assert.deepEqual(grants(second), expected);
  const custom = legacy(); custom.roles.fixer.skills = [];
  const store = new WorkbenchState(directory(), () => custom);
  assert.deepEqual(store.snapshot().draft.roles.fixer.skills, []);
  assert.deepEqual(store.snapshot().draft.roles.oracle.skills, defaults.roles.oracle.skills);
  assert.deepEqual(custom, { ...legacy(), roles: { ...legacy().roles, fixer: { ...legacy().roles.fixer, skills: [] } } });
});

test('first Workbench boot uses packaged grants even with different native grants', () => {
  for (const native of ['{}', '{"agents":{"fixer":{"model":"custom/model","skills":["external"],"mcps":["external"]}}}']) {
    const { wb, file } = fixture(native);
    assert.deepEqual(grants(wb.snapshot().draft), expected);
    if (native !== '{}') assert.equal(wb.snapshot().draft.roles.fixer.model, 'custom/model');
    assert.equal(hash(fs.readFileSync(file, 'utf8')), hash(native));
    assert.equal(Object.hasOwn(importNativeDraft(native).roles.fixer, 'skills'), false);
  }
  const root = directory(), wb = new Workbench({ root, directory: directory() });
  assert.deepEqual(grants(wb.snapshot().draft), expected);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('old partial states stay byte-identical until explicit normal draft save adopts missing fields', () => {
  const { wb, root, data, file } = fixture();
  const state = structuredClone(wb.private.state);
  state.draft = legacy(); state.draft.roles.fixer.skills = [];
  state.draft.roles.oracle.mcps = ['private', 'private'];
  state.revision = 1;
  state.mutations = [{ id: 'mutation_prior', hash: 'a'.repeat(64), revision: 1 }];
  state.published = { revision: 1, operationId: 'operation_prior', appliedDraft: legacy(), nativeHash: hash('{}'), createdAt: 1 };
  state.writeConsent = { targetId: 'b'.repeat(64), fileIdentity: 'c'.repeat(64) };
  wb.private.persist(state);
  const bytes = fs.readFileSync(wb.private.file, 'utf8'), nativeHash = hash(fs.readFileSync(file, 'utf8'));
  const reopened = new Workbench({ root, directory: data });
  const snapshot = reopened.snapshot();
  assert.deepEqual(snapshot.roleGrantDefaults, defaults);
  snapshot.roleGrantDefaults.roles.fixer.skills.push('mutate');
  assert.deepEqual(reopened.snapshot().roleGrantDefaults, defaults);
  assert.deepEqual(reopened.snapshot().draft, state.draft);
  assert.equal(fs.readFileSync(wb.private.file, 'utf8'), bytes);
  const adopted = reopened.snapshot().draft;
  const beforeProjection = projectDraft('{}', adopted);
  for (const [id, fields] of Object.entries(defaults.roles)) for (const [key, value] of Object.entries(fields))
    if (!Object.hasOwn(adopted.roles[id], key)) adopted.roles[id][key] = structuredClone(value);
  reopened.save({ expectedRevision: 1, mutationId: 'mutation_adopt', draft: adopted });
  assert.deepEqual(reopened.snapshot().draft.roles.fixer.skills, []);
  assert.deepEqual(reopened.snapshot().draft.roles.oracle.mcps, ['private', 'private']);
  assert.deepEqual(reopened.snapshot().draft.roles.explorer.skills, []);
  const afterProjection = projectDraft('{}', adopted);
  assert.ok(afterProjection.entries.some(cell => ['skills', 'mcps'].includes(cell.keys.at(-1))));
  assert.deepEqual(afterProjection.changes.filter(change => !/\.(skills|mcps)$/.test(change.field)),
    beforeProjection.changes.filter(change => !/\.(skills|mcps)$/.test(change.field)));
  assert.deepEqual(reopened.private.state.published, state.published);
  assert.deepEqual(reopened.private.state.writeConsent, state.writeConsent);
  assert.equal(hash(fs.readFileSync(file, 'utf8')), nativeHash);
  for (const role of Object.values(reopened.snapshot().recommendationBase.roles)) {
    assert.equal(Object.hasOwn(role, 'skills'), false); assert.equal(Object.hasOwn(role, 'mcps'), false);
  }
});

test('explicit native import preserves private arrays and absence without adopting defaults', () => {
  const native = '{"agents":{"fixer":{"skills":["external"],"mcps":["external"],"model":"native/model"}}}';
  const { wb, file } = fixture(native);
  const draft = legacy(); draft.roles.fixer.skills = []; draft.roles.oracle.mcps = ['private'];
  wb.save({ expectedRevision: 0, mutationId: 'mutation_legacy', draft });
  const before = grants(draft);
  wb.importNative({ expectedRevision: 1, mutationId: 'mutation_import', confirm: true });
  assert.deepEqual(grants(wb.snapshot().draft), before);
  assert.equal(wb.snapshot().draft.roles.fixer.model, 'native/model');
  assert.equal(fs.readFileSync(file, 'utf8'), native);
});

test('packaged defaults validation rejects malformed format, roles, fields and tokens', () => {
  const invalid = [null, {}, { ...defaults, format: 2 }, { ...defaults, extra: true },
    { ...defaults, roles: { ...defaults.roles, claude: {} } }];
  for (const change of [role => { delete role.fixer; }, role => { role.fixer = { model: 'x' }; },
    role => { role.fixer.skills = undefined; }, role => { role.fixer.skills = Array(1); },
    role => { role.fixer.skills = [1]; }, role => { role.fixer.skills = ['bad\n']; },
    role => { role.fixer.skills = ['x'.repeat(2049)]; }]) {
    const value = structuredClone(defaults); change(value.roles); invalid.push(value);
  }
  for (const value of invalid) assert.throws(() => validateRoleGrantDefaults(value), error => error.code === 'INVALID_VALUE');
  const clone = validateRoleGrantDefaults(defaults); clone.roles.fixer.skills.push('new');
  assert.deepEqual(validateRoleGrantDefaults(defaults), defaults);
});
