import { NativeError } from './generator.mjs';

// Ordinary native roles only; importing workbench-state would load draft/store machinery.
const roles = new Set(['orchestrator', 'explorer', 'oracle', 'designer', 'fixer',
  'observer', 'council', 'councillor', 'document-writer', 'lark-operator']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => object(value) && Object.hasOwn(value, key);
const fail = code => { throw new NativeError(code); };
const complex = () => fail('COMPLEX_GRANT_SOURCE');
const entryAt = (container, id) => {
  if (!own(container, id)) return undefined;
  if (!object(container[id])) complex();
  return container[id];
};

// Resolve one literal grant array without evaluating patterns or modifying config.
// Any skill modifier blocks both fields: this API does not resolve effective grants.
// Missing fields target direct creation; existing fields retain their actual source path.
export function grantSource(config, id, key) {
  if (!roles.has(id) || !['skills', 'mcps'].includes(key)) fail('INVALID_GRANT_REQUEST');
  if (!object(config)) complex();
  if (own(config, 'agents') && !object(config.agents)) complex();
  const direct = ['agents', id, key];
  const directEntry = entryAt(config.agents, id);
  let inheritedPath, inheritedEntry;
  if (own(config, 'preset')) {
    if (typeof config.preset !== 'string' || !object(config.presets) ||
      !own(config.presets, config.preset)) complex();
    const selected = config.presets[config.preset];
    if (!object(selected) || own(selected, 'extends') ||
      own(selected, 'agents') && !object(selected.agents)) complex();
    const nested = entryAt(selected.agents, id), flat = entryAt(selected, id);
    if (nested !== undefined && flat !== undefined) complex();
    inheritedEntry = nested ?? flat;
    inheritedPath = nested !== undefined ? ['presets', config.preset, 'agents', id, key] :
      ['presets', config.preset, id, key];
  } else if (own(config, 'presets') && !object(config.presets)) complex();
  for (const entry of [directEntry, inheritedEntry]) {
    if (['inheritModelFrom', 'skills_add', 'skills_remove', 'skills_include_local']
      .some(modifier => own(entry, modifier))) complex();
    if (own(entry, key) && (!Array.isArray(entry[key]) ||
      !Array.from(entry[key]).every(value => typeof value === 'string'))) complex();
  }
  const directExists = own(directEntry, key), inheritedExists = own(inheritedEntry, key);
  const exists = directExists || inheritedExists;
  const keys = directExists ? direct : inheritedExists ? inheritedPath : direct;
  const value = exists ? [...(directExists ? directEntry[key] : inheritedEntry[key])] : undefined;
  return { keys, value, exists, direct, inheritedPath };
}
