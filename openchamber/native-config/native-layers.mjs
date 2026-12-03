import { createRequire } from 'node:module';
import { importNativeSource, validateSourceText, mergeNativeAgents } from './native-preset.mjs';
import { parse } from './native-primitives.mjs';
import { agentFields } from './native-layer-fields.mjs';

const jsonc = createRequire(import.meta.url)('./vendor/jsonc-parser/main.js');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const acpFields = ['wrapperModel', 'command', 'permissionMode', 'timeoutMs', 'args', 'prompt', 'description', 'orchestratorPrompt'];
const pick = (value, fields) => Object.fromEntries(Object.entries(value ?? {}).filter(([key]) => fields.includes(key)));
const atomic = keys => keys[0] === 'permission' || keys.at(-1) === 'permission' ||
  keys.length === 3 && keys[0] === 'council' && keys[1] === 'presets';

// Resolve native preset ancestry and permission/model inheritance before applying
// the editor's field allowlist. Unknown root data and extra env secrets never enter it.
export function projectGlobal(text, defaults) {
  const source = parse(importNativeSource(text)), config = {};
  config.agents = Object.fromEntries(Object.entries(source.agents ?? {}).map(([name, entry]) => [name,
    pick(entry, [...agentFields, ...Object.keys(defaults.agents?.[name] ?? {})])]));
  if (source.disabled_agents !== undefined) config.disabled_agents = source.disabled_agents;
  if (source.acpAgents) config.acpAgents = Object.fromEntries(Object.entries(source.acpAgents).map(([name, entry]) => {
    const value = pick(entry, [...acpFields, ...Object.keys(defaults.acpAgents?.[name] ?? {}).filter(key => key !== 'env')]);
    if (entry.env) value.env = pick(entry.env, Object.keys(defaults.acpAgents?.[name]?.env ?? {}));
    return [name, value];
  }));
  if (source.council) {
    config.council = pick(source.council, [...Object.keys(defaults.council ?? {}), 'default_preset', 'presets']);
    if (config.council.presets) config.council.presets = Object.fromEntries(Object.entries(config.council.presets).map(([name, roster]) =>
      [name, Object.fromEntries(Object.entries(roster).map(([id, entry]) => [id, pick(entry, agentFields)]))]));
  }
  return config;
}
export function projectPresetBase(text, defaults) {
  const config = parse(text);
  return projectGlobal(JSON.stringify({ ...config, agents: {} }), defaults);
}
export function rootOverlay(text, defaults) {
  const raw = parse(text).agents ?? {};
  const agents = projectGlobal(JSON.stringify({ agents: raw }), defaults).agents;
  const aliases = { explore: 'explorer', librarian: 'explorer', 'frontend-ui-ux-engineer': 'designer' };
  const readonly = [];
  const skills = ['skills', 'skills_add', 'skills_remove', 'skills_include_local'];
  for (const [name, entry] of Object.entries(agents)) {
    const sources = Object.entries(raw).filter(([id]) => (aliases[id] ?? id) === name);
    const lock = (keys, reason) => {
      for (const key of keys) readonly.push({ path: ['agents', name, key],
        sourcePaths: sources.flatMap(([id, value]) => Object.keys(value).filter(field => keys.includes(field))
          .map(field => ['agents', id, field])), reason });
    };
    if (skills.some(key => Object.hasOwn(entry, key))) lock(skills, 'root-skills');
    if (['model', 'inheritModelFrom'].some(key => Object.hasOwn(entry, key))) lock(['model', 'inheritModelFrom'], 'root-model');
    const leaves = (value, keys) => {
      if (object(value) && keys.at(-1) !== 'permission') {
        for (const [key, child] of Object.entries(value)) leaves(child, [...keys, key]);
      } else readonly.push({ path: ['agents', name, ...keys], sourcePaths: sources
        .filter(([, source]) => keys.every((key, i) => Object.hasOwn(keys.slice(0, i).reduce((value, part) => value?.[part], source) ?? {}, key)))
        .map(([id]) => ['agents', id, ...keys]), reason: 'root-field' });
    };
    for (const [key, value] of Object.entries(entry)) if (![...skills, 'model', 'inheritModelFrom'].includes(key)) leaves(value, [key]);
  }
  return { agents, readonly, resolution: 'combined-declarations' };
}
export function mergeLayers(base, upper, keys = []) {
  if (!object(base) || !object(upper) || atomic(keys)) return structuredClone(upper);
  const result = structuredClone(base);
  for (const [key, value] of Object.entries(upper)) result[key] = mergeLayers(base[key], value, [...keys, key]);
  if (!keys.length && upper.agents) result.agents = mergeNativeAgents(base.agents ?? {}, upper.agents);
  return result;
}
export function deriveOverrides(lower, current, keys = []) {
  if (JSON.stringify(lower) === JSON.stringify(current)) return [];
  if (object(lower) && object(current) && !atomic(keys)) return [...new Set([...Object.keys(lower), ...Object.keys(current)])]
    .flatMap(key => deriveOverrides(lower[key], current[key], [...keys, key]));
  return [{ path: keys, ...(current === undefined ? { omitted: true } : { value: current }) }];
}
export function applyOverrides(lower, overrides) {
  let result = structuredClone(lower);
  for (const item of overrides) {
    if (!item.path.length) { result = item.omitted ? {} : structuredClone(item.value); continue; }
    let parent = result;
    for (const key of item.path.slice(0, -1)) {
      if (!object(parent[key])) parent[key] = {};
      parent = parent[key];
    }
    if (item.omitted) delete parent[item.path.at(-1)]; else parent[item.path.at(-1)] = structuredClone(item.value);
  }
  return result;
}
export function effectiveText(text, config) {
  for (const change of deriveOverrides(parse(text), config)) text = jsonc.applyEdits(text,
    jsonc.modify(text, change.path, change.omitted ? undefined : change.value, {}));
  return text;
}
export function validProvenance(value) {
  if (!object(value) || value.version !== 1 || Object.keys(value).sort().join() !== 'behaviorOverrides,invalid,nativeOverrides,version' ||
    typeof value.invalid !== 'boolean' || !Array.isArray(value.nativeOverrides) || !object(value.behaviorOverrides)) return false;
  if (Object.entries(value.behaviorOverrides).some(([key, item]) => !['claudeGuardEnabled', 'vibeguardEnabled', 'staleReasoningEnabled'].includes(key) || typeof item !== 'boolean')) return false;
  return value.nativeOverrides.every(item => object(item) && Array.isArray(item.path) && item.path.every(key => typeof key === 'string' &&
    !['__proto__', 'prototype', 'constructor'].includes(key)) && (item.omitted === true ? Object.keys(item).sort().join() === 'omitted,path' :
    Object.keys(item).sort().join() === 'path,value'));
}
export function validatedOverrides(lower, text) { return deriveOverrides(lower, validateSourceText(text)); }
