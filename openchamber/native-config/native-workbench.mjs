import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NativeFilesystem } from './native-filesystem.mjs';
import { NativeError, hash, parse } from './native-primitives.mjs';
import { loadPromptResources } from './prompt-resources.mjs';
import { compilePreset, importNativeSource, isNativeAgentMap, nativeAgentNames, validateSourceText } from './native-preset.mjs';
import { readBehaviorSettings, updateBehaviorSettings } from '../service/behavior-settings.mjs';

const fail = code => { throw new NativeError(code); };
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(value);
const digest = value => hash(JSON.stringify(value) ?? 'undefined');
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const BEHAVIOR_KEYS = ['claudeGuardEnabled', 'vibeguardEnabled', 'staleReasoningEnabled'];
const settingsValid = value => (exact(value, ['allowGlobalWrites', 'claudeGuardEnabled']) || exact(value, ['allowGlobalWrites', ...BEHAVIOR_KEYS])) &&
  Object.values(value).every(item => typeof item === 'boolean');
const projectSettings = value => ({ allowGlobalWrites: value.allowGlobalWrites, claudeGuardEnabled: value.claudeGuardEnabled,
  vibeguardEnabled: value.vibeguardEnabled ?? false, staleReasoningEnabled: value.staleReasoningEnabled ?? false });
const effects = settings => Object.fromEntries(BEHAVIOR_KEYS.map(key => [key, settings[key]]));
const effectsValid = value => exact(value, BEHAVIOR_KEYS) && Object.values(value).every(item => typeof item === 'boolean');
// Publication is gated by machine checks the service runs itself. The client
// shows their results read-only and never echoes an attestation back, so a
// preview record from another authorization format is refused before the WAL.
const PREVIEW_FORMAT = 8;
const CHECKS = ['sourceValidated', 'candidateCompiled', 'targetBound', 'promptAssetsChecked', 'behaviorReadable', 'recoveryClear', 'writeSwitch'];
const CHECK_BLOCKER = { recoveryClear: 'RECOVERY_REQUIRED', writeSwitch: 'READ_ONLY' };
const OPERATION_FILE = /^operation-[A-Za-z0-9_-]+\.json$/;
// Call only after the throwing steps (target, behavior, compile, assets) all
// succeeded, so every `passed` below is a result the service really produced.
const checks = (settings, unresolved) => CHECKS.map(code => ({ code,
  status: code === 'recoveryClear' && unresolved || code === 'writeSwitch' && !settings.allowGlobalWrites ? 'failed' : 'passed' }));
// What the service cannot prove from here stays a reminder: never reported as
// verified, and never a reason to demand a human attestation.
const warnings = (settings, behavior) => [
  { code: 'RUNTIME_BINDING_UNVERIFIED', message: '服务端无法验证运行中的 OpenCode 实例是否绑定当前目录；写入后需手动重载。' },
  { code: 'WORK_PAUSED_UNVERIFIED', message: '服务端无法验证其他配置修改是否已暂停；请确认没有其他进程正在修改目标文件。' },
  { code: 'MANUAL_RELOAD_REQUIRED', message: '写入不会热生效：手动重载后运行态才使用新配置。' },
  ...(settings.claudeGuardEnabled === behavior.claudeGuardEnabled ? [] : [{ code: settings.claudeGuardEnabled ? 'GUARD_ENABLE' : 'GUARD_DISABLE',
    message: settings.claudeGuardEnabled ? '本次发布会启用 Claude 外部代理护栏（独立的本地行为设置，不改原生配置）。' : '本次发布会关闭 Claude 外部代理护栏（独立的本地行为设置，不改原生配置）。' }]),
  ...['vibeguardEnabled', 'staleReasoningEnabled'].filter(key => settings[key] !== behavior[key]).map(key => ({
    code: `${key === 'vibeguardEnabled' ? 'VIBEGUARD' : 'STALE_REASONING'}_${settings[key] ? 'ENABLE' : 'DISABLE'}`,
    message: `本次发布会${settings[key] ? '启用' : '关闭'} ${key === 'vibeguardEnabled' ? 'Vibeguard' : 'Stale Reasoning'}；发布后需重新加载，运行态未确认。` })),
];
const guardChanges = (settings, behavior) => BEHAVIOR_KEYS.filter(key => settings[key] !== behavior[key]).map(key =>
  ({ keys: ['@metadata', key], kind: 'changed', before: behavior[key], after: settings[key] }));
const clone = value => structuredClone(value);
const privateText = text => {
  if (typeof text !== 'string') fail('INVALID_REQUEST');
  if (Buffer.byteLength(text) > 50000) fail('NATIVE_TEXT_TOO_LARGE');
  return text;
};
// Read-only prompt view of 3.0.8 normalizePreset/mergeAgentOverrides. Model
// inheritance is deliberately irrelevant here; no native input is rewritten.
function effectivePrompts(config) {
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const aliases = { explore: 'explorer', librarian: 'explorer', 'frontend-ui-ux-engineer': 'designer' };
  const merge = (base, override) => {
    const result = { ...base };
    for (const [name, entry] of Object.entries(override ?? {})) {
      if (!object(entry)) continue;
      result[name] = { ...result[name] };
      for (const key of ['prompt', 'appendPrompt']) if (Object.hasOwn(entry, key)) result[name][key] = entry[key];
    }
    return result;
  };
  const canonical = entries => {
    let result = {};
    for (const [name, entry] of Object.entries(entries)) result = merge(result, { [aliases[name] ?? name]: entry });
    // Explicit canonical names beat their aliases independent of insertion order.
    for (const name of Object.keys(entries)) if (aliases[name] && Object.hasOwn(entries, aliases[name]))
      result = merge(result, { [aliases[name]]: entries[aliases[name]] });
    return result;
  };
  const chain = [], seen = new Set();
  let name = config.preset;
  while (name) {
    if (typeof name !== 'string' || seen.has(name) || !Object.hasOwn(config.presets ?? {}, name)) fail('PERSONAL_CONTENT_BLOCKED');
    seen.add(name);
    const preset = config.presets[name];
    if (!object(preset)) fail('PERSONAL_CONTENT_BLOCKED');
    const flat = Object.fromEntries(Object.entries(preset).filter(([key]) => !['agents', 'extends', 'marketplace'].includes(key)));
    // Structured native agent dictionaries have record entries. Other flat
    // agent-shaped `agents` declarations cannot define a managed prompt here.
    const nested = isNativeAgentMap(preset.agents) ? preset.agents : {};
    chain.push(canonical(merge(flat, nested)));
    name = typeof preset.extends === 'string' ? preset.extends : undefined;
  }
  let result = {};
  for (const entries of chain.reverse()) result = merge(result, entries);
  return merge(result, canonical(config.agents ?? {}));
}
function diff(before, after, keys = []) {
  if (digest(before) === digest(after)) return [];
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (object(before) && object(after)) return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .flatMap(key => diff(before[key], after[key], [...keys, key]));
  return [{ keys, kind: before === undefined ? 'added' : after === undefined ? 'deleted' : 'changed',
    before: before ?? null, after: after ?? null }];
}

// Private raw native drafts have one publication chain. Legacy drafts stay untouched.
export class NativeWorkbench {
  constructor({ root, directory, now = Date.now }) {
    this.root = path.resolve(root); this.directory = path.join(directory, 'native-v1'); this.now = now;
    this.native = new NativeFilesystem(this.root);
    this.disk = new NativeFilesystem(this.directory);
    this.promptResources = loadPromptResources();
    this.promptPaths = this.promptResources.prompts.map(prompt => prompt.path);
    this.disk.safe('', { directory: true });
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    this.disk.safe('', { directory: true, missing: false });
    if (fs.statSync(this.directory).mode & 0o077) fail('UNSAFE_PATH');
    this.legacyAvailable = fs.existsSync(path.join(directory, 'workbench-state.json'));
    this.defaultText = fs.readFileSync(new URL('./defaults/oh-my-opencode-slim.json', import.meta.url), 'utf8');
    validateSourceText(this.defaultText);
    this.disk.withLock(() => {
      this.recoverSave();
      if (!this.disk.safe('metadata.json')) {
        if (this.disk.safe('native-draft.json')) fail('RECOVERY_REQUIRED');
        this.commit(this.defaultText, { format: 1, revision: 0, hash: hash(this.defaultText),
          settings: projectSettings({ allowGlobalWrites: false, claudeGuardEnabled: false }), mutations: [], published: null }, null);
      }
      this.readState();
    }, true);
  }
  read(name) {
    if (!this.disk.safe(name)) return null;
    const file = path.join(this.directory, name);
    if (fs.statSync(file).mode & 0o077) fail('UNSAFE_PATH');
    if (fs.statSync(file).size > 1048576) fail('RECOVERY_REQUIRED');
    try { return parse(fs.readFileSync(file, 'utf8')); } catch { fail('RECOVERY_REQUIRED'); }
  }
  load(name) { return this.read(name); }
  put(name, value) { this.disk.atomic(name, JSON.stringify(value)); }
  metadata(meta) {
    if (!exact(meta, ['format', 'revision', 'hash', 'settings', 'mutations', 'published']) || meta.format !== 1 ||
      !Number.isSafeInteger(meta.revision) || meta.revision < 0 || !/^[a-f0-9]{64}$/.test(meta.hash) ||
      !settingsValid(meta.settings) || !Array.isArray(meta.mutations) || meta.mutations.length > 4096 ||
      meta.mutations.some(m => !exact(m, ['id', 'hash', 'revision']) || !id(m.id) ||
        !/^[a-f0-9]{64}$/.test(m.hash) || !Number.isSafeInteger(m.revision) || m.revision < 1 || m.revision > meta.revision)) fail('RECOVERY_REQUIRED');
    if (new Set(meta.mutations.map(m => m.id)).size !== meta.mutations.length) fail('RECOVERY_REQUIRED');
    if (meta.published !== null && (!exact(meta.published, ['operationId', 'revision', 'nativeHash']) ||
      !id(meta.published.operationId) || !Number.isSafeInteger(meta.published.revision) || meta.published.revision < 0 || meta.published.revision > meta.revision ||
      !/^[a-f0-9]{64}$/.test(meta.published.nativeHash))) fail('RECOVERY_REQUIRED');
    return meta;
  }
  recoverSave() {
    const pending = this.read('pending-save.json');
    if (!pending) return;
    if (!exact(pending, ['text', 'meta', 'beforeHash']) || typeof pending.text !== 'string') fail('RECOVERY_REQUIRED');
    privateText(pending.text); this.metadata(pending.meta);
    if (hash(pending.text) !== pending.meta.hash) fail('RECOVERY_REQUIRED');
    const current = this.disk.safe('native-draft.json') ? hash(fs.readFileSync(path.join(this.directory, 'native-draft.json'), 'utf8')) : null;
    if (![pending.beforeHash, pending.meta.hash].includes(current)) fail('RECOVERY_REQUIRED');
    const old = this.read('metadata.json');
    if (old && ![pending.beforeHash, pending.meta.hash].includes(this.metadata(old).hash)) fail('RECOVERY_REQUIRED');
    this.disk.atomic('native-draft.json', pending.text);
    this.put('metadata.json', pending.meta);
    fs.unlinkSync(path.join(this.directory, 'pending-save.json'));
  }
  commit(text, meta, beforeHash) {
    this.put('pending-save.json', { text, meta, beforeHash });
    this.recoverSave();
  }
  readState() {
    this.recoverSave();
    const meta = this.metadata(this.read('metadata.json'));
    this.disk.safe('native-draft.json', { missing: false });
    if (fs.statSync(path.join(this.directory, 'native-draft.json')).mode & 0o077) fail('UNSAFE_PATH');
    if (fs.statSync(path.join(this.directory, 'native-draft.json')).size > 50000) fail('RECOVERY_REQUIRED');
    const text = fs.readFileSync(path.join(this.directory, 'native-draft.json'), 'utf8');
    if (hash(text) !== meta.hash) fail('RECOVERY_REQUIRED');
    privateText(text);
    return { meta, text };
  }
  target() {
    this.native.safe('', { directory: true, missing: false });
    if (this.native.safe('.omo-coworkers/journal.json') || this.native.safe('.omo-coworkers/manager-journal.json')) fail('LEGACY_RECOVERY_REQUIRED');
    // JSONC is OMO's effective precedence. Never publish into an ignored JSON file.
    const relative = this.native.safe('oh-my-opencode-slim.jsonc') ? 'oh-my-opencode-slim.jsonc' :
      this.native.safe('oh-my-opencode-slim.json') ? 'oh-my-opencode-slim.json' : 'oh-my-opencode-slim.jsonc';
    const snapshot = this.native.snapshot(relative);
    const text = snapshot ? fs.readFileSync(path.join(this.root, relative), 'utf8') : '{}';
    if (Buffer.byteLength(text) > 50000) fail('TOO_LARGE');
    if (snapshot && hash(text) !== snapshot.hash || digest(snapshot) !== digest(this.native.snapshot(relative))) fail('CONFLICT');
    const stat = fs.statSync(this.root);
    return { relative, path: path.join(this.root, relative), snapshot, text,
      rootId: digest([this.root, stat.dev, stat.ino]),
      targetId: digest([path.join(this.root, relative), stat.dev, stat.ino, snapshot?.dev ?? null, snapshot?.ino ?? null]) };
  }
  assets(text) {
    const config = parse(text), assets = [], prompts = effectivePrompts(config);
    for (const source of this.promptResources.prompts) {
      const current = this.native.snapshot(source.path), name = path.basename(source.path, '.md');
      if (current && current.hash !== hash(source.text)) fail('PERSONAL_CONTENT_BLOCKED');
      const opposite = name.endsWith('_append') ? name.slice(0, -7) : `${name}_append`;
      const append = name.endsWith('_append'), role = prompts[name.replace(/_append$/, '')];
      if (role?.prompt !== undefined && (append || role.prompt !== source.text)) fail('PERSONAL_CONTENT_BLOCKED');
      if (role?.appendPrompt !== undefined && (!append || role.appendPrompt !== source.text)) fail('PERSONAL_CONTENT_BLOCKED');
      if (this.native.safe(`oh-my-opencode-slim/${opposite}.md`)) fail('PERSONAL_CONTENT_BLOCKED');
      if (typeof config.preset === 'string') {
        if (!/^[A-Za-z0-9_.-]{1,128}$/.test(config.preset) || ['.', '..'].includes(config.preset)) fail('PERSONAL_CONTENT_BLOCKED');
        const scoped = this.native.snapshot(`oh-my-opencode-slim/${config.preset}/${name}.md`);
        if (scoped && scoped.hash !== hash(source.text) || this.native.safe(`oh-my-opencode-slim/${config.preset}/${opposite}.md`)) fail('PERSONAL_CONTENT_BLOCKED');
      }
      assets.push({ path: source.path, hash: hash(source.text), beforeHash: current?.hash ?? null });
    }
    return assets;
  }
  snapshot() {
    return this.disk.withLock(() => {
      const { meta, text } = this.readState();
      let target = null, blockers = [], targetAgentNames = null;
      try {
        const t = this.target(); target = { path: t.path, targetId: t.targetId };
        try { targetAgentNames = nativeAgentNames(t.text); } catch { /* Metadata failure preserves target capabilities. */ }
      } catch { blockers = ['UNSAFE_OR_UNAVAILABLE_TARGET']; }
      return { ok: true, apiVersion: 5, revision: meta.revision, draft: { text, hash: meta.hash }, settings: projectSettings(meta.settings),
        defaults: { text: this.defaultText, hash: hash(this.defaultText) }, legacyAvailable: this.legacyAvailable,
        published: clone(meta.published), writeTarget: target, blockers, targetAgentNames,
        capabilities: { publish: Boolean(target), hotApply: false, nativeImport: true, restore: false } };
    }, true);
  }
  saveLocked(body, requestHash = digest(body)) {
    if (!exact(body, ['expectedRevision', 'mutationId', 'text', 'settings']) || !Number.isSafeInteger(body.expectedRevision) ||
      !id(body.mutationId) || !settingsValid(body.settings)) fail('INVALID_REQUEST');
    if (Buffer.byteLength(JSON.stringify(body)) > 63000) fail('TOO_LARGE');
    privateText(body.text);
    const { meta } = this.readState(), prior = meta.mutations.find(m => m.id === body.mutationId);
    if (prior) { if (prior.hash !== requestHash) fail('MUTATION_MISMATCH'); return { ok: true, revision: prior.revision, replayed: true }; }
    if (body.expectedRevision !== meta.revision) fail('STALE_REVISION');
    if (meta.mutations.length >= 4096) fail('CAPACITY');
    const next = { ...meta, revision: meta.revision + 1, hash: hash(body.text), settings: projectSettings({ ...meta.settings, ...body.settings }),
      mutations: [...meta.mutations, { id: body.mutationId, hash: requestHash, revision: meta.revision + 1 }] };
    this.commit(body.text, next, meta.hash);
    return { ok: true, revision: next.revision, draft: { text: body.text, hash: next.hash }, settings: clone(next.settings) };
  }
  save(body) { return this.disk.withLock(() => this.saveLocked(body), true); }
  replace(body, kind) {
    if (!exact(body, ['expectedRevision', 'mutationId', 'confirm']) || body.confirm !== true || !id(body.mutationId)) fail('INVALID_REQUEST');
    return this.disk.withLock(() => {
      const { meta } = this.readState(), requestHash = digest({ kind, ...body }), prior = meta.mutations.find(m => m.id === body.mutationId);
      if (prior) { if (prior.hash !== requestHash) fail('MUTATION_MISMATCH'); return { ok: true, revision: prior.revision, replayed: true }; }
      return this.saveLocked({ expectedRevision: body.expectedRevision, mutationId: body.mutationId,
        text: kind === 'defaults' ? this.defaultText : importNativeSource(this.target().text), settings: meta.settings }, requestHash);
    }, true);
  }
  importNative(body) { return this.replace(body, 'native'); }
  resetDefaults(body) { return this.replace(body, 'defaults'); }
  // Caller holds the state lock; operation records are written under it too.
  unresolvedOperations() {
    return fs.readdirSync(this.directory).filter(name => OPERATION_FILE.test(name))
      .some(name => ['pending', 'unknown'].includes(this.read(name)?.state));
  }
  preview(body) {
    if (!exact(body, ['revision', 'mode']) || body.mode !== 'publish') fail('INVALID_REQUEST');
    return this.disk.withLock(() => {
      const { meta, text } = this.readState(); if (meta.revision !== body.revision) fail('STALE_REVISION');
      // Project legacy private settings without rewriting their stored metadata.
      meta.settings = projectSettings(meta.settings);
      const target = this.target(), behavior = readBehaviorSettings({ root: this.root });
      if (behavior.source === 'blocked') fail('UNSAFE_PATH');
      const candidate = compilePreset(text, target.text);
      const changes = [...diff(candidate.before, candidate.config), ...guardChanges(meta.settings, behavior)], assets = this.assets(candidate.text);
      const results = checks(meta.settings, this.unresolvedOperations());
      const p = { format: PREVIEW_FORMAT, previewId: crypto.randomUUID(), revision: meta.revision, text, sourceHash: hash(text),
        candidateHash: hash(candidate.text), diffDigest: digest({ changes, assets, candidateHash: hash(candidate.text), settings: meta.settings }),
        assets, settings: meta.settings, requiredConfirmations: [], checks: results, warnings: warnings(meta.settings, behavior),
        target: { path: target.path, relative: target.relative, targetId: target.targetId, rootId: target.rootId, snapshot: target.snapshot },
        beforeHash: hash(target.text), behaviorRevision: behavior.revision, expiresAt: this.now() + 86400000 };
      this.put('preview.json', p);
      const { text: source, target: bound, beforeHash, behaviorRevision, settings, format, ...visible } = p;
      return { ok: true, mode: 'publish', ...visible, changes, writeTarget: { path: bound.path, targetId: bound.targetId },
        blockers: [...new Set(results.filter(item => item.status === 'failed').map(item => CHECK_BLOCKER[item.code]))] };
    }, true);
  }
  operation(body) {
    if (!exact(body, ['operationId', 'previewId', 'revision', 'diffDigest', 'targetId', 'confirmations']) ||
      !id(body.operationId) || !id(body.previewId) || !Array.isArray(body.confirmations) || body.confirmations.some(v => typeof v !== 'string')) fail('INVALID_REQUEST');
    return this.disk.withLock(() => {
      const prior = this.read(`operation-${body.operationId}.json`), requestHash = digest(body);
      if (prior) { if (prior.requestHash !== requestHash) fail('OPERATION_MISMATCH'); return this.statusLocked(body.operationId); }
      const { meta } = this.readState(); if (!meta.settings.allowGlobalWrites) fail('READ_ONLY');
      const records = fs.readdirSync(this.directory).filter(name => OPERATION_FILE.test(name));
      if (records.length >= 128) fail('CAPACITY');
      if (records.some(name => ['pending', 'unknown'].includes(this.read(name)?.state))) fail('RECOVERY_REQUIRED');
      const p = this.read('preview.json');
      if (!exact(p, ['format', 'previewId', 'revision', 'text', 'sourceHash', 'candidateHash', 'diffDigest', 'assets', 'settings',
        'requiredConfirmations', 'checks', 'warnings', 'target', 'beforeHash', 'behaviorRevision', 'expiresAt']) ||
        !settingsValid(p.settings) || !effectsValid(effects(p.settings)) || !Number.isSafeInteger(p.revision) || p.revision < 0 || p.revision > meta.revision ||
        !Number.isSafeInteger(p.expiresAt) || typeof p.text !== 'string' ||
        !exact(p.target, ['path', 'relative', 'targetId', 'rootId', 'snapshot']) ||
        !Array.isArray(p.requiredConfirmations) || p.requiredConfirmations.length !== 0 ||
        !Array.isArray(p.checks) || p.checks.some(item => !exact(item, ['code', 'status']) || !CHECKS.includes(item.code) || !['passed', 'failed'].includes(item.status)) ||
        !Array.isArray(p.warnings) || p.warnings.some(item => !exact(item, ['code', 'message']) || typeof item.code !== 'string' || typeof item.message !== 'string') ||
        // A preview that lists a failed check is never publishable, whatever the draft settings
        // are now: the checks are recomputed below from the preview's own settings, so a failed
        // write switch would otherwise agree with itself once the switch had been turned on.
        p.checks.some(item => item.status === 'failed') ||
        p.format !== PREVIEW_FORMAT || p.previewId !== body.previewId || p.revision !== body.revision ||
        p.diffDigest !== body.diffDigest || p.expiresAt < this.now() || hash(p.text) !== p.sourceHash) fail('STALE_PREVIEW');
      validateSourceText(p.text);
      // Any echoed attestation means a client built for another authorization
      // format; it is refused here, before anything is journaled.
      if (p.target.targetId !== body.targetId || digest([...new Set(body.confirmations)].sort()) !== digest([...p.requiredConfirmations].sort())) fail('CONFIRMATION_REQUIRED');
      return this.native.withLock(() => {
        const target = this.target(), behavior = readBehaviorSettings({ root: this.root });
        if (behavior.source === 'blocked') fail('UNSAFE_PATH');
        if (target.targetId !== p.target.targetId || target.path !== p.target.path || digest(target.snapshot) !== digest(p.target.snapshot) || hash(target.text) !== p.beforeHash ||
          behavior.revision !== p.behaviorRevision) fail('CONFLICT');
        const candidate = compilePreset(p.text, target.text);
        const assets = this.assets(candidate.text), changes = [...diff(candidate.before, candidate.config), ...guardChanges(p.settings, behavior)];
        // The same machine checks run again under the target lock, right before the WAL.
        const results = checks(p.settings, this.unresolvedOperations());
        if (hash(candidate.text) !== p.candidateHash || digest(assets) !== digest(p.assets) ||
          digest({ changes, assets, candidateHash: hash(candidate.text), settings: p.settings }) !== p.diffDigest ||
          digest(results) !== digest(p.checks) || digest(warnings(p.settings, behavior)) !== digest(p.warnings)) fail('STALE_PREVIEW');
        const op = { format: 6, operationId: body.operationId, requestHash, revision: p.revision,
          state: 'pending', code: null, nativeHash: p.candidateHash, beforeHash: p.beforeHash,
          path: target.path, relative: target.relative, targetId: target.targetId, rootId: target.rootId, assets,
          guard: p.settings.claudeGuardEnabled, effects: effects(p.settings) };
        this.put(`operation-${op.operationId}.json`, op);
        try {
          for (const asset of assets) if (asset.beforeHash === null) {
            const source = this.promptResources.prompts.find(item => item.path === asset.path);
            if (!source || hash(source.text) !== asset.hash) fail('PAYLOAD_CHANGED');
            this.native.atomic(asset.path, source.text, 0o600, null);
          }
          this.native.atomic(target.relative, candidate.text, target.snapshot?.mode ?? 0o600, target.snapshot);
          // The draft switch is the explicit setting and the preview listed the
          // change; publishing it is the deliberate intent the behavior API needs.
          if (BEHAVIOR_KEYS.some(key => behavior[key] !== op.effects[key])) updateBehaviorSettings({ root: this.root,
            revision: behavior.revision, ...op.effects, confirmEnable: op.guard });
          return this.statusLocked(op.operationId);
        } catch { op.state = 'unknown'; op.code = 'RECOVERY_REQUIRED'; this.put(`operation-${op.operationId}.json`, op); return this.publicOperation(op); }
      }, true);
    }, true);
  }
  publicOperation(op) { return { ok: true, operation: { operationId: op.operationId, revision: op.revision,
    state: op.state, runtime: 'pending', code: op.code } }; }
  statusLocked(operationId) {
    const op = this.read(`operation-${operationId}.json`); if (!op) fail('NOT_FOUND');
    const legacy = op.format === 5;
    if (!exact(op, ['format', 'operationId', 'requestHash', 'revision', 'state', 'code', 'nativeHash', 'beforeHash',
      'path', 'relative', 'targetId', 'rootId', 'assets', 'guard', ...(legacy ? [] : ['effects'])]) || ![5, 6].includes(op.format) || op.operationId !== operationId ||
      (!legacy && (!effectsValid(op.effects) || op.guard !== op.effects.claudeGuardEnabled)) ||
      !id(operationId) || !Number.isSafeInteger(op.revision) || op.revision < 0 ||
      !['pending', 'unknown', 'applied', 'conflict'].includes(op.state) ||
      ![null, 'CONFLICT', 'RECOVERY_REQUIRED'].includes(op.code) || typeof op.guard !== 'boolean' ||
      !['oh-my-opencode-slim.json', 'oh-my-opencode-slim.jsonc'].includes(op.relative) || op.path !== path.join(this.root, op.relative) ||
      ![op.nativeHash, op.beforeHash, op.requestHash, op.targetId, op.rootId].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)) ||
      !Array.isArray(op.assets) || op.assets.length !== this.promptResources.prompts.length ||
      new Set(op.assets.map(asset => asset.path)).size !== op.assets.length || op.assets.some(asset =>
        !exact(asset, ['path', 'hash', 'beforeHash']) || !this.promptPaths.includes(asset.path) ||
        !/^[a-f0-9]{64}$/.test(asset.hash) || ![null, asset.hash].includes(asset.beforeHash))) fail('RECOVERY_REQUIRED');
    if (['pending', 'unknown'].includes(op.state)) {
      const target = this.target(), behavior = readBehaviorSettings({ root: this.root });
      const actual = hash(target.text);
      if (target.path !== op.path || target.rootId !== op.rootId || ![op.beforeHash, op.nativeHash].includes(actual)) { op.state = 'conflict'; op.code = 'CONFLICT'; }
      else if (target.snapshot && target.snapshot.hash === op.nativeHash && actual === op.nativeHash &&
        op.assets.every(asset => this.native.snapshot(asset.path)?.hash === asset.hash) &&
        // Legacy journals promise only native/assets/Claude. Observing those original effects
        // does not attest to, or replay writes for, the newer independent flags.
        behavior.source !== 'blocked' && (legacy ? behavior.claudeGuardEnabled === op.guard : BEHAVIOR_KEYS.every(key => behavior[key] === op.effects[key]))) {
        op.state = 'applied'; op.code = null;
      } else { op.state = 'unknown'; op.code = 'RECOVERY_REQUIRED'; }
      this.put(`operation-${operationId}.json`, op);
    }
    if (op.state === 'applied') {
      const { meta, text } = this.readState();
      if (!meta.published || meta.published.revision <= op.revision) {
        const published = { operationId, revision: op.revision, nativeHash: op.nativeHash };
        if (digest(meta.published) !== digest(published)) this.commit(text, { ...meta, published }, meta.hash);
      }
    }
    return this.publicOperation(op);
  }
  status(operationId) { if (!id(operationId)) fail('INVALID_REQUEST'); return this.disk.withLock(() => this.statusLocked(operationId), true); }
}
