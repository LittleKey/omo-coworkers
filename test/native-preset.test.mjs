import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { compilePreset, importNativeSource, mergeNativeAgents, validateSourceText } from '../openchamber/native-config/native-preset.mjs';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { hash, parse } from '../openchamber/native-config/native-primitives.mjs';
import { createService } from '../openchamber/service/main.mjs';
const jsonc = createRequire(import.meta.url)('../openchamber/native-config/vendor/jsonc-parser/main.js');
const base = path.join(process.env.HOME, '.cache/omo-coworkers-tests/preset-native/backend');
fs.mkdirSync(path.join(base, 'fixtures'), { recursive: true, mode: 0o700 });
const dir = () => fs.mkdtempSync(path.join(base, 'fixtures/preset-'));
const plain = value => JSON.parse(JSON.stringify(value));
const defaults = fs.readFileSync(new URL('../openchamber/native-config/defaults/oh-my-opencode-slim.json', import.meta.url), 'utf8');
const minimal = '{"agents":{"oracle":{"model":"fixture/model"}}}';
const settings = { allowGlobalWrites: true, claudeGuardEnabled: false };
const rejects = (fn, code) => assert.throws(fn, error => error.code === code && error.message === code);
function fixture(text = '{}', source = minimal, { saveSource = true } = {}) {
  const root = dir(), directory = dir(), file = path.join(root, 'oh-my-opencode-slim.jsonc');
  fs.writeFileSync(file, text, { mode: 0o600 });
  const wb = new NativeWorkbench({ root, directory });
  if (saveSource) wb.save({ expectedRevision: 0, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_fixture', text: source, settings });
  const preview = () => {
    const p = wb.preview({ revision: wb.snapshot().revision, mode: 'publish' });
    return { p, request: { operationId: `operation_${crypto.randomUUID()}`, previewId: p.previewId,
      revision: p.revision, diffDigest: p.diffDigest, targetId: p.writeTarget.targetId, confirmations: p.requiredConfirmations } };
  };
  return { root, directory, file, wb, preview };
}
const span = (text, keys) => {
  const node = jsonc.findNodeAtLocation(jsonc.parseTree(text), keys);
  return node && text.slice(node.offset, node.offset + node.length);
};

test('default stays flat and carries exact Oracle, Council and five portable Claude env choices', () => {
  const source = validateSourceText(defaults);
  assert.equal(source.agents.oracle.model, 'magpie/auto/gpt-6.3-astra');
  assert.equal(source.agents.oracle.variant, 'xhigh');
  assert.equal(Object.hasOwn(source, 'presets'), false);
  assert.deepEqual(Object.keys(source.council.presets.default), ['astra', 'opus']);
  assert.deepEqual(plain(source.council.presets.default.astra), { model: 'magpie/auto/gpt-6.3-astra', variant: 'xhigh' });
  assert.deepEqual(plain(source.council.presets.default.opus), { model: 'claude-agent/opus', variant: 'xhigh' });
  assert.equal(source.agents['document-writer'].model, 'antigravity/gemini-4-hydrogen');
  assert.equal(source.agents['document-writer'].variant, 'high');
  assert.deepEqual(plain(source.disabled_agents), ['claude', 'antigravity']);
  assert.deepEqual(plain(source.acpAgents.claude.env), { ANTHROPIC_MODEL: 'claude-opus-5-5', CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1', CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '0', CLAUDE_CODE_EFFORT_LEVEL: 'xhigh' });
});

test('JSONC overlay preserves untouched raw spans/comments/CRLF, replaces owned preset and named Council roster', () => {
  for (const compact of [false, true]) {
    let target = `{
  // credentials and root agents stay local
  "agents": { "oracle": { "model": "magpie/auto/gpt-6.3-astra", "options": { "local": true } } },
  "presets": { "other.literal": { "oracle": { "model": "provider/other" } }, "omo-coworkers": { "extends": "other.literal", "agents": { "retired": { "model": "p/retired" } } } },
  "preset": "other.literal",
  "acpAgents": { "claude": { "command": "local", "env": { "TOKEN": "fixture-only-token", "ANTHROPIC_MODEL": "old" }, "cwd": "/fixture/local" }, "other": { "command": "other" } },
  "council": { "presets": { "default": { "gpt-6.1-sol": { "model": "p/sol" } }, "private": { "local": { "model": "p/local" } } }, "local_unknown": 7 },
  "future": { "credential": "fixture-unrelated" },
}
`;
    target = compact ? JSON.stringify(parse(target)) : target.replaceAll('\n', '\r\n');
    const result = compilePreset(defaults, target), value = result.config;
    for (const keys of [['agents'], ['future'], ['presets', 'other.literal'], ['acpAgents', 'other'], ['council', 'presets', 'private']])
      assert.equal(span(result.text, keys), span(target, keys), keys.join('/'));
    if (!compact) { assert.ok(result.text.includes('// credentials and root agents stay local\r\n')); assert.ok(result.text.endsWith('\r\n')); }
    assert.equal(value.preset, 'omo-coworkers');
    assert.deepEqual(Object.keys(value.presets['omo-coworkers']), ['agents']);
    assert.equal(value.presets['omo-coworkers'].agents.retired, undefined);
    assert.equal(value.acpAgents.claude.env.TOKEN, 'fixture-only-token');
    assert.equal(value.acpAgents.claude.cwd, '/fixture/local');
    assert.equal(value.council.local_unknown, 7);
    assert.equal(value.council.presets.default['gpt-6.1-sol'], undefined);
    assert.equal(value.council.presets.default.opus.variant, 'xhigh');
  }
});

test('absent source fields remain untouched; objects overlay leaves while arrays/scalars replace literally', () => {
  const target = '{"acpAgents":{"private":{"command":"private"}},"disabled_agents":["oracle"],"future":{"keep":1,"items":["old"],"toggle":true}}';
  const source = '{"agents":{"oracle":{"model":"fixture/model"}},"future":{"items":["*","!x","*"],"toggle":false}}';
  const result = compilePreset(source, target);
  assert.equal(span(result.text, ['acpAgents']), span(target, ['acpAgents']));
  assert.equal(span(result.text, ['disabled_agents']), span(target, ['disabled_agents']));
  assert.deepEqual(plain(result.config.future), { keep: 1, items: ['*', '!x', '*'], toggle: false });
  assert.deepEqual(plain(result.config.presets['omo-coworkers']), { agents: { oracle: { model: 'fixture/model' } } });
});

test('root canonical/alias/model inheritance conflicts fail closed; equal and unrelated root fields pass', () => {
  const source = '{"agents":{"explorer":{"model":"p/desired","variant":"high"}}}';
  for (const agents of [{ explorer: { model: 'p/other' } }, { explore: { model: 'p/other' } },
    { librarian: { inheritModelFrom: 'session' } }, { explorer: { variant: 'low' } }])
    rejects(() => compilePreset(source, JSON.stringify({ agents })), 'ROOT_AGENT_OVERRIDES');
  for (const agents of [{ explorer: { model: 'p/desired', options: { local: true } } },
    { explore: { model: 'p/ignored' }, explorer: { model: 'p/desired' } }, { oracle: { model: 'p/local' } }])
    assert.ok(compilePreset(source, JSON.stringify({ agents })).text);
  const inherit = '{"agents":{"fixer":{"inheritModelFrom":"orchestrator"}}}';
  rejects(() => compilePreset(inherit, '{"agents":{"fixer":{"model":"p/root"}}}'), 'ROOT_AGENT_OVERRIDES');
  assert.ok(compilePreset(inherit, '{"agents":{"fixer":{"inheritModelFrom":"orchestrator"}}}').text);
});

test('source preset containers and malformed merged native state reject with finite errors', () => {
  for (const source of ['{"preset":"x"}', '{"presets":{}}']) rejects(() => compilePreset(source, '{}'), 'SOURCE_PRESET_UNSUPPORTED');
  rejects(() => compilePreset('{"agents":{"oracle":{"skills":[1]}}}', '{}'), 'INVALID_NATIVE_CONFIG');
  rejects(() => compilePreset(minimal, '{"presets":7}'), 'INVALID_NATIVE_TARGET');
  rejects(() => compilePreset(minimal, '{"agents":[]}'), 'INVALID_NATIVE_TARGET');
  rejects(() => compilePreset(minimal, '{"acpAgents":{"broken":{}}}'), 'INVALID_NATIVE_TARGET');
  rejects(() => compilePreset(minimal, '{"duplicate":1,"duplicate":2}'), 'AMBIGUOUS_KEYS');
});

test('R1 ordered permission wildcards, nested exceptions and aliases cannot override declared authority', () => {
  const cases = [
    ['oracle', { '*': 'deny' }, 'oracle', { bash: 'allow' }],
    ['oracle', { bash: { '*': 'deny' } }, 'oracle', { bash: { 'git *': 'allow' } }],
    ['oracle', { '*': 'deny', bash: 'allow' }, 'oracle', { bash: 'allow', '*': 'deny' }],
    ['oracle', { bash: { '*': 'deny', 'git *': 'allow' } }, 'oracle', { bash: { 'git *': 'allow', '*': 'deny' } }],
    ['explorer', { '*': 'deny' }, 'librarian', { bash: 'allow' }],
    ['explorer', { bash: { '*': 'deny' } }, 'explore', { bash: { 'git *': 'allow' } }],
    ['oracle', 'deny', 'oracle', { bash: 'allow' }],
  ];
  for (const [name, permission, rootName, rootPermission] of cases) {
    const source = JSON.stringify({ agents: { [name]: { permission } } });
    const target = JSON.stringify({ agents: { [rootName]: { permission: rootPermission } } });
    rejects(() => compilePreset(source, target), 'ROOT_AGENT_OVERRIDES');
  }
  const permission = { '*': 'deny', bash: { '*': 'ask', 'git *': 'deny' } };
  const source = JSON.stringify({ agents: { oracle: { permission } } });
  for (const agents of [{ oracle: { permission } }, { oracle: { options: { local: true } } }, { fixer: { permission: { '*': 'allow' } } }])
    assert.ok(compilePreset(source, JSON.stringify({ agents })).text);
  assert.ok(compilePreset('{"agents":{"oracle":{"permission":{"*":"allow","bash":"deny"}}}}',
    '{"agents":{"oracle":{"permission":{"*":"allow"}}}}'));
});

test('R2 skills compare native folding: removals/additions/local changes block, proven no-ops and unrelated roots pass', () => {
  const compile = (source, root, name = 'oracle', rootName = name) => compilePreset(
    JSON.stringify({ agents: { [name]: source } }), JSON.stringify({ agents: { [rootName]: root } }));
  const source = { skills: ['find-code-simplifications'] };
  for (const root of [{ skills_remove: ['find-code-simplifications'] }, { skills_add: ['other'] }, { skills_include_local: true }, { skills: [] }])
    rejects(() => compile(source, root), 'ROOT_AGENT_OVERRIDES');
  rejects(() => compile({ skills: ['*'] }, { skills_remove: ['other'] }), 'ROOT_AGENT_OVERRIDES');
  rejects(() => compile(source, { skills_remove: ['find-code-simplifications'] }, 'explorer', 'librarian'), 'ROOT_AGENT_OVERRIDES');
  for (const root of [{ skills_remove: ['missing'] }, { skills_remove: [] }, { skills_add: ['find-code-simplifications'] },
    { skills_include_local: false }, { skills: ['find-code-simplifications'] }, { options: { local: true } }]) assert.ok(compile(source, root));
  assert.ok(compile({ model: 'p/m' }, { skills: ['other'], skills_remove: ['x'], skills_include_local: true }));
  assert.ok(compile({ skills: ['a'], skills_add: ['b'] }, { skills: ['a', 'b'], skills_add: [] }));
  assert.ok(compile({ skills_add: ['a'] }, { skills_add: ['a', 'a'], skills_remove: [] }));
  rejects(() => compile({ skills_add: ['a'] }, { skills: ['a'] }), 'ROOT_AGENT_OVERRIDES');
  assert.ok(compile({ skills: ['a'], skills_include_local: true }, { skills_remove: [] }));
  rejects(() => compile({ skills: [], skills_include_local: true }, { skills_remove: ['possible-local'] }), 'ROOT_AGENT_OVERRIDES');
  // An identical prefix does not prove local equivalence if base exclusions differ.
  rejects(() => compile({ skills: [], skills_add: ['!a'], skills_include_local: true }, { skills: ['!a'], skills_add: [] }), 'ROOT_AGENT_OVERRIDES');
  rejects(() => compile({ skills: ['a', '!a', 'a'] }, { skills_remove: [] }), 'ROOT_AGENT_OVERRIDES');
});

test('layered root authority allows reviewed preview while tampered operation rejects before WAL', () => {
  for (const [desired, root] of [
    [{ permission: { '*': 'deny' } }, { permission: { bash: 'allow' } }],
    [{ skills: ['find-code-simplifications'] }, { skills_remove: ['find-code-simplifications'] }],
  ]) {
    const source = JSON.stringify({ agents: { oracle: desired } });
    const target = JSON.stringify({ agents: { oracle: root } });
    const blocked = fixture(target, source), snapshot = blocked.wb.snapshot();
    assert.ok(blocked.preview().p.warnings.some(item => item.code === 'ROOT_AGENT_OVERRIDES'));
    assert.deepEqual(blocked.wb.snapshot(), snapshot);
    assert.equal(fs.readFileSync(blocked.file, 'utf8'), target);
    const f = fixture(target), before = f.wb.snapshot(), { request } = f.preview();
    const p = f.wb.read('preview.json'); p.text = source; p.sourceHash = hash(source); f.wb.put('preview.json', p);
    rejects(() => f.wb.operation(request), 'STALE_PREVIEW');
    assert.equal(f.wb.load(`operation-${request.operationId}.json`), null);
    assert.deepEqual(f.wb.snapshot(), before);
    assert.equal(fs.readFileSync(f.file, 'utf8'), target);
  }
});

test('R3 native agent-map schema distinguishes flat custom agents/options/model from structured agent entries', () => {
  const target = '{"preset":"p","presets":{"p":{"agents":{"options":{"model":42}}}}}';
  const imported = parse(importNativeSource(target));
  assert.deepEqual(plain(imported.agents), { agents: { options: { model: 42 } } });
  const f = fixture(target);
  f.wb.importNative({ expectedRevision: 1, layerRevision: f.wb.snapshot().layers.revision, mutationId: 'mutation_shape', confirm: true });
  assert.equal(f.wb.snapshot().draft.text, f.wb.snapshot().layers.lowerText);
  assert.equal(parse(f.wb.snapshot().draft.text).agents.agents.options, undefined);
  assert.equal(fs.readFileSync(f.file, 'utf8'), target);
  const nested = parse(importNativeSource('{"preset":"p","presets":{"p":{"agents":{"custom":{"options":{"model":42}}}}}}'));
  assert.deepEqual(plain(nested.agents), { custom: { options: { model: 42 } } });
});

test('R4 only effective selected marketplace activation blocks explicit import before any private/global mutation', () => {
  const selected = declaration => JSON.stringify({ preset: 'child', presets: {
    parent: { agents: { oracle: { model: 'p/m' } }, marketplace: { agents: ['vendor/tool'] } },
    child: { extends: 'parent', agents: { oracle: { variant: 'high' } }, ...declaration } } });
  const active = [selected({}), selected({ marketplace: { agents_add: ['other/tool'] } }),
    '{"preset":"p","presets":{"p":{"oracle":{"model":"p/m"},"marketplace":{"agents_add":["vendor/tool"]}}}}'];
  const files = directory => Object.fromEntries(fs.readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => { const file = path.join(entry.parentPath ?? entry.path, entry.name); return [path.relative(directory, file), hash(fs.readFileSync(file))]; }));
  for (const target of active) {
    rejects(() => importNativeSource(target), 'UNSUPPORTED_PRESET_IMPORT');
    const f = fixture(target, minimal, { saveSource: false }), before = f.wb.snapshot(), privateFiles = files(f.directory);
    assert.equal(before.layers.global.available, false);
    rejects(() => f.wb.importNative({ expectedRevision: 0, layerRevision: f.wb.snapshot().layers.revision, mutationId: 'mutation_marketplace', confirm: true }), 'GLOBAL_UNAVAILABLE');
    assert.deepEqual(f.wb.snapshot(), before); assert.deepEqual(files(f.directory), privateFiles);
    assert.equal(fs.readFileSync(f.file, 'utf8'), target);
  }
  for (const target of [selected({ marketplace: { agents: [] } }), selected({ marketplace: { agents_remove: ['vendor/tool'] } }),
    '{"preset":"p","presets":{"p":{"agents":{"oracle":{"model":"p/m"}},"marketplace":{}},"unused":{"marketplace":{"agents":["vendor/tool"]}}}}',
    '{"preset":"p","presets":{"p":{"oracle":{"model":"p/m"},"marketplace":{"options":{"metadata":true}}}}}',
    '{"agents":{"oracle":{"model":"p/m"}},"presets":{"unused":{"marketplace":{"agents":["vendor/tool"]}}}}']) assert.ok(importNativeSource(target));
});

test('empty/missing agents source remains autosavable but preview and operation fail EMPTY_AGENT_PRESET before WAL', () => {
  for (const text of ['{}', '{"agents":{}}', '{"disabled_agents":[]}']) {
    const { wb, preview, file } = fixture('{}', text);
    assert.equal(wb.snapshot().draft.text, text);
    rejects(preview, 'EMPTY_AGENT_PRESET');
    assert.equal(wb.load('preview.json'), null);
    assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  }
  const { wb, preview, file } = fixture(); const { request } = preview();
  const p = wb.read('preview.json'); p.text = '{}'; p.sourceHash = hash(p.text); wb.put('preview.json', p);
  rejects(() => wb.operation(request), 'EMPTY_AGENT_PRESET');
  assert.equal(wb.load(`operation-${request.operationId}.json`), null);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('explicit native import flattens selected parent/child/root aliases and inheritance without changing native bytes', () => {
  const text = JSON.stringify({ preset: 'child.literal', presets: {
    base: { explore: { model: 'p/base', variant: 'low' }, fixer: { model: 'p/base' } },
    'child.literal': { extends: 'base', agents: { explorer: { variant: 'high' }, fixer: { inheritModelFrom: 'session' } } } },
    agents: { explorer: { model: 'p/root' } }, future: { keep: true } });
  const source = parse(importNativeSource(text));
  assert.deepEqual(plain(source.agents.explorer), { model: 'p/root', variant: 'high' });
  assert.deepEqual(plain(source.agents.fixer), { inheritModelFrom: 'session' });
  assert.deepEqual(plain(source.future), { keep: true });
  assert.equal(Object.hasOwn(source, 'preset'), false); assert.equal(Object.hasOwn(source, 'presets'), false);
  const { wb, file } = fixture(text);
  wb.importNative({ expectedRevision: 1, layerRevision: wb.snapshot().layers.revision, mutationId: 'mutation_import', confirm: true });
  assert.equal(wb.snapshot().draft.text, wb.snapshot().layers.lowerText); assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.equal(parse(wb.snapshot().draft.text).future, undefined);
  assert.deepEqual(plain(parse(wb.snapshot().draft.text).agents.explorer), { ...plain(parse(defaults).agents.explorer), model: 'p/base', variant: 'high' });
  assert.equal(wb.snapshot().layers.effective.config.agents.explorer.model, 'p/root');
  rejects(() => importNativeSource('{"preset":"missing","presets":{}}'), 'INVALID_NATIVE_TARGET');
});

test('preview/private WAL never persist global credentials or candidate/diff; operation recompiles exact reviewed hash', () => {
  const secret = 'fixture-global-unrelated-secret-73981';
  const target = JSON.stringify({ acpAgents: { claude: { command: 'local', env: { TOKEN: secret } } }, unrelated: { secret } });
  const { wb, file, directory, preview } = fixture(target, defaults);
  const { p, request } = preview();
  const stored = wb.read('preview.json');
  assert.equal(stored.format, 10); assert.equal(stored.text, defaults); assert.equal(stored.sourceHash, hash(defaults));
  assert.notEqual(stored.sourceHash, stored.candidateHash);
  assert.equal(JSON.stringify(p).includes(secret), false);
  assert.deepEqual(p.requiredConfirmations, []);
  const inspect = folder => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) inspect(file); else assert.equal(fs.readFileSync(file, 'utf8').includes(secret), false, entry.name);
    }
  };
  inspect(directory);
  assert.equal(wb.operation(request).operation.state, 'applied');
  assert.equal(hash(fs.readFileSync(file, 'utf8')), p.candidateHash);
  assert.equal(parse(fs.readFileSync(file, 'utf8')).acpAgents.claude.env.TOKEN, secret);
  inspect(directory);
  assert.equal(wb.read(`operation-${request.operationId}.json`).format, 6);
});

test('old whole-file preview and candidate-hash tampering reject before WAL; format5 operations stay queryable', () => {
  for (const change of ['old', 'candidate']) {
    const { wb, preview, file } = fixture(); const { request } = preview(); const p = wb.read('preview.json');
    if (change === 'old') { p.format = 5; delete p.sourceHash; } else p.candidateHash = 'a'.repeat(64);
    wb.put('preview.json', p); rejects(() => wb.operation(request), 'STALE_PREVIEW');
    assert.equal(wb.load(`operation-${request.operationId}.json`), null); assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  }
  for (const present of [false, true]) {
    const { wb, root, directory, file } = fixture();
    if (!present) fs.unlinkSync(file); // Known fixture target only.
    const target = wb.target(), assets = wb.assets('{}');
    for (const source of wb.promptResources.prompts) {
      fs.mkdirSync(path.dirname(path.join(root, source.path)), { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(root, source.path), source.text, { mode: 0o600 });
    }
    wb.put('operation-historical_op.json', { format: 5, operationId: 'historical_op', requestHash: hash('historical request'), revision: 0,
      state: 'pending', code: null, nativeHash: hash('{}'), beforeHash: hash('{}'), path: target.path,
      relative: target.relative, targetId: target.targetId, rootId: target.rootId, assets, guard: false });
    const restarted = new NativeWorkbench({ root, directory });
    // Legacy journals recover their original native/assets/Claude scope only.
    assert.equal(restarted.status('historical_op').operation.state, present ? 'applied' : 'unknown');
    assert.equal(fs.existsSync(target.path), present);
    if (present) assert.equal(fs.readFileSync(target.path, 'utf8'), '{}');
    else assert.equal(restarted.snapshot().published, null);
  }
});

test('compiled effective prompt checks still protect root aliases and selected scoped resources', () => {
  const { wb, preview, root } = fixture('{"agents":{"librarian":{"prompt":"personal root prompt"}}}');
  assert.throws(preview, error => error.code === 'PERSONAL_CONTENT_BLOCKED' &&
    error.resource === 'oh-my-opencode-slim/explorer_append.md' && error.field === 'agents.explorer.prompt');
  const other = fixture('{}', defaults);
  const file = path.join(other.root, 'oh-my-opencode-slim/omo-coworkers/oracle_append.md');
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file, 'personal scoped content', { mode: 0o600 });
  assert.throws(other.preview, error => error.code === 'PERSONAL_CONTENT_BLOCKED' &&
    error.resource === 'oh-my-opencode-slim/oracle_append.md');
  assert.equal(wb.snapshot().capabilities.hotApply, false); assert.ok(root);
});

test('HTTP compiler errors are finite and operation rejection proves no WAL without exposing values', async t => {
  const { wb, root, directory, preview, file } = fixture('{}', '{"agents":{"oracle":{"model":"p/desired"}}}');
  const { request } = preview();
  fs.writeFileSync(file, '{"agents":{"oracle":{"model":"fixture/private-root-model"}}}');
  const token = crypto.randomUUID();
  const server = createService({ root, dataDir: directory, workbench: wb, token, catalog: { get: async () => ({}), dispose() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async (route, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, value: await response.json() };
  };
  const operation = await call('/workbench/operations', request);
  assert.equal(operation.value.error.code, 'CONFLICT');
  assert.deepEqual(operation.value.error.disposition, { operationStarted: false });
  const allowed = await call('/workbench/preview', { revision: 1, mode: 'publish' });
  assert.equal(allowed.status, 200); assert.ok(allowed.value.warnings.some(item => item.code === 'ROOT_AGENT_OVERRIDES'));
  assert.equal(JSON.stringify(allowed).includes('fixture/private-root-model'), false);
  fs.writeFileSync(file, '{"agents":{"librarian":{"prompt":"private custom body"}}}');
  const personal = await call('/workbench/preview', { revision: 1, mode: 'publish' });
  assert.equal(personal.status, 409);
  assert.equal(personal.value.error.code, 'PERSONAL_CONTENT_BLOCKED');
  assert.equal(personal.value.error.resource, 'oh-my-opencode-slim/explorer_append.md');
  assert.equal(personal.value.error.field, 'agents.explorer.prompt');
  assert.equal(JSON.stringify(personal).includes('private custom body'), false);
  const active = '{"preset":"p","presets":{"p":{"agents":{"oracle":{"model":"p/m"}},"marketplace":{"agents":["private-vendor/private-tool"]}}}}';
  fs.writeFileSync(file, active);
  const before = wb.snapshot();
  const imported = await call('/workbench/import-native', { expectedRevision: 1, layerRevision: before.layers.revision, mutationId: 'mutation_http_import', confirm: true });
  assert.equal(imported.status, 409); assert.equal(imported.value.error.code, 'GLOBAL_UNAVAILABLE');
  assert.equal(JSON.stringify(imported).includes('private-vendor'), false);
  assert.deepEqual(wb.snapshot(), before); assert.equal(fs.readFileSync(file, 'utf8'), active);
});

test('actual isolated OMO3.0.8 loadPluginConfig proves compiled preset/ACP/Council and root/alias inheritance boundaries', t => {
  const installed = process.env.OMO_SLIM_PACKAGE_ROOT;
  if (!installed) return t.skip('OMO_SLIM_PACKAGE_ROOT must select installed 3.0.8');
  assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, '3.0.8');
  const root = dir(), target = '{"agents":{"oracle":{"model":"magpie/auto/gpt-6.3-astra"}},"acpAgents":{"claude":{"command":"local","env":{"TOKEN":"fixture-local"}}},"presets":{"unrelated":{"fixer":{"model":"p/other"}}},"council":{"presets":{"private":{"local":{"model":"p/local"}}},"default_preset":"private"}}';
  const candidate = compilePreset(defaults, target);
  fs.writeFileSync(path.join(root, 'oh-my-opencode-slim.jsonc'), candidate.text);
  const moduleURL = pathToFileURL(path.join(installed, 'dist/chunks/plugin-3x21gfn2.js')).href;
  const ownURL = new URL('../openchamber/native-config/native-preset.mjs', import.meta.url).href;
  // Test-only extraction of non-exported, pinned native functions. This executes
  // the installed bodies, rather than a second approximation of permission rules.
  const index = fs.readFileSync(path.join(installed, 'dist/index.js'), 'utf8');
  const nativeRules = ['v1PermKeyToV2', 'adaptPermissions', 'normalizePattern', 'sourceVariants', 'patternMatches', 'evaluateRules']
    .map(name => { const match = index.match(new RegExp(`^function ${name}\\([^]*?^}`, 'm')); assert.ok(match, name); return match[0]; });
  const nativeDefaults = index.match(/^var V2_DEFAULT_PERMISSIONS = \[[^]*?^\];/m); assert.ok(nativeDefaults);
  const ruleScript = nativeDefaults[0] + '\n' + nativeRules.join('\n') + '\n({adaptPermissions,evaluateRules})';
  const nativeEffective = index.match(/^function resolveEffectiveAgentOverrides\([^]*?^}/m); assert.ok(nativeEffective);
  const script = `import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
    import vm from 'node:vm';
    import {loadPluginConfig,loadPluginConfigFromPath,mergeAgentOverrides,resolvePresetDefinition,normalizeAgentSkillDirectives,getSkillPermissionsForAgent,PresetAgentsSchema,normalizePreset} from ${JSON.stringify(moduleURL)};
    import {mergeNativeAgents,compilePreset,importNativeSource,isNativeAgentMap} from ${JSON.stringify(ownURL)};
    const warnings=[];
    const loaded=loadPluginConfig(process.cwd(),{silent:true,onWarning:message=>warnings.push(message)});
    assert.equal(loaded.preset,'omo-coworkers');
    assert.equal(loaded.agents.oracle.model,'magpie/auto/gpt-6.3-astra'); assert.equal(loaded.agents.oracle.variant,'xhigh');
    assert.equal(loaded.acpAgents.claude.env.TOKEN,'fixture-local'); assert.equal(loaded.acpAgents.claude.env.ANTHROPIC_MODEL,'claude-opus-5-5');
    assert.equal(loaded.acpAgents.claude.env.CLAUDE_CODE_EFFORT_LEVEL,'xhigh');
    assert.equal(loaded.council.default_preset,'default');
    assert.equal(loaded.council.presets.default.opus.model,'claude-agent/opus');
    assert.equal(loaded.council.presets.default.opus.variant,'xhigh');
    assert.equal(loaded.council.presets.default['gpt-6.1-sol'],undefined); assert.ok(loaded.council.presets.private.local);
    assert.ok(loaded.presets.unrelated); assert.deepEqual(warnings,[]);
    const cases=[
      [{explorer:{model:'p/base',variant:'high'}},{explore:{model:'p/root'}}],
      [{explorer:{model:'p/base'}},{librarian:{inheritModelFrom:'session'}}],
      [{explorer:{inheritModelFrom:'orchestrator'}},{explorer:{model:'p/root'}}],
      [{explorer:{model:'p/base'}},{explore:{model:'p/alias'},explorer:{inheritModelFrom:'orchestrator'}}],
      [{explorer:{permission:{edit:{'*':'allow',secret:'deny'},webfetch:'ask'}}},{explorer:{permission:{'*':'ask'}}}],
    ];
    for(const [base,root] of cases) assert.deepEqual(mergeNativeAgents(base,root),mergeAgentOverrides(base,root));
    const {adaptPermissions,evaluateRules}=vm.runInNewContext(${JSON.stringify(ruleScript)});
    const resolveEffectiveAgentOverrides=vm.runInNewContext(${JSON.stringify(nativeEffective[0] + '; resolveEffectiveAgentOverrides')},{normalizeAgentSkillDirectives});
    for(const [permission,upper,resource,expected,changed] of [
      [{'*':'deny'},{bash:'allow'},'git status','deny','allow'],
      [{bash:{'*':'deny'}},{bash:{'git *':'allow'}},'git status','deny','allow'],
      [{'*':'deny',bash:'allow'},{bash:'allow','*':'deny'},'git status','allow','deny'],
      [{bash:{'*':'deny','git *':'allow'}},{bash:{'git *':'allow','*':'deny'}},'git status','allow','deny']
    ]) {
      const merged=mergeAgentOverrides({oracle:{permission}},{oracle:{permission:upper}});
      assert.equal(evaluateRules(adaptPermissions(permission),'shell',resource),expected);
      assert.equal(evaluateRules(adaptPermissions(merged.oracle.permission),'shell',resource),changed);
      assert.throws(()=>compilePreset(JSON.stringify({agents:{oracle:{permission}}}),JSON.stringify({agents:{oracle:{permission:upper}}})),e=>e.code==='ROOT_AGENT_OVERRIDES');
    }
    const aliasPermission=mergeAgentOverrides({explorer:{permission:{'*':'deny'}}},{librarian:{permission:{bash:'allow'}}});
    assert.equal(evaluateRules(adaptPermissions(aliasPermission.explorer.permission),'shell','git status'),'allow');
    assert.throws(()=>compilePreset('{"agents":{"explorer":{"permission":{"*":"deny"}}}}','{"agents":{"librarian":{"permission":{"bash":"allow"}}}}'),e=>e.code==='ROOT_AGENT_OVERRIDES');
    const skill='find-code-simplifications';
    for(const root of [{skills_remove:[skill]},{skills_add:['extra']},{skills_include_local:true},{skills_remove:['missing']}]) {
      const source={oracle:{skills:[skill]}};
      const actual=normalizeAgentSkillDirectives(mergeAgentOverrides(source,{oracle:root}),['fixture-local']);
      const grants=getSkillPermissionsForAgent('oracle',actual.oracle.skills,[]);
      if(root.skills_remove?.includes(skill)) assert.equal(grants[skill],undefined);
      if(root.skills_add) assert.equal(grants.extra,'allow');
      if(root.skills_include_local) assert.equal(grants['fixture-local'],'allow');
      if(root.skills_remove?.includes('missing')) {
        assert.deepEqual(actual.oracle.skills,[skill]);
        assert.ok(compilePreset(JSON.stringify({agents:source}),JSON.stringify({agents:{oracle:root}})));
      } else assert.throws(()=>compilePreset(JSON.stringify({agents:source}),JSON.stringify({agents:{oracle:root}})),e=>e.code==='ROOT_AGENT_OVERRIDES');
    }
    const shape={preset:'p',presets:{p:{agents:{options:{model:42}}}}};
    assert.equal(PresetAgentsSchema.safeParse(shape.presets.p.agents).success,false);
    assert.equal(isNativeAgentMap(shape.presets.p.agents),false);
    assert.deepEqual(JSON.parse(importNativeSource(JSON.stringify(shape))).agents,resolvePresetDefinition('p',shape.presets).agents);
    const shapeFile=path.join(process.cwd(),'shape.json'); fs.writeFileSync(shapeFile,JSON.stringify(shape));
    const loadedShape=loadPluginConfigFromPath(shapeFile,{silent:true}); assert.ok(loadedShape);
    assert.equal(loadedShape.presets.p.agents.agents.options.model,42);
    const nativeFile=path.join(process.cwd(),'oh-my-opencode-slim.jsonc'); fs.writeFileSync(nativeFile,JSON.stringify(shape));
    const effectiveShape=loadPluginConfig(process.cwd(),{silent:true});
    assert.equal(effectiveShape.agents.agents.options.model,42); assert.equal(effectiveShape.agents.options,undefined);
    for(const root of [{skills_remove:[skill]},{skills_add:['extra']},{skills_remove:['missing']},{skills_include_local:true}]) {
      fs.writeFileSync(nativeFile,JSON.stringify({preset:'p',presets:{p:{agents:{oracle:{skills:[skill]}}}},agents:{oracle:root}}));
      const effectiveSkills=loadPluginConfig(process.cwd(),{silent:true});
      const expectedSkills=normalizeAgentSkillDirectives(mergeAgentOverrides({oracle:{skills:[skill]}},{oracle:root}),['fixture-local']);
      assert.deepEqual(effectiveSkills.agents.oracle.skills,[skill]); // Loader preserves directives until runtime folding.
      assert.deepEqual(resolveEffectiveAgentOverrides(effectiveSkills.agents,()=>['fixture-local']).oracle.skills,expectedSkills.oracle.skills);
    }
    fs.writeFileSync(nativeFile,${JSON.stringify(candidate.text)});
    for(const map of [{custom:{options:{model:42}}},{oracle:{model:'p/m'}},{agents:{options:{model:42}}}])
      assert.equal(isNativeAgentMap(map),PresetAgentsSchema.safeParse(map).success);
    const activated={preset:'child',presets:{parent:{agents:{oracle:{model:'p/m'}},marketplace:{agents:['vendor/tool']}},child:{extends:'parent',agents:{oracle:{variant:'high'}}}}};
    assert.deepEqual(resolvePresetDefinition('child',activated.presets).marketplace.agents,['vendor/tool']);
    assert.throws(()=>importNativeSource(JSON.stringify(activated)),e=>e.code==='UNSUPPORTED_PRESET_IMPORT');
    for(const marketplace of [{agents:[]},{agents_remove:['vendor/tool']}]) {
      activated.presets.child.marketplace=marketplace;
      assert.deepEqual(resolvePresetDefinition('child',activated.presets).marketplace.agents,[]);
      assert.ok(importNativeSource(JSON.stringify(activated)));
    }
    console.log('PASS R1 native adaptPermissions/evaluateRules: top/nested exceptions and order; R2 native skill normalization/grants including local fixture; R3 PresetAgentsSchema/real loader flat agents options.model=42; R4 selected inherited activation plus canceled activation');
    const parent={explore:{model:'p/base',variant:'low'}};
    for(const nested of [false,true]) {
      const def=resolvePresetDefinition('child.literal',{base:nested?{agents:parent}:parent,'child.literal':{extends:'base',agents:{explorer:{variant:'high'}}}});
      const resolved=mergeAgentOverrides(def.agents,{librarian:{model:'p/root'}});
      assert.equal(resolved.explorer.model,'p/root'); assert.equal(resolved.explorer.variant,'high');
    }
    const file=path.join(process.cwd(),'oh-my-opencode-slim.jsonc');
    const candidate=JSON.parse(fs.readFileSync(file,'utf8'));
    candidate.agents.oracle.model='fixture/root-wins';
    fs.writeFileSync(file,JSON.stringify(candidate));
    const shadowed=loadPluginConfig(process.cwd(),{silent:true});
    assert.equal(shadowed.agents.oracle.model,'fixture/root-wins'); assert.equal(shadowed.agents.oracle.variant,'xhigh');
    candidate.agents={librarian:{inheritModelFrom:'session'}};
    fs.writeFileSync(file,JSON.stringify(candidate));
    const inherited=loadPluginConfig(process.cwd(),{silent:true});
    assert.equal(inherited.agents.explorer.model,undefined); assert.equal(inherited.agents.explorer.inheritModelFrom,'session');
    fs.writeFileSync(file,JSON.stringify({preset:'omo-coworkers',presets:{'omo-coworkers':{agents:{}}}}));
    assert.equal(loadPluginConfigFromPath(file,{silent:true}),null);
    const empty=loadPluginConfig(process.cwd(),{silent:true});
    assert.equal(empty.preset,undefined);
    console.log('PASS loadPluginConfig: selected structured preset, Oracle xhigh, merged Claude env, Council Opus, retained other presets; root override and alias inheritance; permission parity; ambiguous empty structured preset REJECTED');`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root,
    env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, XDG_CONFIG_HOME: root, XDG_CACHE_HOME: root,
      XDG_DATA_HOME: root, XDG_STATE_HOME: root, OPENCODE_CONFIG_DIR: root, OPENCODE_DISABLE_PROJECT_CONFIG: '1', OMO_DISABLE_POSTHOG: '1' },
    encoding: 'utf8', timeout: 10000 });
  fs.writeFileSync(path.join(base, 'native-loader.log'), child.stdout + child.stderr);
  fs.writeFileSync(path.join(base, 'native-loader.exit'), String(child.status) + '\n');
  assert.equal(child.status, 0, child.stderr);
});
