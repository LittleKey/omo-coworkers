import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateNativeText } from '../openchamber/native-config/native-input-validation.mjs';
import { NativeError, parse } from '../openchamber/native-config/native-primitives.mjs';

const defaults = fs.readFileSync(new URL('../openchamber/native-config/defaults/oh-my-opencode-slim.json', import.meta.url), 'utf8');
const valid = [JSON.parse(defaults), {}, { futureRoot: { opaque: ['preserve', 7] } },
  { council: { presets: { custom: { seat: { model: ['magpie/auto/model', { id: 'other/a/b', variant: 'high', ignored: true }], prompt: '', unknown: 7 } } }, unknown: true } },
  { agents: { fixer: { model: 'unqualified', inheritModelFrom: 'session', skills: ['*', '*', '!x'], skills_add: ['a'], skills_remove: ['b'], skills_include_local: true,
    options: { arbitrary: { token: 'local-private-value' } }, permission: { bash: { '*': 'ask' }, question: 'deny' } } } },
  { presets: { p: { agents: { fixer: { inheritModelFrom: 'orchestrator', model: [{ id: '', variant: 'x' }] } } } },
    acpAgents: { local: { command: '/local/agent', env: { SECRET: 'local-private-value' } } } }
];
const invalid = [[], null, 1, { agents: [] }, { agents: { fixer: { unknown: true } } },
  { agents: { fixer: { temperature: 3 } } }, { agents: { fixer: { skills: [1] } } },
  { agents: { fixer: { permission: { question: { '*': 'allow' } } } } },
  { agents: { orchestrator: { orchestratorPrompt: 'x' } } },
  { acpAgents: { x: { command: 'x', requestedVariant: 'high' } } },
  { acpAgents: { x: { command: 'x', env: { KEY: 1 } } } },
  { acpAgents: { x: { command: 'x', wrapperModel: 'bare' } } },
  { acpAgents: { x: { command: 'x', timeoutMs: 2147483648 } } },
  { council: {} }, { council: { presets: { p: { master: { model: 'p/m' } } } } },
  ...[{}, { model: [] }, { model: ['bare'] }, { model: [{ id: 'bare' }] }, { model: 'p/m', prompt: 1 }]
    .map(member => ({ council: { presets: { p: { seat: member } } } })),
  { questionTimeoutMs: 59999 }, { disabled_agents: [false] }
];

test('valid native input remains untransformed, including unknown ignored fields and local env', () => {
  for (const input of valid) {
    const text = JSON.stringify(input), before = structuredClone(input);
    assert.deepEqual(validateNativeText(text), parse(text));
    assert.deepEqual(input, before);
    assert.equal(JSON.stringify(input), text);
  }
  assert.deepEqual(validateNativeText('// comment\n{"council":{"presets":{}},}'), parse('{"council":{"presets":{}}}'));
  assert.deepEqual(validateNativeText('{"acpAgents":{"x":{"command":"x"}}}'), parse('{"acpAgents":{"x":{"command":"x"}}}'));
});

test('rejects native type and council semantic violations without input or parser error disclosure', () => {
  for (const input of invalid) assert.throws(() => validateNativeText(JSON.stringify(input)), NativeError);
  for (const text of ['{"secret":"sensitive-sentinel",', '{"x":1,"x":2}', '{"x":{"__proto__":{}}}', '{"constructor":1}']) {
    assert.throws(() => validateNativeText(text), error => error instanceof NativeError &&
      error.message === error.code && !error.message.includes('sensitive-sentinel'));
  }
  assert.throws(() => validateNativeText(7), { code: 'INVALID_NATIVE_CONFIG' });
  assert.doesNotThrow(() => validateNativeText('{}' + ' '.repeat(49998)));
  assert.throws(() => validateNativeText('{}' + ' '.repeat(49999)), { code: 'NATIVE_TEXT_TOO_LARGE' });
  assert.throws(() => validateNativeText(JSON.stringify({ x: '界'.repeat(17000) })), { code: 'NATIVE_TEXT_TOO_LARGE' });
});

test('representative acceptance/rejection agrees with explicitly selected installed OMO 3.0.8 loader', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT;
  if (!installed) return t.skip('OMO_SLIM_PACKAGE_ROOT not supplied');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, '3.0.8');
  const base = fileURLToPath(new URL('../.opencode/work/native-json-validation/fixtures/', import.meta.url));
  fs.mkdirSync(base, { recursive: true });
  const root = fs.mkdtempSync(path.join(base, 'loader-'));
  // Loader migration removes the legacy master key before validating. The editor
  // rejects that removed schema key instead of silently deleting user input.
  fs.writeFileSync(path.join(root, 'cases.json'), JSON.stringify({ valid, invalid: invalid.filter((_, i) => i !== 14) }));
  const script = `import fs from 'node:fs';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
    const native=await import(pathToFileURL(${JSON.stringify(path.join(installed, 'dist/chunks/plugin-3x21gfn2.js'))}));
    const cases=JSON.parse(fs.readFileSync('cases.json','utf8'));
    for(const [kind,values] of Object.entries(cases)) for(const [index,input] of values.entries()) {
      fs.writeFileSync('config.json',JSON.stringify(input));
      const loaded=native.loadPluginConfigFromPath('config.json',{silent:true});
      assert.equal(loaded!==null,kind==='valid',kind+' case '+index);
    }`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, TMP: root, TEMP: root,
      XDG_CACHE_HOME: root, XDG_CONFIG_HOME: root, XDG_STATE_HOME: root, XDG_DATA_HOME: root,
      OPENCODE_CONFIG_DIR: root, OMO_DISABLE_POSTHOG: '1' }, encoding: 'utf8', timeout: 10000
  });
  assert.equal(result.error, undefined);
  // Child assertions identify only case indices; never expose private fixture values.
  assert.equal(result.status, 0, result.stderr);
});
