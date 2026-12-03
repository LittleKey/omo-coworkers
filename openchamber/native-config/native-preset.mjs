import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { NativeError, parse } from './native-primitives.mjs';
import { validateNativeText } from './native-input-validation.mjs';
import { agentFields } from './native-layer-fields.mjs';

const require = createRequire(import.meta.url);
const jsonc = require('./vendor/jsonc-parser/main.js');
export const MANAGED_PRESET = 'omo-coworkers';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = code => { throw new NativeError(code); };
const aliases = { explore: 'explorer', librarian: 'explorer', 'frontend-ui-ux-engineer': 'designer' };
const strictness = { allow: 0, ask: 1, deny: 2 };
// Pinned 3.0.8 merge semantics, including permission wildcard ordering and
// inheritance directives that remove a lower layer's model. No runtime import.
function permission(base, override) {
  const wildcard = override['*'], hasWildcard = Object.hasOwn(strictness, wildcard);
  const threshold = strictness[hasWildcard ? wildcard : 'deny'], before = {}, after = {};
  for (const [key, value] of Object.entries(base)) {
    if (Object.hasOwn(override, key)) continue;
    let strict;
    if (key !== '*') {
      if (typeof value === 'string' && (strictness[value] ?? -1) >= threshold) strict = value;
      else if (object(value) && Object.values(value).some(action => (strictness[action] ?? -1) >= threshold)) {
        strict = Object.fromEntries(Object.entries(value).map(([pattern, action]) => [pattern,
          typeof action === 'string' && (strictness[action] ?? -1) < threshold ? ['allow', 'ask', 'deny'][threshold] : action]));
      }
    }
    (strict === undefined ? before : after)[key] = strict === undefined || !hasWildcard ? value : strict;
  }
  return { ...before, ...Object.fromEntries(Object.entries(override).map(([key, value]) => [key,
    object(base[key]) && object(value) ? permission(base[key], value) : value])), ...after };
}
function merge(base, override) {
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) result[key] = object(base[key]) && object(value) ?
    (key === 'permission' ? permission(base[key], value) : merge(base[key], value)) : value;
  return result;
}
function canonical(entries) {
  let result = {};
  for (const [name, value] of Object.entries(entries)) {
    const key = aliases[name] ?? name;
    result[key] = merge(result[key] ?? {}, value);
  }
  for (const [name, key] of Object.entries(aliases)) if (Object.hasOwn(entries, name) && Object.hasOwn(entries, key))
    result[key] = merge(result[key], entries[key]);
  return result;
}
export function mergeNativeAgents(base, override) {
  const result = merge(canonical(base), canonical(override)), upper = canonical(override);
  const canonicalDirectives = new Set(Object.keys(override).filter(name => aliases[name] &&
    override[aliases[name]]?.model === undefined && override[aliases[name]]?.inheritModelFrom !== undefined).map(name => aliases[name]));
  for (const [name, value] of Object.entries(upper)) if (canonicalDirectives.has(name) ||
    value.model === undefined && value.inheritModelFrom !== undefined) delete result[name].model;
  return result;
}
// Native resolves a selected preset as an override on an empty agent map before
// applying root agents. Alias/canonical inheritance can delete a preset model
// during that first phase; using unresolved preset declarations as a base loses it.
export function mergePresetRootAgents(presetAgents, rootAgents) {
  return mergeNativeAgents(mergeNativeAgents({}, presetAgents), rootAgents);
}
function contains(expected, actual) {
  if (!object(expected)) return isDeepStrictEqual(expected, actual);
  return object(actual) && Object.entries(expected).every(([key, value]) => contains(value, actual[key]));
}
const skillKeys = ['skills', 'skills_add', 'skills_remove', 'skills_include_local'];
function orderedEqual(expected, actual) {
  if (!object(expected)) return isDeepStrictEqual(expected, actual);
  if (!object(actual)) return false;
  const left = Object.entries(expected), right = Object.entries(actual);
  return left.length === right.length && left.every(([key, value], i) =>
    key === right[i][0] && orderedEqual(value, right[i][1]));
}
function sameLayerValue(expected, actual, keys) {
  if (keys.at(-1) === 'permission') return orderedEqual(expected, actual);
  if (!object(expected)) return isDeepStrictEqual(expected, actual);
  return object(actual) && Object.keys(expected).length === Object.keys(actual).length &&
    Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && sameLayerValue(value, actual[key], [...keys, key]));
}
const unique = values => [...new Set(values ?? [])];
function foldedSkills(agent) {
  const removed = new Set(agent.skills_remove ?? []), base = agent.skills.filter(token => !removed.has(token));
  const excluded = new Set(base.filter(token => token.startsWith('!')).map(token => token.slice(1)));
  if (skillKeys.slice(1).every(key => agent[key] === undefined)) return { skills: base, excluded: [...excluded].sort() };
  const skills = unique([...base, ...(agent.skills_add ?? []).filter(token => !excluded.has(token) && !removed.has(token))]);
  if (skills.includes('*')) for (const token of removed)
    if (!token.startsWith('!') && !skills.includes(`!${token}`)) skills.push(`!${token}`);
  return { skills, excluded: [...excluded].sort() };
}
function sameSkills(expected, actual) {
  if (!skillKeys.some(key => Object.hasOwn(expected, key))) return true;
  if (skillKeys.every(key => isDeepStrictEqual(expected[key], actual[key]))) return true;
  // Local skill names and native default grants are intentionally never read.
  // Compare symbolically where possible; otherwise refuse an unproved change.
  if ((expected.skills_include_local === true) !== (actual.skills_include_local === true)) return false;
  if (!Array.isArray(expected.skills) || !Array.isArray(actual.skills)) return expected.skills === actual.skills && ['skills_add', 'skills_remove'].every(key =>
      isDeepStrictEqual(unique(expected[key]), unique(actual[key])));
  const left = foldedSkills(expected), right = foldedSkills(actual);
  return isDeepStrictEqual(left.skills, right.skills) && (expected.skills_include_local !== true ||
    isDeepStrictEqual(unique(expected.skills_remove).sort(), unique(actual.skills_remove).sort()) &&
    isDeepStrictEqual(left.excluded, right.excluded));
}
function compatibleAgent(expected, actual) {
  const fields = Object.fromEntries(Object.entries(expected).filter(([key]) => key !== 'permission' && !skillKeys.includes(key)));
  return contains(fields, actual) && (!Object.hasOwn(expected, 'permission') || orderedEqual(expected.permission, actual.permission)) &&
    sameSkills(expected, actual) && !(expected.inheritModelFrom !== undefined && expected.model === undefined && actual.model !== undefined);
}
// The existing pinned validator checks the agent-map schema, including typed
// known fields and arbitrary options. Object-valued children alone are not enough.
export function isNativeAgentMap(value) {
  if (!object(value)) return false;
  try { validateNativeText(JSON.stringify({ agents: value })); return true; } catch (error) {
    if (error.code === 'INVALID_NATIVE_CONFIG') return false;
    throw error;
  }
}
export function validateSourceText(text) {
  const value = parse(text);
  if (Object.hasOwn(value, 'preset') || Object.hasOwn(value, 'presets')) fail('SOURCE_PRESET_UNSUPPORTED');
  return validateNativeText(text);
}

function presetEntries(preset) {
  const nested = isNativeAgentMap(preset.agents);
  const activation = object(preset.marketplace) && ['agents', 'agents_add', 'agents_remove'].some(key => Object.hasOwn(preset.marketplace, key));
  const flat = Object.fromEntries(Object.entries(preset).filter(([key]) => !(nested && key === 'agents') &&
    !(key === 'extends' && typeof preset.extends === 'string') && !(key === 'marketplace' && (nested || activation))));
  return { nested, activation, entries: nested ? merge(flat, preset.agents) : flat };
}

// Target metadata only: validate the entire native document before exposing IDs.
export function nativeAgentNames(text) {
  const config = validateNativeText(text);
  const names = [...Object.keys(config.agents ?? {}), ...Object.keys(config.acpAgents ?? {})];
  for (const preset of Object.values(config.presets ?? {})) names.push(...Object.keys(presetEntries(preset).entries));
  return unique(names.map(name => name.trim()).filter(Boolean));
}

export function compilePreset(sourceText, targetText, { layered = false } = {}) {
  const source = validateSourceText(sourceText), before = parse(targetText);
  // Native 3.0.8 uses an exclusive preset union. An empty agents wrapper also
  // parses as a flat custom agent named agents, so native rejects it as ambiguous.
  // Autosave/import can retain empty sources; publication must not invent agents.
  if (!source.agents || Object.keys(source.agents).length === 0) fail('EMPTY_AGENT_PRESET');
  if (Object.hasOwn(before, 'presets') && !object(before.presets)) fail('INVALID_NATIVE_TARGET');
  if (Object.hasOwn(before, 'agents') && !object(before.agents)) fail('INVALID_NATIVE_TARGET');
  let text = targetText;
  const set = (keys, value) => {
    // No whole-line formatter: it would rewrite unrelated siblings (including
    // root agents) in compact JSON. modify/applyEdits change only owned spans.
    text = jsonc.applyEdits(text, jsonc.modify(text, keys, value, {}));
  };
  const inherited = layered ? parse(importNativeSource(JSON.stringify({ ...before, agents: {} }))) : null;
  const preserveExtras = (existing, entry) => ({ ...Object.fromEntries(Object.entries(existing ?? {})
    .filter(([key]) => !agentFields.includes(key))), ...entry });
  const managedAgents = layered ? Object.fromEntries([...new Set([...Object.keys(inherited.agents ?? {}), ...Object.keys(source.agents)])]
    .map(name => [name, preserveExtras(inherited.agents?.[name], source.agents[name] ?? {})])) : source.agents;
  set(['presets', MANAGED_PRESET], { agents: managedAgents });
  set(['preset'], MANAGED_PRESET);
  const overlay = (value, existing, keys) => {
    const roster = keys.length === 3 && keys[0] === 'council' && keys[1] === 'presets';
    const atomicPermission = keys.at(-1) === 'permission';
    if (object(value) && object(existing) && !roster && !atomicPermission) {
      for (const [key, child] of Object.entries(value)) overlay(child, existing[key], [...keys, key]);
    } else if (!sameLayerValue(value, existing, keys)) {
      // A roster is atomic for membership, while an unprojected member option
      // remains effective unless the private source explicitly replaces it.
      const next = layered && roster && object(value) && object(existing) ? Object.fromEntries(Object.entries(value)
        .map(([name, entry]) => [name, object(entry) && object(existing[name]) ? preserveExtras(existing[name], entry) : entry])) : value;
      set(keys, next);
    }
  };
  for (const [key, value] of Object.entries(source)) if (key !== 'agents') overlay(value, before[key], [key]);
  let candidate;
  try { candidate = validateNativeText(text); } catch (error) {
    if (error.code === 'NATIVE_TEXT_TOO_LARGE') throw error;
    fail('INVALID_NATIVE_TARGET');
  }
  const intended = layered ? mergePresetRootAgents(managedAgents, before.agents ?? {}) : mergeNativeAgents({}, source.agents ?? {});
  const effective = layered ? parse(importNativeSource(text)).agents : mergeNativeAgents(source.agents ?? {}, candidate.agents ?? {});
  // Permission rules are ordered, and skill directives change effective grants.
  // Ordinary field containment cannot prove either kind of authority compatible.
  if (layered ? !sameLayerValue(intended, effective, ['agents']) :
    Object.entries(intended).some(([name, agent]) => !compatibleAgent(agent, effective[name]))) fail('ROOT_AGENT_OVERRIDES');
  return { text, config: candidate, before };
}

// Explicit import only. Resolve selected parents, then root agents, and remove
// native preset containers from the editable flat source. Other root data is
// imported only by this user-confirmed action, never by preview/operation.
export function importNativeSource(text) {
  const config = validateNativeText(text), seen = new Set();
  const resolve = name => {
    if (typeof name !== 'string' || seen.has(name) || !Object.hasOwn(config.presets ?? {}, name)) fail('INVALID_NATIVE_TARGET');
    seen.add(name);
    const preset = config.presets[name];
    const { nested, activation, entries } = presetEntries(preset);
    const parent = typeof preset.extends === 'string' ? resolve(preset.extends) : { agents: {}, marketplace: [] };
    const declaration = nested || activation ? preset.marketplace : undefined;
    const removed = new Set(declaration?.agents_remove ?? []);
    const marketplace = unique([...(declaration?.agents ?? parent.marketplace), ...(declaration?.agents_add ?? [])])
      .filter(id => !removed.has(id));
    return { agents: mergeNativeAgents(parent.agents, entries), marketplace };
  };
  const selected = config.preset ? resolve(config.preset) : { agents: {}, marketplace: [] };
  if (selected.marketplace.length) fail('UNSUPPORTED_PRESET_IMPORT');
  const agents = mergeNativeAgents(selected.agents, config.agents ?? {});
  const { preset, presets, ...source } = config;
  const result = JSON.stringify({ ...source, agents }, null, 2) + '\n';
  validateSourceText(result);
  return result;
}
