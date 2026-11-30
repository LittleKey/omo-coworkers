import test from 'node:test';
import assert from 'node:assert/strict';
import { grantSource } from '../openchamber/native-config/workbench-grant-sources.mjs';
import { modelSource } from '../openchamber/native-config/workbench-sources.mjs';
import { NativeError } from '../openchamber/native-config/generator.mjs';

const source = (config, key = 'skills', id = 'fixer') => grantSource(config, id, key);
const rejects = (config, key = 'skills', id = 'fixer', code = 'COMPLEX_GRANT_SOURCE') =>
  assert.throws(() => source(config, key, id), error =>
    error instanceof NativeError && error.code === code && error.message === code);

test('direct arrays preserve literal tokens, order, duplicates and whitespace', () => {
  const value = ['*', '!lark-*', 'use-modern-go', '*', '  literal  ', ''];
  const result = source({ agents: { fixer: { skills: value } } });
  assert.deepEqual(result, { keys: ['agents', 'fixer', 'skills'], value, exists: true,
    direct: ['agents', 'fixer', 'skills'], inheritedPath: undefined });
  assert.notEqual(result.value, value);
});

for (const nested of [false, true]) test(`${nested ? 'nested' : 'flat'} selected preset and dotted name`, () => {
  const role = { fixer: { skills: ['preset'], mcps: ['server'] } };
  const config = { preset: 'a.b', presets: { 'a.b': nested ? { agents: role } : role } };
  const path = ['presets', 'a.b', ...(nested ? ['agents'] : []), 'fixer', 'skills'];
  assert.deepEqual(source(config).keys, path);
  assert.deepEqual(source(config).inheritedPath, path);
  assert.deepEqual(source(config).value, ['preset']);
  config.agents = { fixer: { skills: [] } };
  assert.deepEqual(source(config).value, []);
  assert.deepEqual(source(config).keys, ['agents', 'fixer', 'skills']);
  assert.deepEqual(source(config, 'mcps').value, ['server']);
  config.agents.fixer.skills = ['direct'];
  assert.deepEqual(source(config).value, ['direct']);
});

test('absence stays absent, including councillor; creation path is direct', () => {
  for (const config of [{}, { agents: { councillor: {} } },
    { preset: 'p', presets: { p: { agents: { councillor: {} } } } }]) {
    for (const key of ['skills', 'mcps']) {
      const result = source(config, key, 'councillor');
      assert.equal(result.exists, false);
      assert.equal(result.value, undefined);
      assert.deepEqual(result.keys, ['agents', 'councillor', key]);
    }
  }
});

test('only the ten ordinary role IDs and two grant fields are accepted', () => {
  for (const id of ['orchestrator', 'explorer', 'oracle', 'designer', 'fixer', 'observer',
    'council', 'councillor', 'document-writer', 'lark-operator']) assert.equal(source({}, 'mcps', id).exists, false);
  for (const id of ['claude', 'antigravity', 'councillor-seat', '__proto__', '', null])
    rejects({}, 'skills', id, 'INVALID_GRANT_REQUEST');
  for (const key of ['model', 'skills_add', '__proto__', null])
    rejects({}, key, 'fixer', 'INVALID_GRANT_REQUEST');
});

test('malformed native containers, selection and role entries fail closed', () => {
  for (const config of [null, [], 'private-value', { agents: [] }, { agents: null },
    { agents: { fixer: false } }, { presets: [] }, { preset: null }, { preset: 'unknown', presets: {} },
    { preset: 'p', presets: { p: null } }, { preset: 'p', presets: { p: { agents: [] } } },
    { preset: 'p', presets: { p: { fixer: [] } } },
    { preset: 'p', presets: { p: { agents: { fixer: false } } } }]) rejects(config);
});

test('invalid grant values and invalid shadowed values are rejected', () => {
  for (const key of ['skills', 'mcps']) for (const value of [null, undefined, false, 'token', {}, [1], ['ok', null], Array(1)]) {
    rejects({ agents: { fixer: { [key]: value } } }, key);
    rejects({ agents: { fixer: { [key]: [] } }, preset: 'p',
      presets: { p: { fixer: { [key]: value } } } }, key);
    rejects({ agents: { fixer: { [key]: value } }, preset: 'p',
      presets: { p: { agents: { fixer: { [key]: [] } } } } }, key);
  }
});

test('all present modifiers block either field in direct and selected sources', () => {
  for (const modifier of ['skills_add', 'skills_remove', 'skills_include_local', 'inheritModelFrom'])
    for (const value of [[], false, null, undefined, 'other']) for (const key of ['skills', 'mcps']) {
      const role = { skills: [], mcps: [], [modifier]: value };
      rejects({ agents: { fixer: role } }, key);
      rejects({ agents: { fixer: { skills: [], mcps: [] } }, preset: 'p', presets: { p: { fixer: role } } }, key);
      rejects({ preset: 'p', presets: { p: { agents: { fixer: role } } } }, key);
    }
});

test('selected extends and ambiguous flat/nested sources fail despite direct winner', () => {
  for (const selected of [{ extends: null }, { extends: [] }, { extends: undefined },
    { fixer: {}, agents: { fixer: {} } }]) {
    rejects({ agents: { fixer: { skills: [] } }, preset: 'p', presets: { p: selected } });
  }
});

test('unselected presets, other roles and council seats are opaque', () => {
  const opaque = new Proxy({}, { get() { throw new Error('opaque read'); } });
  const config = { preset: 'p', presets: { p: { fixer: { skills: ['ok'] }, oracle: opaque }, other: opaque },
    council: opaque, agents: { 'councillor-seat': opaque } };
  assert.deepEqual(source(config).value, ['ok']);
  assert.equal(source(config, 'mcps', 'councillor').exists, false);
});

test('input stays unchanged and returned arrays cannot mutate it', () => {
  const config = { agents: { fixer: { skills: Object.freeze(['direct']) } }, preset: 'p',
    presets: { p: { fixer: { skills: Object.freeze(['inherited']), mcps: Object.freeze(['mcp']) } } } };
  const before = structuredClone(config);
  source(config).value.push('new');
  source(config, 'mcps').value.push('new');
  source(config).keys.push('new');
  assert.deepEqual(config, before);
});

test('grant complexity leaves existing modelSource behavior unchanged', () => {
  const config = { agents: { fixer: { model: 'provider/direct', skills_add: [] } }, preset: 'p',
    presets: { p: { fixer: { model: 'provider/preset', skills_include_local: false } } } };
  const before = modelSource(config, 'fixer', 'model');
  rejects(config);
  assert.deepEqual(modelSource(config, 'fixer', 'model'), before);
  assert.equal(before.value, 'provider/direct');
});
