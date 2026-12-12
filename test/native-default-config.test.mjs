import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const base = fileURLToPath(new URL('../openchamber/native-config/', import.meta.url));
const file = path.join(base, 'defaults/oh-my-opencode-slim.json');
const read = name => JSON.parse(fs.readFileSync(path.join(base, name), 'utf8'));
const config = read('defaults/oh-my-opencode-slim.json');
const env = { ANTHROPIC_MODEL: 'claude-opus-5-5', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1',
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '0', CLAUDE_CODE_EFFORT_LEVEL: 'xhigh' };
const council = { default_preset: 'default', presets: { default: {
  astra: { model: 'magpie/auto/gpt-6.3-astra', variant: 'xhigh' },
  opus: { model: 'claude-agent/opus', variant: 'xhigh' }
} } };

test('native default has complete ordinary roles and approved critical invariants', () => {
  assert.deepEqual(Object.keys(config.agents).sort(), ['orchestrator', 'explorer', 'oracle', 'designer', 'fixer',
    'observer', 'council', 'document-writer', 'lark-operator'].sort());
  for (const agent of Object.values(config.agents)) {
    assert.equal(typeof agent.model, 'string');
    assert.equal(typeof agent.variant, 'string');
    for (const key of ['skills', 'mcps']) if (Object.hasOwn(agent, key)) {
      assert.ok(Array.isArray(agent[key])); assert.ok(agent[key].every(v => typeof v === 'string'));
    }
  }
  assert.deepEqual(config.disabled_agents, ['claude', 'antigravity']);
  assert.deepEqual(config.council, council);
  assert.equal(config.agents.oracle.model, 'magpie/auto/gpt-6.3-astra');
  assert.equal(config.agents.oracle.variant, 'xhigh');
  assert.equal(config.agents['document-writer'].model, 'antigravity/gemini-4-hydrogen');
  assert.equal(config.agents['document-writer'].variant, 'high');
  assert.equal(Object.hasOwn(config.agents, 'councillor'), false);
});

test('ACP defaults contain only portable native connection, bounded env and exact managed prompts', () => {
  assert.deepEqual(Object.keys(config.acpAgents), ['claude', 'antigravity']);
  for (const [id, command, args] of [['claude', 'env', ['-u', 'BILLION_CONTEXT_PROXY', '-u', 'BILI_PROVIDER_REWRITES', 'claude-agent-acp']], ['antigravity', 'agy', ['acp']]]) {
    const expected = { command, args, wrapperModel: 'magpie/auto/gpt-6.1-terra',
      permissionMode: 'ask', timeoutMs: 3600000, ...(id === 'claude' ? { env } : {}) };
    for (const key of ['prompt', 'description', 'orchestratorPrompt']) {
      assert.equal(typeof config.acpAgents[id][key], 'string');
      assert.ok(config.acpAgents[id][key].length > 0);
      expected[key] = config.acpAgents[id][key];
    }
    assert.deepEqual(config.acpAgents[id], expected);
  }
});

test('Claude policy preserves task transport, explicit cwd metadata and usage boundaries', () => {
  const { prompt, description, orchestratorPrompt } = config.acpAgents.claude;
  assert.match(description, /focused implementation; delegates bulk execution to conserve usage/);
  for (const text of [prompt, orchestratorPrompt]) {
    assert.match(text, /<claude_task>/);
    assert.match(text, /<claude_cwd>/);
    assert.match(text, /524288/);
    assert.match(text, /ASCII English/);
    assert.match(text, /complete prompt for ASCII/);
    assert.doesNotMatch(text, /800 words|Principal advisor|only for architecture|exactly those two arguments/);
  }
  for (const phrase of ['copy it unchanged', 'preserving the complete instructions and their order',
    'never into the task prompt', 'omit cwd to inherit the session directory', 'exactly once',
    'missing, repeated, empty or malformed', 'Agent Progress', "Return Claude's response unchanged"]) {
    assert.ok(prompt.includes(phrase), phrase);
  }
  for (const phrase of ['architecture, debugging, code changes and verification', 'bulk mechanical edits',
    'repetitive searches', 'large test runs', 'routine migrations', 'when suitable tools are available',
    'otherwise leave bulk execution to the caller', 'Small necessary reads/edits/focused checks remain allowed',
    'Do not assume subagent tools exist', 'permissionMode remains ask', 'explicitly authorized']) {
    assert.ok(orchestratorPrompt.includes(phrase), phrase);
  }
  // Static policy invariants only: this does not simulate an LLM parsing envelopes.
  assert.ok(orchestratorPrompt.includes('REQUIRED: Include this execution preference inside every <claude_task> payload: Focus on decisions, targeted investigation and critical changes; avoid bulk low-level mechanical work; delegate bounded execution if suitable tools are available, otherwise leave bulk execution to the caller; necessary small reads, edits and focused checks are allowed.'));
  assert.ok(orchestratorPrompt.includes('The caller must include this preference when constructing the task; the wrapper must not append to or rewrite the payload.'));
  for (const text of [prompt, orchestratorPrompt]) {
    assert.match(text, /Do not prescribe Claude's response language, format, length or content/);
    assert.doesNotMatch(text, /requested output|cite files used|disclose missing evidence|including changed files|return concrete (?:execution )?steps/);
  }
  assert.ok(prompt.includes('Use English for all messages you send to Claude.'));
  assert.ok(prompt.includes('This requirement applies to you, the wrapperModel, not to Claude or its responses.'));
  assert.ok(prompt.includes('without translating, summarizing, reformatting or adding content'));
});

test('Claude ACP launch removes inherited bili routing while preserving its configured env', () => {
  const fixtureBase = path.join(base, '../../.opencode/work/acp-env-isolation');
  fs.mkdirSync(fixtureBase, { recursive: true });
  const root = fs.mkdtempSync(path.join(fixtureBase, 'launch-'));
  try {
    fs.writeFileSync(path.join(root, 'claude-agent-acp'), `#!${process.execPath}
console.log(JSON.stringify({
  proxyPresent: Object.hasOwn(process.env, 'BILLION_CONTEXT_PROXY'),
  rewritesPresent: Object.hasOwn(process.env, 'BILI_PROVIDER_REWRITES'),
  env: Object.fromEntries(${JSON.stringify(Object.keys(env))}.map(key => [key, process.env[key]])),
  args: process.argv.slice(2)
}));
`, { mode: 0o700 });
    const claude = config.acpAgents.claude;
    // OMO merges its live process.env with the configured env before spawning ACP.
    const inherited = { ...process.env, PATH: root + path.delimiter + process.env.PATH,
      BILLION_CONTEXT_PROXY: 'http://127.0.0.1:18788', BILI_PROVIDER_REWRITES: '' };
    const result = spawnSync(claude.command, claude.args, {
      env: { ...inherited, ...claude.env }, encoding: 'utf8', timeout: 10000
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { proxyPresent: false, rewritesPresent: false, env, args: [] });
    assert.equal(inherited.BILLION_CONTEXT_PROXY, 'http://127.0.0.1:18788');
    assert.equal(inherited.BILI_PROVIDER_REWRITES, '');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('default is plain native input without private metadata, host paths or embedded resource payloads', () => {
  assert.deepEqual(Object.keys(config), ['agents', 'disabled_agents', 'acpAgents', 'council']);
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(text, JSON.stringify(config, null, 2) + '\n');
  const forbidden = /^(?:requestedVariant|requestVariant|models|meta|settings|guard|extensions|hooks|\$schema|liveConfigRefresh|presetRouting|sidebar)$|secret|token|password|credential|api[_-]?key/i;
  function inspect(value) {
    if (typeof value === 'string') assert.ok(!/^(?:\/|[A-Za-z]:\\|~\/)|\/home\/|\/Users\//.test(value), value);
    else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) {
      assert.ok(!forbidden.test(key), key); inspect(child);
    }
  }
  inspect(config);
  const manifest = read('manifest.json');
  assert.equal(manifest.prompts.length, 7);
  for (const prompt of manifest.prompts) {
    const bytes = fs.readFileSync(path.resolve(base, prompt.source));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), prompt.sha256, prompt.source);
    assert.ok(!text.includes(bytes.toString('utf8')), prompt.source);
  }
});

test('explicit installed OMO 3.0.8 loader accepts native default and preserves fields after council transform', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT;
  if (!installed) return t.skip('OMO_SLIM_PACKAGE_ROOT not supplied; installed loader parity unavailable');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, '3.0.8');
  const fixtureBase = fileURLToPath(new URL('../.opencode/work/native-json-defaults/fixtures/', import.meta.url));
  fs.mkdirSync(fixtureBase, { recursive: true });
  const root = fs.mkdtempSync(path.join(fixtureBase, 'loader-'));
  const target = path.join(root, 'oh-my-opencode-slim.json');
  fs.copyFileSync(file, target);
  const script = `import assert from 'node:assert/strict';
    import fs from 'node:fs'; import {pathToFileURL} from 'node:url';
    const native=await import(pathToFileURL(${JSON.stringify(path.join(installed, 'dist/chunks/plugin-3x21gfn2.js'))}));
    const source=JSON.parse(fs.readFileSync(${JSON.stringify(target)},'utf8'));
    const loaded=native.loadPluginConfigFromPath(${JSON.stringify(target)});
    assert.deepEqual(loaded.agents,source.agents);
    assert.deepEqual(loaded.disabled_agents,['claude','antigravity']);
    assert.deepEqual(loaded.acpAgents,source.acpAgents);
    assert.equal(loaded.council.default_preset,'default');
    assert.deepEqual(Object.keys(loaded.council.presets.default),Object.keys(source.council.presets.default));
    for(const [id,seat] of Object.entries(source.council.presets.default)) {
      assert.deepEqual(loaded.council.presets.default[id],{...seat,prompt:undefined,models:[{id:seat.model,variant:seat.variant}]});
    }`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, TMP: root, TEMP: root,
      XDG_CACHE_HOME: root, XDG_CONFIG_HOME: root, XDG_DATA_HOME: root, XDG_STATE_HOME: root,
      OPENCODE_CONFIG_DIR: root, OMO_DISABLE_POSTHOG: '1' }, encoding: 'utf8', timeout: 10000
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
