import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hash, parse, NativeError } from './native-primitives.mjs';
const error = code => { throw new NativeError(code); };
const STATE = '.omo-coworkers';
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = file => fs.readFileSync(file, 'utf8');
const ownerValid = owner => owner && typeof owner === 'object' && !Array.isArray(owner) &&
  Object.keys(owner).length === 1 && Object.hasOwn(owner, 'pid') && Number.isSafeInteger(owner.pid) && owner.pid > 0;

// Filesystem safety only: no bundled configuration, prompt or publication authority.
export class NativeFilesystem {
  constructor(root, { inject = () => {} } = {}) {
    this.root = path.resolve(root); this.inject = inject;
  }
  safe(relative, { missing = true, directory = false } = {}) {
    const target = relative ? path.join(this.root, relative) : this.root;
    if (relative && (path.isAbsolute(relative) || relative.split('/').some(p => p === '..' || p === '.'))) error('UNSAFE_PATH');
    const parts = target.split(path.sep).filter(Boolean);
    let current = path.parse(target).root;
    let privateAncestor = false;
    for (let i = 0; i < parts.length; i++) {
      current = path.join(current, parts[i]);
      let stat;
      try { stat = fs.lstatSync(current); } catch (e) {
        if (e.code === 'ENOENT' && missing) return null;
        throw e;
      }
      const insideRoot = current === this.root || current.startsWith(this.root + path.sep);
      if (stat.isSymbolicLink() || ((stat.mode & 0o022) && (insideRoot || !privateAncestor)) || (stat.uid !== process.getuid() && stat.uid !== 0)) error('UNSAFE_PATH');
      if (stat.isDirectory() && stat.uid === process.getuid() && !(stat.mode & 0o077)) privateAncestor = true;
      const last = i === parts.length - 1;
      if (!last || directory) { if (!stat.isDirectory()) error('UNSAFE_PATH'); }
      else if (!stat.isFile() || stat.nlink !== 1) error('UNSAFE_PATH');
    }
    return fs.lstatSync(target);
  }
  snapshot(relative) {
    const stat = this.safe(relative);
    if (!stat) return null;
    if (stat.size > MAX_FILE_BYTES) error('BLOCKED');
    const text = read(path.join(this.root, relative));
    const after = this.safe(relative, { missing: false });
    if (stat.ino !== after.ino || stat.dev !== after.dev || stat.size !== after.size || stat.mtimeMs !== after.mtimeMs) error('DRIFT');
    return { hash: hash(text), dev: stat.dev, ino: stat.ino, mode: stat.mode & 0o777, size: stat.size, mtimeMs: stat.mtimeMs };
  }
  statePath(name) { return `${STATE}/${name}`; }
  load(name) {
    const relative = this.statePath(name);
    const stat = this.safe(relative);
    if (!stat) return null;
    if (stat.size > MAX_FILE_BYTES) error('RECOVERY_REQUIRED');
    const expected = this.snapshot(relative);
    const text = read(path.join(this.root, relative));
    if (hash(text) !== expected.hash || !same(expected, this.snapshot(relative))) error('DRIFT');
    return parse(text);
  }
  ensureDir(relative) {
    const segments = relative.split('/');
    let accumulated = '';
    for (const segment of segments) {
      accumulated = accumulated ? accumulated + '/' + segment : segment;
      if (!this.safe(accumulated, { directory: true })) {
        fs.mkdirSync(path.join(this.root, accumulated), { mode: 0o700 });
        this.safe(accumulated, { missing: false, directory: true });
      }
    }
  }
  syncDir(relative) {
    const fd = fs.openSync(path.join(this.root, relative || '.'), fs.constants.O_RDONLY);
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  atomic(relative, text, mode = 0o600, expected = this.snapshot(relative)) {
    if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) error('BLOCKED');
    const parent = path.dirname(relative);
    if (parent !== '.') this.ensureDir(parent);
    this.safe(relative);
    if (!same(expected, this.snapshot(relative))) error('DRIFT');
    const parentBefore = this.safe(parent === '.' ? '' : parent, { missing: false, directory: true });
    const temporary = `${relative}.omo-${crypto.randomBytes(12).toString('hex')}`;
    let fd;
    try {
      fd = fs.openSync(path.join(this.root, temporary), fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, mode);
      this.inject('write', relative);
      fs.writeFileSync(fd, text); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
      this.inject('rename', relative);
      this.safe(relative); this.safe(parent === '.' ? '' : parent, { missing: false, directory: true });
      const parentAfter = this.safe(parent === '.' ? '' : parent, { missing: false, directory: true });
      if (!same(expected, this.snapshot(relative)) || parentBefore.ino !== parentAfter.ino || parentBefore.dev !== parentAfter.dev) error('DRIFT');
      fs.renameSync(path.join(this.root, temporary), path.join(this.root, relative));
      this.inject('after-rename', relative);
      this.syncDir(parent);
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
      try { fs.unlinkSync(path.join(this.root, temporary)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
  remove(relative, expected = this.snapshot(relative)) {
    if (!same(expected, this.snapshot(relative))) error('DRIFT');
    if (!this.safe(relative)) return;
    fs.unlinkSync(path.join(this.root, relative)); this.syncDir(path.dirname(relative));
  }
  deadLock() {
    if (!this.safe(this.statePath('lock'))) return false;
    try {
      const owner = this.load('lock');
      if (!ownerValid(owner)) return false;
      process.kill(owner.pid, 0);
    } catch (e) { return e.code === 'ESRCH'; }
    return false;
  }
  withLock(fn, recoverDeadLock = false) {
    this.safe('', { missing: false, directory: true }); this.ensureDir(STATE);
    const lock = this.statePath('lock');
    this.safe(lock);
    if (recoverDeadLock && this.safe(lock)) {
      const snapshot = this.snapshot(lock);
      let owner;
      try { owner = parse(read(path.join(this.root, lock))); } catch { error('LOCKED'); }
      if (!ownerValid(owner)) error('LOCKED');
      try { process.kill(owner.pid, 0); error('LOCKED'); }
      catch (e) { if (e.code !== 'ESRCH') throw e; }
      if (!same(snapshot, this.snapshot(lock))) error('LOCKED');
      this.remove(lock, snapshot);
    }
    let fd;
    try { fd = fs.openSync(path.join(this.root, lock), fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, 0o600); }
    catch (e) { if (e.code === 'EEXIST') error('LOCKED'); throw e; }
    const stat = fs.fstatSync(fd);
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid })); fs.fsyncSync(fd);
      return fn();
    } finally {
      fs.closeSync(fd);
      const current = this.safe(lock);
      if (current?.ino === stat.ino && current?.dev === stat.dev) this.remove(lock);
    }
  }
}
