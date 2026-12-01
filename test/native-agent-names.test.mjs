import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { nativeAgentNames } from '../openchamber/native-config/native-preset.mjs';
import { NativeWorkbench } from '../openchamber/native-config/native-workbench.mjs';
import { createService } from '../openchamber/service/main.mjs';

const base = path.resolve('.opencode/work/native-agent-names/fixtures');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
function fixture(text) {
  const root = fs.mkdtempSync(path.join(base, 'target-'));
  const directory = fs.mkdtempSync(path.join(base, 'private-'));
  const file = path.join(root, 'oh-my-opencode-slim.jsonc');
  if (text !== undefined) fs.writeFileSync(file, text, { mode: 0o600 });
  const wb = new NativeWorkbench({ root, directory });
  return { root, directory, file, wb };
}

test('names include root, ACP and every local preset, trimming and deduplicating without folding case', () => {
  const text = JSON.stringify({ agents: { ' Root ': {}, ' ': {}, Case: {} },
    acpAgents: { Root: { command: 'fixture' }, External: { command: 'fixture', env: { SECRET: 'private' } } },
    preset: 'child', presets: {
      parent: { Parent: {} }, child: { extends: 'parent', agents: { Child: {} }, marketplace: { agents: ['vendor/remote'] } },
      inactive: { Root: {}, case: {}, Inactive: {} },
    } });
  assert.deepEqual(nativeAgentNames(text), ['Root', 'Case', 'External', 'Parent', 'Child', 'case', 'Inactive']);
});

test('preset role names agents, extends and marketplace follow native flat/nested semantics', () => {
  for (const name of ['agents', 'extends', 'marketplace']) {
    const text = JSON.stringify({ presets: { flat: { [name]: { model: 'p/m' } } } });
    assert.deepEqual(nativeAgentNames(text), [name]);
  }
  assert.deepEqual(nativeAgentNames(JSON.stringify({ presets: {
    parent: { Parent: {} }, child: { extends: 'parent', agents: { Local: {} }, marketplace: { agents_add: ['vendor/remote'] } },
    flat: { Flat: {}, marketplace: { agents_remove: ['vendor/remote'] } },
  } })), ['Parent', 'Local', 'Flat']);
  assert.deepEqual(nativeAgentNames('{}'), []);
});

test('invalid target metadata returns null while preserving safe target facts and private state', () => {
  const f = fixture('{}'), before = f.wb.snapshot();
  const privateFiles = ['metadata.json', 'native-draft.json'].map(name => path.join(f.wb.directory, name));
  const bytes = privateFiles.map(file => fs.readFileSync(file));
  for (const text of ['{broken', '{"agents":{"bad":{"model":42}}}', '{"agents":{"__proto__":{}}}',
    '{"presets":{"bad":{"agents":{}}}}']) {
    fs.writeFileSync(f.file, text);
    const snapshot = f.wb.snapshot();
    assert.equal(snapshot.targetAgentNames, null);
    assert.deepEqual(snapshot.writeTarget, before.writeTarget);
    assert.deepEqual(snapshot.blockers, before.blockers);
    assert.deepEqual(snapshot.capabilities, before.capabilities);
    assert.deepEqual(snapshot.draft, before.draft);
    assert.equal(snapshot.revision, before.revision);
    assert.deepEqual(snapshot.settings, before.settings);
    assert.equal(fs.readFileSync(f.file, 'utf8'), text);
  }
  privateFiles.forEach((file, index) => assert.deepEqual(fs.readFileSync(file), bytes[index]));
});

test('missing target is empty and unsafe target retains existing blocker', () => {
  const f = fixture();
  assert.deepEqual(f.wb.snapshot().targetAgentNames, []);
  const other = path.join(f.root, 'other.json');
  fs.writeFileSync(other, '{}');
  fs.symlinkSync(other, f.file);
  const snapshot = f.wb.snapshot();
  assert.equal(snapshot.targetAgentNames, null);
  assert.equal(snapshot.writeTarget, null);
  assert.deepEqual(snapshot.blockers, ['UNSAFE_OR_UNAVAILABLE_TARGET']);
  assert.equal(snapshot.capabilities.publish, false);
});

test('GET workbench exposes fresh JSONC-preferred target names without changing draft or target bytes', async t => {
  const f = fixture('// target comment\n{"agents":{"First":{}}}');
  fs.writeFileSync(path.join(f.root, 'oh-my-opencode-slim.json'), '{"agents":{"Ignored":{}}}');
  const before = f.wb.snapshot();
  const privateFiles = ['metadata.json', 'native-draft.json'].map(name => path.join(f.wb.directory, name));
  const bytes = privateFiles.map(file => fs.readFileSync(file));
  const token = crypto.randomUUID();
  const server = createService({ root: f.root, dataDir: f.directory, workbench: f.wb, token,
    catalog: { get: async () => ({}), dispose() {} } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const get = async () => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/workbench`, {
      headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual((await get()).targetAgentNames, ['First']);
  const changed = '// fresh target\n{"agents":{"Second":{}},"acpAgents":{"Third":{"command":"fixture"}}}';
  fs.writeFileSync(f.file, changed);
  const after = await get();
  assert.equal(after.apiVersion, 5);
  assert.deepEqual(after.targetAgentNames, ['Second', 'Third']);
  for (const key of ['revision', 'draft', 'settings', 'writeTarget', 'capabilities', 'blockers']) assert.deepEqual(after[key], before[key]);
  assert.equal(fs.readFileSync(f.file, 'utf8'), changed);
  privateFiles.forEach((file, index) => assert.deepEqual(fs.readFileSync(file), bytes[index]));
});
