import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NativeFilesystem } from './native-filesystem.mjs';
import { NativeError, hash, parse } from './native-primitives.mjs';
import { loadPromptResources } from './prompt-resources.mjs';
import { compilePreset, isNativeAgentMap, nativeAgentNames, validateSourceText, mergePresetRootAgents } from './native-preset.mjs';
import { readBehaviorSettings, updateBehaviorSettings } from '../service/behavior-settings.mjs';
import { projectGlobal, projectPresetBase, rootOverlay, mergeLayers, applyOverrides, effectiveText, validProvenance, validatedOverrides } from './native-layers.mjs';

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
const PREVIEW_FORMAT = 10;
const CHECKS = ['sourceValidated', 'candidateCompiled', 'targetBound', 'promptAssetsChecked', 'behaviorReadable', 'recoveryClear', 'writeSwitch'];
const CHECK_BLOCKER = { recoveryClear: 'RECOVERY_REQUIRED', writeSwitch: 'READ_ONLY' };
const OPERATION_FILE = /^operation-[A-Za-z0-9_-]+\.json$/;
// Call only after the throwing steps (target, behavior, compile, assets) all
// succeeded, so every `passed` below is a result the service really produced.
const checks = (settings, unresolved) => CHECKS.map(code => ({ code,
  status: code === 'recoveryClear' && unresolved || code === 'writeSwitch' && !settings.allowGlobalWrites ? 'failed' : 'passed' }));
// What the service cannot prove from here stays a reminder: never reported as
// verified, and never a reason to demand a human attestation.
const warnings = (settings, behavior, targetText, assets = []) => [
  ...assets.filter(asset => asset.beforeHash !== null && asset.beforeHash !== asset.hash).map(asset => ({
    code: 'OFFICIAL_PROMPT_OVERWRITE', message: `发布会覆盖官方提示资源 ${asset.path} 的现有内容。` })),
  ...(Object.keys(parse(targetText).agents ?? {}).length ? [{ code: 'ROOT_AGENT_OVERRIDES',
    message: '根级角色配置参与合并并优先生效；普通角色仅更新 preset，根级 agents 保持不变，根级覆盖的草稿值可能不影响运行态。权限与技能为合并声明，最终技能和模型还取决于运行上下文。' }] : []),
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
  if (object(before) && object(after) && keys.at(-1) !== 'permission') return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .flatMap(key => diff(before[key], after[key], [...keys, key]));
  return [{ keys, kind: before === undefined ? 'added' : after === undefined ? 'deleted' : 'changed',
    before: before ?? null, after: after ?? null }];
}
function publicChanges(changes, sourceText) {
  const source = parse(sourceText);
  const mask = (value, allowed) => {
    if (value === null || value === undefined) return value;
    if (allowed === undefined) return { redacted: true, hash: digest(value) };
    if (typeof value === 'object' && !Array.isArray(value)) return Object.fromEntries(Object.entries(value)
      .map(([key, child]) => [key, mask(child, allowed?.[key])]));
    return value;
  };
  const allowed = { ...source, presets: { 'omo-coworkers': { agents: source.agents } }, preset: 'omo-coworkers',
    '@metadata': Object.fromEntries(BEHAVIOR_KEYS.map(key => [key, true])) };
  return changes.map(change => {
    let value = allowed;
    for (const key of change.keys) value = value?.[key];
    return { ...change, before: mask(change.before, value), after: mask(change.after, value) };
  });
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
          settings: projectSettings({ allowGlobalWrites: false, claudeGuardEnabled: false }), mutations: [], published: null,
          provenance: { version: 1, nativeOverrides: [], behaviorOverrides: {}, invalid: false } }, null);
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
    if (!exact(meta, ['format', 'revision', 'hash', 'settings', 'mutations', 'published', ...(Object.hasOwn(meta ?? {}, 'provenance') ? ['provenance'] : [])]) || meta.format !== 1 ||
      Object.hasOwn(meta, 'provenance') && !validProvenance(meta.provenance) ||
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
      const blocked = field => { throw Object.assign(new NativeError('PERSONAL_CONTENT_BLOCKED'), {
        resource: source.path, ...(field ? { field: `agents.${name.replace(/_append$/, '')}.${field}` } : {}) }); };
      const opposite = name.endsWith('_append') ? name.slice(0, -7) : `${name}_append`;
      const append = name.endsWith('_append'), role = prompts[name.replace(/_append$/, '')];
      if (role?.prompt !== undefined && (append || role.prompt !== source.text)) blocked('prompt');
      if (role?.appendPrompt !== undefined && (!append || role.appendPrompt !== source.text)) blocked('appendPrompt');
      if (this.native.safe(`oh-my-opencode-slim/${opposite}.md`)) blocked();
      if (typeof config.preset === 'string') {
        if (!/^[A-Za-z0-9_.-]{1,128}$/.test(config.preset) || ['.', '..'].includes(config.preset)) blocked();
        const scoped = this.native.snapshot(`oh-my-opencode-slim/${config.preset}/${name}.md`);
        if (scoped && scoped.hash !== hash(source.text) || this.native.safe(`oh-my-opencode-slim/${config.preset}/${opposite}.md`)) blocked();
      }
      assets.push({ path: source.path, hash: hash(source.text), beforeHash: current?.hash ?? null });
    }
    return assets;
  }
  layerState(meta, text, baseline = null) {
    // Receipts resolve against the validated lower layer. A postcommit refresh
    // could pair old editor memory with a new token and invent explicit intent
    // on the next autosave; snapshot is the explicit refresh boundary.
    const behavior = baseline?.behavior ?? readBehaviorSettings({ root: this.root });
    let global = baseline?.layers.global.config ?? {}, available = baseline?.layers.global.available ?? true,
      target = baseline?.target ?? null, blocker = baseline?.blocker ?? null;
    if (!baseline) try {
      target = this.target(); global = projectGlobal(target.text, parse(this.defaultText));
      if (behavior.source === 'blocked') fail('UNSAFE_PATH');
    } catch (error) { available = false; blocker = error.code ?? 'GLOBAL_UNAVAILABLE'; }
    const presetBase = baseline?.layers.presetBase ?? { config: available ? projectPresetBase(target.text, parse(this.defaultText)) : {} };
    const overlay = baseline?.layers.rootOverlay ?? (available ? rootOverlay(target.text, parse(this.defaultText)) : { agents: {}, readonly: [], resolution: 'combined-declarations' });
    const lower = baseline?.lower ?? mergeLayers(parse(this.defaultText), presetBase.config);
    const provenance = meta.provenance ?? (meta.revision === 0 ? { version: 1, nativeOverrides: [], behaviorOverrides: {}, invalid: false } : null);
    const revision = baseline?.layers.revision ?? digest({ mergeContractVersion: 2, targetId: target?.targetId, targetHash: target ? hash(target.text) : null,
      defaultsHash: hash(this.defaultText), behaviorRevision: behavior.revision, behavior: effects(behavior), behaviorSource: behavior.source, available });
    const settings = { allowGlobalWrites: meta.settings.allowGlobalWrites, ...effects(behavior), ...(provenance?.behaviorOverrides ?? {}) };
    const resolved = provenance ? applyOverrides(lower, provenance.nativeOverrides) : null;
    return { text: provenance && !provenance.invalid ? effectiveText(text, resolved) : text, settings: provenance ? settings : projectSettings(meta.settings),
      provenance, lower, blocker, target, behavior, layers: { version: 1, mergeContractVersion: 2,
        presetBase, rootOverlay: overlay, effective: { config: { ...(resolved ?? lower),
          agents: mergePresetRootAgents((resolved ?? lower).agents ?? {}, overlay.agents) } },
        mode: provenance ? 'layered' : 'legacy-unresolved', revision,
        global: { available, config: global, behavior: effects(behavior) },
        draft: { nativeOverrides: clone(provenance?.nativeOverrides ?? []), behaviorOverrides: clone(provenance?.behaviorOverrides ?? {}) },
        lowerText: JSON.stringify(lower, null, 2) + '\n' } };
  }
  assertLayerToken(body, state) {
    if (body.layerRevision !== state.layers.revision) fail('LAYER_REVISION_STALE');
    if (!state.layers.global.available) fail('GLOBAL_UNAVAILABLE');
  }
  snapshot() {
    return this.disk.withLock(() => {
      const { meta, text } = this.readState();
      const layered = this.layerState(meta, text);
      let target = null, blockers = [], targetAgentNames = null;
      try {
        const t = this.target(); target = { path: t.path, targetId: t.targetId };
        try { targetAgentNames = nativeAgentNames(t.text); } catch { /* Metadata failure preserves target capabilities. */ }
      } catch { blockers = ['UNSAFE_OR_UNAVAILABLE_TARGET']; }
      if (!layered.layers.global.available) blockers.push(layered.blocker);
      return { ok: true, apiVersion: 5, revision: meta.revision, draft: { text: layered.text, hash: hash(layered.text) }, settings: layered.settings, layers: layered.layers,
        defaults: { text: this.defaultText, hash: hash(this.defaultText) }, legacyAvailable: this.legacyAvailable,
        published: clone(meta.published), writeTarget: target, blockers, targetAgentNames,
        capabilities: { publish: Boolean(target), hotApply: false, nativeImport: true, restore: false } };
    }, true);
  }
  saveLocked(body, requestHash = digest(body)) {
    if (!exact(body, ['expectedRevision', 'mutationId', 'text', 'settings', ...(Object.hasOwn(body ?? {}, 'layerRevision') ? ['layerRevision'] : [])]) || !Number.isSafeInteger(body.expectedRevision) ||
      !id(body.mutationId) || !settingsValid(body.settings)) fail('INVALID_REQUEST');
    if (Buffer.byteLength(JSON.stringify(body)) > 63000) fail('TOO_LARGE');
    privateText(body.text);
    const { meta, text: storedText } = this.readState(), prior = meta.mutations.find(m => m.id === body.mutationId);
    if (prior) { if (prior.hash !== requestHash) fail('MUTATION_MISMATCH'); return { ok: true, revision: prior.revision, replayed: true }; }
    if (body.expectedRevision !== meta.revision) fail('STALE_REVISION');
    if (meta.mutations.length >= 4096) fail('CAPACITY');
    const layered = this.layerState(meta, storedText);
    let provenance = layered.provenance;
    let savedText = body.text, savedSettings = projectSettings({ ...meta.settings, ...body.settings });
    if (provenance) {
      if (body.layerRevision !== layered.layers.revision) fail('LAYER_REVISION_STALE');
      provenance = clone(provenance);
      if (!layered.layers.global.available) {
        // Closing the private write gate must remain possible even when native
        // resolution fails. Do not infer edits against the fallback defaults or
        // accept unrelated source/behavior changes while the lower layer is unknown.
        if (body.settings.allowGlobalWrites !== false || ![storedText, layered.text].includes(body.text) ||
          BEHAVIOR_KEYS.some(key => body.settings[key] !== undefined && body.settings[key] !== layered.settings[key])) fail('GLOBAL_UNAVAILABLE');
        savedText = storedText;
        savedSettings = { ...projectSettings(meta.settings), allowGlobalWrites: false };
      } else {
        try {
          const next = validatedOverrides(layered.lower, body.text), requested = parse(body.text);
          const prefix = (left, right) => left.every((key, i) => right[i] === key);
          // Existing explicit shadow intent remains intent even if the new preset
          // baseline happens to equal it. An unchanged save must not erase it.
          for (const item of provenance.nativeOverrides) {
            const shadowed = layered.layers.rootOverlay.readonly.some(lock => prefix(lock.path, item.path) || prefix(item.path, lock.path));
            const value = item.path.reduce((parent, key) => parent?.[key], requested);
            if (shadowed && (item.omitted ? value === undefined : digest(value) === digest(item.value)) &&
              !next.some(other => prefix(other.path, item.path) || prefix(item.path, other.path))) next.push(item);
          }
          provenance.nativeOverrides = next; provenance.invalid = false;
        }
        catch { provenance.invalid = true; }
        const requestedSettings = { ...layered.settings, ...body.settings };
        provenance.behaviorOverrides = Object.fromEntries(BEHAVIOR_KEYS.filter(key =>
          requestedSettings[key] !== layered.layers.global.behavior[key]).map(key => [key, requestedSettings[key]]));
      }
    }
    const next = { ...meta, revision: meta.revision + 1, hash: hash(savedText), settings: savedSettings,
      ...(provenance ? { provenance } : {}),
      mutations: [...meta.mutations, { id: body.mutationId, hash: requestHash, revision: meta.revision + 1 }] };
    this.commit(savedText, next, meta.hash);
    const saved = this.layerState(next, savedText, layered);
    return { ok: true, revision: next.revision, draft: { text: saved.text, hash: hash(saved.text) }, settings: saved.settings, layers: saved.layers };
  }
  save(body) { return this.disk.withLock(() => this.saveLocked(body), true); }
  replace(body, kind) {
    if (!exact(body, ['expectedRevision', 'mutationId', 'confirm', ...(Object.hasOwn(body ?? {}, 'layerRevision') ? ['layerRevision'] : []),
      ...(kind === 'adopt' ? ['choice'] : [])]) || body.confirm !== true || !id(body.mutationId) || kind === 'adopt' && !['saved', 'global'].includes(body.choice)) fail('INVALID_REQUEST');
    return this.disk.withLock(() => {
      const { meta, text } = this.readState(), requestHash = digest({ kind, ...body }), prior = meta.mutations.find(m => m.id === body.mutationId);
      if (prior) { if (prior.hash !== requestHash) fail('MUTATION_MISMATCH'); return { ok: true, revision: prior.revision, replayed: true }; }
      if (body.expectedRevision !== meta.revision) fail('STALE_REVISION');
      const state = this.layerState(meta, text); this.assertLayerToken(body, state);
      if (kind === 'adopt' && state.provenance) fail('INVALID_REQUEST');
      const replacement = kind === 'defaults' ? this.defaultText : kind === 'adopt' && body.choice === 'saved' ? text : state.layers.lowerText;
      const nativeOverrides = validatedOverrides(state.lower, replacement);
      if (!state.provenance && !this.disk.safe('legacy-draft-backup.jsonc')) this.disk.atomic('legacy-draft-backup.jsonc', text);
      if (meta.mutations.length >= 4096) fail('CAPACITY');
      const settings = kind === 'adopt' ? body.choice === 'saved' ? projectSettings(meta.settings) :
        { allowGlobalWrites: meta.settings.allowGlobalWrites, ...state.layers.global.behavior } : state.settings;
      const provenance = { version: 1, nativeOverrides, invalid: false, behaviorOverrides: Object.fromEntries(BEHAVIOR_KEYS
        .filter(key => settings[key] !== state.layers.global.behavior[key]).map(key => [key, settings[key]])) };
      const next = { ...meta, provenance, settings, revision: meta.revision + 1, hash: hash(replacement),
        mutations: [...meta.mutations, { id: body.mutationId, hash: requestHash, revision: meta.revision + 1 }] };
      this.commit(replacement, next, meta.hash);
      const saved = this.layerState(next, replacement, state);
      return { ok: true, revision: next.revision, draft: { text: saved.text, hash: hash(saved.text) }, settings: saved.settings, layers: saved.layers };
    }, true);
  }
  importNative(body) { return this.replace(body, 'native'); }
  resetDefaults(body) { return this.replace(body, 'defaults'); }
  adoptLayers(body) { return this.replace(body, 'adopt'); }
  // Caller holds the state lock; operation records are written under it too.
  unresolvedOperations() {
    return fs.readdirSync(this.directory).filter(name => OPERATION_FILE.test(name))
      .some(name => ['pending', 'unknown'].includes(this.read(name)?.state));
  }
  preview(body) {
    if (!exact(body, ['revision', 'mode']) || body.mode !== 'publish') fail('INVALID_REQUEST');
    return this.disk.withLock(() => {
      const { meta, text: rawText } = this.readState(); if (meta.revision !== body.revision) fail('STALE_REVISION');
      const layered = this.layerState(meta, rawText);
      if (!layered.provenance) fail('LEGACY_LAYERS_UNRESOLVED');
      if (!layered.layers.global.available) fail(layered.blocker === 'LEGACY_RECOVERY_REQUIRED' ? layered.blocker : 'GLOBAL_UNAVAILABLE');
      const text = layered.text;
      // Project legacy private settings without rewriting their stored metadata.
      meta.settings = layered.settings;
      const { target, behavior } = layered;
      if (behavior.source === 'blocked') fail('UNSAFE_PATH');
      const candidate = compilePreset(text, target.text, { layered: true });
      const changes = [...diff(candidate.before, candidate.config), ...guardChanges(meta.settings, behavior)], assets = this.assets(candidate.text);
      const results = checks(meta.settings, this.unresolvedOperations());
      const p = { format: PREVIEW_FORMAT, previewId: crypto.randomUUID(), revision: meta.revision, text, sourceHash: hash(text),
        candidateHash: hash(candidate.text), diffDigest: digest({ changes, assets, candidateHash: hash(candidate.text), settings: meta.settings }),
        assets, settings: meta.settings, requiredConfirmations: [], checks: results, warnings: warnings(meta.settings, behavior, target.text, assets),
        target: { path: target.path, relative: target.relative, targetId: target.targetId, rootId: target.rootId, snapshot: target.snapshot },
        beforeHash: hash(target.text), behaviorRevision: behavior.revision, expiresAt: this.now() + 86400000 };
      if (this.layerState(meta, rawText).layers.revision !== layered.layers.revision) fail('LAYER_REVISION_STALE');
      this.put('preview.json', p);
      const { text: source, target: bound, beforeHash, behaviorRevision, settings, format, ...visible } = p;
      return { ok: true, mode: 'publish', ...visible, changes: publicChanges(changes, text), writeTarget: { path: bound.path, targetId: bound.targetId },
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
        const candidate = compilePreset(p.text, target.text, { layered: true });
        const assets = this.assets(candidate.text), changes = [...diff(candidate.before, candidate.config), ...guardChanges(p.settings, behavior)];
        // The same machine checks run again under the target lock, right before the WAL.
        const results = checks(p.settings, this.unresolvedOperations());
        if (hash(candidate.text) !== p.candidateHash || digest(assets) !== digest(p.assets) ||
          digest({ changes, assets, candidateHash: hash(candidate.text), settings: p.settings }) !== p.diffDigest ||
          digest(results) !== digest(p.checks) || digest(warnings(p.settings, behavior, target.text, assets)) !== digest(p.warnings)) fail('STALE_PREVIEW');
        const op = { format: 6, operationId: body.operationId, requestHash, revision: p.revision,
          state: 'pending', code: null, nativeHash: p.candidateHash, beforeHash: p.beforeHash,
          path: target.path, relative: target.relative, targetId: target.targetId, rootId: target.rootId, assets,
          guard: p.settings.claudeGuardEnabled, effects: effects(p.settings) };
        this.put(`operation-${op.operationId}.json`, op);
        try {
          for (const asset of assets) if (asset.beforeHash !== asset.hash) {
            const source = this.promptResources.prompts.find(item => item.path === asset.path);
            if (!source || hash(source.text) !== asset.hash) fail('PAYLOAD_CHANGED');
            const snapshot = this.native.snapshot(asset.path);
            if ((snapshot?.hash ?? null) !== asset.beforeHash) fail('CONFLICT');
            this.native.atomic(asset.path, source.text, snapshot?.mode ?? 0o600, snapshot);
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
        !/^[a-f0-9]{64}$/.test(asset.hash) || asset.beforeHash !== null &&
          (typeof asset.beforeHash !== 'string' || !/^[a-f0-9]{64}$/.test(asset.beforeHash)))) fail('RECOVERY_REQUIRED');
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
