// Browser projection of pinned OMO Slim 3.0.8 declarations. Kept independent of
// backend modules; parity fixtures check ordered permission and alias semantics.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const agentAliases = { explore: 'explorer', librarian: 'explorer', 'frontend-ui-ux-engineer': 'designer' }
const aliases = agentAliases
const strictness = { allow: 0, ask: 1, deny: 2 }
function permission(base, override) {
  const wildcard = override['*'], hasWildcard = Object.hasOwn(strictness, wildcard)
  const threshold = strictness[hasWildcard ? wildcard : 'deny'], before = {}, after = {}
  for (const [key, value] of Object.entries(base)) {
    if (Object.hasOwn(override, key)) continue
    let strict
    if (key !== '*') {
      if (typeof value === 'string' && (strictness[value] ?? -1) >= threshold) strict = value
      else if (object(value) && Object.values(value).some(action => (strictness[action] ?? -1) >= threshold)) {
        strict = Object.fromEntries(Object.entries(value).map(([pattern, action]) => [pattern,
          typeof action === 'string' && (strictness[action] ?? -1) < threshold ? ['allow', 'ask', 'deny'][threshold] : action]))
      }
    }
    ;(strict === undefined ? before : after)[key] = strict === undefined || !hasWildcard ? value : strict
  }
  return { ...before, ...Object.fromEntries(Object.entries(override).map(([key, value]) => [key,
    object(base[key]) && object(value) ? permission(base[key], value) : value])), ...after }
}
function merge(base, override) {
  const result = { ...base }
  for (const [key, value] of Object.entries(override)) Object.defineProperty(result, key, { enumerable: true, configurable: true, writable: true,
    value: object(base[key]) && object(value) ? (key === 'permission' ? permission(base[key], value) : merge(base[key], value)) : value })
  return result
}
function canonical(entries) {
  let result = {}
  for (const [name, value] of Object.entries(entries)) {
    const key = Object.hasOwn(aliases, name) ? aliases[name] : name
    Object.defineProperty(result, key, { enumerable: true, configurable: true, writable: true, value: merge(Object.hasOwn(result, key) ? result[key] : {}, value) })
  }
  for (const [name, key] of Object.entries(aliases)) if (Object.hasOwn(entries, name) && Object.hasOwn(entries, key)) result[key] = merge(result[key], entries[key])
  return result
}
export function mergeRootAgents(base, override) {
  const result = merge(canonical(base), canonical(override)), upper = canonical(override)
  const directives = new Set(Object.keys(override).filter(name => Object.hasOwn(aliases, name) &&
    override[aliases[name]]?.model === undefined && override[aliases[name]]?.inheritModelFrom !== undefined).map(name => aliases[name]))
  for (const [name, value] of Object.entries(upper)) if (directives.has(name) || value.model === undefined && value.inheritModelFrom !== undefined) delete result[name].model
  return result
}
export function presetConfig(source) {
  // Valid JSONC can still have invalid agent shapes during raw editing. Preserve
  // them for the existing shape warning instead of crashing the whole workbench.
  if (source.agents !== undefined && !object(source.agents)) return source
  const entries = Object.entries(source.agents || {})
  const valid = Object.fromEntries(entries.filter(([, value]) => object(value)))
  const invalid = Object.fromEntries(entries.filter(([, value]) => !object(value)))
  return { ...source, agents: { ...mergeRootAgents({}, valid), ...invalid } }
}
export function effectiveConfig(source, layers) {
  if (layers?.mergeContractVersion !== 2) return source
  const preset = presetConfig(source)
  if (preset.agents !== undefined && !object(preset.agents)) return preset
  const valid = Object.fromEntries(Object.entries(preset.agents || {}).filter(([, value]) => object(value)))
  const invalid = Object.fromEntries(Object.entries(preset.agents || {}).filter(([, value]) => !object(value)))
  return { ...preset, agents: { ...mergeRootAgents(valid, layers.rootOverlay?.agents || {}), ...invalid } }
}
export const prefix = (a, b) => a.length <= b.length && a.every((key, i) => key === b[i])
export function rootLocks(layers, path, descendants = false) {
  if (layers?.mergeContractVersion !== 2) return []
  return (layers.rootOverlay?.readonly || []).filter(lock => prefix(lock.path, path) || descendants && prefix(path, lock.path))
}
export function rootNote(path) {
  if (path.includes('permission')) return '根配置参与权限安全合并；此编辑组只读，并非所有 preset 子项失效。'
  if (path.some(key => ['skills','skills_add','skills_remove','skills_include_local'].includes(key))) return '根配置参与技能合并；显示合并后的声明，默认技能与本地授权需运行时解析。此编辑组只读。'
  if (path.some(key => ['model','inheritModelFrom'].includes(key))) return '根配置控制模型或继承来源；此处只读，会话模型需运行时解析。'
  return '根配置覆盖 · 当前生效值只读；preset 中同字段的修改不会生效。'
}
