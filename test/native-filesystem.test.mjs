import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { NativeFilesystem, MAX_FILE_BYTES } from '../openchamber/native-config/native-filesystem.mjs';
import { hash, parse, NativeError } from '../openchamber/native-config/native-primitives.mjs';
const base = path.resolve('.opencode/work/single-native-chain/fixtures');
fs.mkdirSync(base, { recursive: true, mode: 0o700 });
function fixture(t, options) {
  const root = fs.mkdtempSync(path.join(base, 'filesystem-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return new NativeFilesystem(root, options);
}
const code = (fn, expected) => assert.throws(fn, e => e instanceof NativeError && e.code === expected);

test('JSONC primitives preserve comments/trailing comma semantics and reject ambiguous nested keys', () => {
  const parsed = parse('// comment\n{"a":[{"value":1,}],}');
  assert.equal(parsed.a[0].value, 1);
  assert.equal(Object.getPrototypeOf(parsed), null);
  assert.equal(Object.getPrototypeOf(parsed.a[0]), null);
  for (const text of ['{', '[]', 'null', '{"a":undefined}']) code(() => parse(text), 'INVALID_JSONC');
  for (const text of ['{"a":1,"a":2}', '{"items":[{"__proto__":1}]}', '{"x":{"constructor":0}}', '{"prototype":{}}'])
    code(() => parse(text), 'AMBIGUOUS_KEYS');
  assert.equal(hash('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('filesystem object has no bundle, configuration compiler or publication methods', t => {
  const s = fixture(t);
  for (const key of ['data', 'promptPaths', 'leafPaths', 'allowed', 'preview', 'apply', 'recover', 'status'])
    assert.equal(s[key], undefined);
  assert.equal(s.safe('missing'), null);
});

test('UTF8 byte boundary and oversized existing state refuse without writes', t => {
  const s = fixture(t), text = '界'.repeat(Math.floor(MAX_FILE_BYTES / 3)) + 'x'.repeat(MAX_FILE_BYTES % 3);
  s.atomic('nested/file', text);
  assert.equal(s.snapshot('nested/file').size, MAX_FILE_BYTES);
  assert.equal(fs.statSync(path.join(s.root, 'nested')).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(s.root, 'nested/file')).mode & 0o777, 0o600);
  const before = s.snapshot('nested/file');
  code(() => s.atomic('nested/file', text + 'x'), 'BLOCKED');
  assert.deepEqual(s.snapshot('nested/file'), before);
  s.ensureDir('.omo-coworkers');
  fs.writeFileSync(path.join(s.root, s.statePath('large')), text + 'x', { mode: 0o600 });
  code(() => s.snapshot(s.statePath('large')), 'BLOCKED');
  code(() => s.load('large'), 'RECOVERY_REQUIRED');
});

test('unsafe relative paths, writable root/descendants and links are refused', t => {
  const s = fixture(t);
  for (const relative of ['../escape', './file', '/absolute', 'nested/../escape']) code(() => s.safe(relative), 'UNSAFE_PATH');
  fs.chmodSync(s.root, 0o777); code(() => s.safe('', { directory: true }), 'UNSAFE_PATH'); fs.chmodSync(s.root, 0o700);
  s.atomic('file', 'original');
  const file = path.join(s.root, 'file');
  fs.chmodSync(file, 0o666); code(() => s.snapshot('file'), 'UNSAFE_PATH'); fs.chmodSync(file, 0o600);
  fs.linkSync(file, path.join(s.root, 'link')); code(() => s.snapshot('file'), 'UNSAFE_PATH'); fs.unlinkSync(path.join(s.root, 'link'));
  fs.symlinkSync(file, path.join(s.root, 'link')); code(() => s.snapshot('link'), 'UNSAFE_PATH');
  fs.mkdirSync(path.join(s.root, 'writable'), { mode: 0o777 }); fs.chmodSync(path.join(s.root, 'writable'), 0o777);
  code(() => s.safe('writable/missing'), 'UNSAFE_PATH');
  fs.symlinkSync(s.root, path.join(s.root, 'ancestor'));
  code(() => s.safe('ancestor/file'), 'UNSAFE_PATH');
});

test('private ancestor protects writable outside intermediates; ownership remains checked', t => {
  const outer = fixture(t);
  fs.mkdirSync(path.join(outer.root, 'shared')); fs.chmodSync(path.join(outer.root, 'shared'), 0o777);
  const root = path.join(outer.root, 'shared/private'); fs.mkdirSync(root, { mode: 0o700 });
  const s = new NativeFilesystem(root); s.atomic('file', 'safe'); assert.ok(s.snapshot('file'));
  const original = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (...args) => {
    const stat = original(...args);
    if (String(args[0]) === path.join(root, 'file')) Object.defineProperty(stat, 'uid', { value: process.getuid() + 1000 });
    return stat;
  });
  code(() => s.safe('file'), 'UNSAFE_PATH');
});

test('CAS protects absence, contents, mode and inode for atomic writes and removal', t => {
  const s = fixture(t), file = path.join(s.root, 'file');
  s.atomic('file', 'original'); code(() => s.atomic('file', 'new', 0o600, null), 'DRIFT');
  let before = s.snapshot('file'); fs.writeFileSync(file, 'external');
  code(() => s.atomic('file', 'new', 0o600, before), 'DRIFT'); code(() => s.remove('file', before), 'DRIFT');
  before = s.snapshot('file'); fs.chmodSync(file, 0o400); code(() => s.atomic('file', 'new', 0o600, before), 'DRIFT'); fs.chmodSync(file, 0o600);
  before = s.snapshot('file'); fs.renameSync(file, file + '.old'); fs.writeFileSync(file, 'external', { mode: 0o600 });
  code(() => s.atomic('file', 'new', 0o600, before), 'DRIFT');
  assert.equal(fs.readFileSync(file, 'utf8'), 'external');
  s.remove('file'); assert.equal(s.snapshot('file'), null);
});

test('read-to-rename target and parent replacement races preserve external bytes', t => {
  for (const kind of ['target', 'parent', 'symlink']) {
    const s = fixture(t); s.atomic('dir/file', 'original');
    s.inject = event => {
      if (event !== 'rename') return;
      const file = path.join(s.root, 'dir/file');
      if (kind === 'target') fs.writeFileSync(file, 'external');
      if (kind === 'parent') { fs.renameSync(path.dirname(file), path.join(s.root, 'moved')); fs.mkdirSync(path.dirname(file), { mode: 0o700 }); fs.writeFileSync(file, 'external'); }
      if (kind === 'symlink') { fs.renameSync(file, file + '.old'); fs.symlinkSync(file + '.old', file); }
    };
    assert.throws(() => s.atomic('dir/file', 'new'), e => ['DRIFT', 'UNSAFE_PATH'].includes(e.code));
    assert.equal(fs.readFileSync(path.join(s.root, 'dir/file'), 'utf8'), kind === 'symlink' ? 'original' : 'external');
  }
});

test('atomic failures propagate, clean staging, and distinguish pre/post rename bytes', t => {
  for (const event of ['write', 'rename', 'after-rename']) {
    const s = fixture(t); s.atomic('file', 'original');
    s.inject = step => { if (event === step) throw Error('injected-' + event); };
    assert.throws(() => s.atomic('file', 'new'), new RegExp('injected-' + event));
    assert.equal(fs.readFileSync(path.join(s.root, 'file'), 'utf8'), event === 'after-rename' ? 'new' : 'original');
    assert.deepEqual(fs.readdirSync(s.root), ['file']);
  }
});

test('exclusive NOFOLLOW opens and file/directory fsync are retained; fsync failures propagate', t => {
  const s = fixture(t), opened = [], synced = [];
  const open = fs.openSync, sync = fs.fsyncSync;
  t.mock.method(fs, 'openSync', (file, flags, mode) => { const fd = open(file, flags, mode); opened.push({ fd, file, flags }); return fd; });
  t.mock.method(fs, 'fsyncSync', fd => { synced.push(opened.findLast(entry => entry.fd === fd)?.file); return sync(fd); });
  s.atomic('file', 'bytes'); s.withLock(() => {});
  const created = opened.filter(entry => entry.flags & fs.constants.O_CREAT);
  assert.equal(created.length, 2);
  for (const entry of created) {
    assert.ok(entry.flags & fs.constants.O_EXCL); assert.ok(entry.flags & fs.constants.O_NOFOLLOW);
  }
  assert.ok(synced.some(file => String(file).includes('file.omo-')));
  assert.ok(synced.some(file => path.resolve(file) === s.root));
  assert.ok(synced.some(file => String(file).endsWith('/lock')));
  t.mock.method(fs, 'fsyncSync', () => { throw Error('fsync-failure'); });
  assert.throws(() => s.atomic('file', 'replacement'), /fsync-failure/);
  assert.equal(fs.readFileSync(path.join(s.root, 'file'), 'utf8'), 'bytes');
  assert.throws(() => s.withLock(() => assert.fail('must not run')), /fsync-failure/);
});

test('live/invalid locks refuse recovery and lock release preserves replacement identity', t => {
  const s = fixture(t), other = new NativeFilesystem(s.root), lock = path.join(s.root, s.statePath('lock'));
  s.withLock(() => { code(() => other.withLock(() => {}), 'LOCKED'); code(() => other.withLock(() => {}, true), 'LOCKED'); });
  fs.writeFileSync(lock, 'invalid', { mode: 0o600 }); code(() => s.withLock(() => {}, true), 'LOCKED'); fs.unlinkSync(lock);
  s.withLock(() => { fs.renameSync(lock, lock + '.old'); fs.writeFileSync(lock, '{"pid":1}', { mode: 0o600 }); });
  assert.equal(fs.readFileSync(lock, 'utf8'), '{"pid":1}');
});

test('directory fsync failure reports failure after rename without claiming rollback', t => {
  const s = fixture(t); s.atomic('file', 'original');
  const sync = fs.fsyncSync;
  t.mock.method(fs, 'fsyncSync', fd => {
    if (fs.fstatSync(fd).isDirectory()) throw Error('directory-fsync-failure');
    return sync(fd);
  });
  assert.throws(() => s.atomic('file', 'new'), /directory-fsync-failure/);
  assert.equal(fs.readFileSync(path.join(s.root, 'file'), 'utf8'), 'new');
  assert.deepEqual(fs.readdirSync(s.root), ['file']);
});

test('real child exit leaves identity-checked dead lock, explicit recovery permits only one owner', t => {
  const s = fixture(t);
  const module = new URL('../openchamber/native-config/native-filesystem.mjs', import.meta.url).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `import {NativeFilesystem} from ${JSON.stringify(module)}; new NativeFilesystem(${JSON.stringify(s.root)}).withLock(()=>process.exit(73));`], { encoding: 'utf8', env: process.env });
  assert.equal(child.status, 73, child.stderr);
  assert.equal(s.deadLock(), true); code(() => s.withLock(() => {}), 'LOCKED');
  let calls = 0; s.withLock(() => { calls++; code(() => new NativeFilesystem(s.root).withLock(() => {}, true), 'LOCKED'); }, true);
  assert.equal(calls, 1); assert.equal(s.snapshot(s.statePath('lock')), null);
});
