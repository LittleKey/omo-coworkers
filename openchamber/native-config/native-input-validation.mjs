import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { NativeError, parse } from './native-primitives.mjs';

// Pinned input validation only. Never import an installed plugin or materialize
// its defaults, transforms, environment interpolation or permission decisions.
const schema = JSON.parse(fs.readFileSync(new URL('./schema/omo-3.0.8.json', import.meta.url), 'utf8'));
const known = new Set(['$schema', '$ref', '$defs', 'definitions', 'title', 'description', 'default',
  'type', 'properties', 'additionalProperties', 'patternProperties', 'propertyNames', 'required',
  'anyOf', 'oneOf', 'allOf', 'not', 'enum', 'const', 'minimum', 'maximum', 'exclusiveMinimum',
  'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'pattern', 'items', 'minItems',
  'maxItems', 'uniqueItems', 'minProperties', 'maxProperties']);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = code => { throw new NativeError(code); };
function audit(s) {
  if (typeof s === 'boolean') return;
  for (const key of Object.keys(s)) if (!known.has(key)) fail('UNSUPPORTED_NATIVE_SCHEMA');
  for (const key of ['properties', 'patternProperties', '$defs', 'definitions'])
    for (const child of Object.values(s[key] ?? {})) audit(child);
  for (const key of ['anyOf', 'oneOf', 'allOf']) for (const child of s[key] ?? []) audit(child);
  for (const key of ['additionalProperties', 'propertyNames', 'items', 'not'])
    if (Object.hasOwn(s, key)) audit(s[key]);
}
audit(schema);
function matches(s, v) {
  if (typeof s === 'boolean') return s;
  if (s.$ref) {
    if (!s.$ref.startsWith('#/')) fail('UNSUPPORTED_NATIVE_SCHEMA');
    const target = s.$ref.slice(2).split('/').map(k => k.replace(/~1/g, '/').replace(/~0/g, '~'))
      .reduce((node, key) => node?.[key], schema);
    if (!target) fail('UNSUPPORTED_NATIVE_SCHEMA');
    if (!matches(target, v)) return false;
  }
  const types = { object, array: Array.isArray, string: x => typeof x === 'string',
    boolean: x => typeof x === 'boolean', null: x => x === null,
    number: x => typeof x === 'number' && Number.isFinite(x), integer: Number.isInteger };
  if (s.type && !(Array.isArray(s.type) ? s.type : [s.type]).some(t => types[t]?.(v))) return false;
  if (s.enum && !s.enum.some(x => isDeepStrictEqual(x, v))) return false;
  if (Object.hasOwn(s, 'const') && !isDeepStrictEqual(s.const, v)) return false;
  if (s.anyOf && !s.anyOf.some(x => matches(x, v))) return false;
  if (s.oneOf && s.oneOf.filter(x => matches(x, v)).length !== 1) return false;
  if (s.allOf && !s.allOf.every(x => matches(x, v))) return false;
  if (s.not !== undefined && matches(s.not, v)) return false;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || (s.minimum !== undefined && v < s.minimum) ||
      (s.maximum !== undefined && v > s.maximum) ||
      (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) ||
      (s.exclusiveMaximum !== undefined && v >= s.exclusiveMaximum) ||
      (s.multipleOf !== undefined && !Number.isInteger(v / s.multipleOf))) return false;
  }
  if (typeof v === 'string') {
    const length = [...v].length;
    if ((s.minLength !== undefined && length < s.minLength) ||
      (s.maxLength !== undefined && length > s.maxLength) ||
      (s.pattern !== undefined && !new RegExp(s.pattern).test(v))) return false;
  }
  if (Array.isArray(v)) {
    if ((s.minItems !== undefined && v.length < s.minItems) ||
      (s.maxItems !== undefined && v.length > s.maxItems) ||
      (s.items !== undefined && !v.every(x => matches(s.items, x))) ||
      (s.uniqueItems && v.some((x, i) => v.slice(0, i).some(y => isDeepStrictEqual(x, y))))) return false;
  }
  if (object(v)) {
    const keys = Object.keys(v);
    if ((s.minProperties !== undefined && keys.length < s.minProperties) ||
      (s.maxProperties !== undefined && keys.length > s.maxProperties) ||
      (s.required ?? []).some(k => !Object.hasOwn(v, k))) return false;
    for (const key of keys) {
      if (s.propertyNames && !matches(s.propertyNames, key)) return false;
      let covered = false;
      if (Object.hasOwn(s.properties ?? {}, key)) {
        covered = true; if (!matches(s.properties[key], v[key])) return false;
      }
      for (const [pattern, child] of Object.entries(s.patternProperties ?? {})) {
        if (new RegExp(pattern).test(key)) { covered = true; if (!matches(child, v[key])) return false; }
      }
      if (!covered && s.additionalProperties !== undefined && !matches(s.additionalProperties, v[key])) return false;
    }
  }
  return true;
}

const providerModel = v => typeof v === 'string' && /^[^/\s]+\/.+$/.test(v);
const optionalString = (v, key) => !Object.hasOwn(v, key) || typeof v[key] === 'string';
function semanticChecks(value) {
  // The published JSON schema describes pre-transform council members broadly.
  // Native Zod strips unknown member/council keys; retain them in editor input.
  for (const preset of Object.values(value.council?.presets ?? {})) for (const member of Object.values(preset)) {
    const model = member.model;
    const validModel = providerModel(model) || (Array.isArray(model) && model.length > 0 &&
      model.every(entry => providerModel(entry) || (object(entry) && providerModel(entry.id) && optionalString(entry, 'variant'))));
    if (!validModel || !optionalString(member, 'variant') || !optionalString(member, 'prompt')) return false;
  }
  function agents(overrides) {
    for (const [name, agent] of Object.entries(overrides ?? {})) {
      if (name === 'orchestrator' && Object.hasOwn(agent, 'orchestratorPrompt')) return false;
      if (object(agent.permission)) for (const key of ['todowrite', 'question', 'webfetch', 'websearch', 'codesearch', 'doom_loop'])
        if (Object.hasOwn(agent.permission, key) && typeof agent.permission[key] !== 'string') return false;
    }
    return true;
  }
  if (!agents(value.agents)) return false;
  for (const preset of Object.values(value.presets ?? {})) {
    const activation = preset.marketplace;
    if (object(activation)) for (const key of ['agents', 'agents_add', 'agents_remove']) {
      if (Array.isArray(activation[key]) && new Set(activation[key]).size !== activation[key].length) return false;
    }
    if (!agents(object(preset.agents) ? preset.agents : Object.fromEntries(Object.entries(preset)
      .filter(([key]) => key !== 'extends' && !(key === 'marketplace' && object(activation) &&
        ['agents', 'agents_add', 'agents_remove'].some(k => Object.hasOwn(activation, k))))))) return false;
  }
  return true;
}

export function validateNativeText(text) {
  if (typeof text !== 'string') fail('INVALID_NATIVE_CONFIG');
  if (Buffer.byteLength(text, 'utf8') > 50000) fail('NATIVE_TEXT_TOO_LARGE');
  try {
    const value = parse(text);
    if (!matches(schema, value) || !semanticChecks(value)) fail('INVALID_NATIVE_CONFIG');
    return value;
  } catch (error) {
    if (error instanceof NativeError && ['INVALID_JSONC', 'AMBIGUOUS_KEYS', 'INVALID_NATIVE_CONFIG', 'UNSUPPORTED_NATIVE_SCHEMA'].includes(error.code))
      throw new NativeError(error.code);
    fail('INVALID_NATIVE_CONFIG');
  }
}
