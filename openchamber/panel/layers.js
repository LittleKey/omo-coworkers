// Presence-aware review of the server's supported projection. Never infer provenance
// from a persisted snapshot: current text is compared with the current lower layer.
import { parseNative } from './model.js'
import { effectiveConfig, presetConfig, rootLocks } from './root-overlay.js'
export const behaviorKeys = ['claudeGuardEnabled', 'vibeguardEnabled', 'staleReasoningEnabled']
const agentKeys = ['model','variant','skills','mcps','temperature','skills_include_local','description','prompt','appendPrompt','orchestratorPrompt','skills_add','skills_remove','permission','inheritModelFrom']
const acpKeys = ['wrapperModel','command','permissionMode','timeoutMs','args','prompt','description','orchestratorPrompt']
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export function at(value, path) {
  for (const key of path) { if (!object(value) || !Object.hasOwn(value, key)) return { present: false }; value = value[key] }
  return { present: true, value }
}
export function valueEqual(a, b) {
  if (Object.is(a,b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v,i) => valueEqual(v,b[i]))
  if (object(a) && object(b)) return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b,k) && valueEqual(a[k],b[k]))
  return false
}
function layerEqual(a,b,ordered=false) {
  if (ordered) return JSON.stringify(a)===JSON.stringify(b)
  if (Object.is(a,b)) return true
  if (Array.isArray(a)&&Array.isArray(b)) return a.length===b.length&&a.every((v,i)=>layerEqual(v,b[i]))
  if (object(a)&&object(b)) return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(key=>Object.hasOwn(b,key)&&layerEqual(a[key],b[key],key==='permission'))
  return false
}
const same = (a,b,ordered=false) => a.present === b.present && (!a.present || layerEqual(a.value,b.value,ordered))
const statusOf = (now,actual,inherited,ordered=false) => same(now,actual,ordered) ? 'global' : same(now,inherited,ordered) && !actual.present && now.present ? 'fill' : 'draft'
// Visual projection only: never add these derived records to publication counts.
export function fieldLayerRecords(records, path, scope = 'native') {
  const prefix = (a,b) => a.length <= b.length && a.every((key,i)=>key===b[i])
  return records.filter(record=>record.scope===scope && (prefix(path,record.path)||prefix(record.path,path))).map(record=>{
    if (record.path.length >= path.length) return record
    const tail=path.slice(record.path.length)
    const slice=entry=>entry.present ? at(entry.value,tail) : {present:false}
    const current=slice(record.current), global=slice(record.global), lower=slice(record.lower)
    return {...record,path,current,global,lower,default:slice(record.default),...(record.root ? {effective:slice(record.effective)} : {}),status:statusOf(current,global,lower,path.includes('permission'))}
  })
}
export const layerValue = entry => entry.present ? JSON.stringify(entry.value, null, 2) : '未配置'
export function reviewLayers({ layers, defaults, text, settings }) {
  if (!layers || layers.mode !== 'layered' || layers.global?.available !== true) return { available: false, records: [] }
  let current, lower, base
  try { current = parseNative(text); lower = parseNative(layers.lowerText); base = parseNative(defaults?.text || '{}') } catch { return { available: false, invalid: true, records: [] } }
  if (layers.mergeContractVersion === 2) { current=presetConfig(current); lower=presetConfig(lower); base=presetConfig(base) }
  const records = [], global = layers.global.config
  const effective = effectiveConfig(current, layers)
  const baseline = layers.mergeContractVersion === 2 ? { ...global, agents: presetConfig(layers.presetBase?.config || {}).agents || {} } : global
  const supported = path => {
    if (path[0] === 'disabled_agents') return true
    if (path[0] === 'agents') return path.length < 3 || agentKeys.includes(path[2]) || at(base,path.slice(0,3)).present
    if (path[0] === 'acpAgents') return path.length < 3 || (path[2] === 'env' ? path.length < 4 || at(base,path.slice(0,4)).present : acpKeys.includes(path[2]) || at(base,path.slice(0,3)).present)
    return path[0] === 'council' && (path.length < 2 || ['presets','default_preset'].includes(path[1]) || at(base,path.slice(0,2)).present)
  }
  function record(path, scope='native', roots=[base,baseline,current,lower]) {
    const [def, actual, now, inherited] = roots.map(root => at(root,path))
    const status = statusOf(now,actual,inherited,path.includes('permission'))
    records.push({ path, scope, default: def, global: actual, current: now, lower: inherited, status,
      ...(scope === 'native' && rootLocks(layers,path).length ? { root: true, effective: at(effective,path) } : {}) })
  }
  function walk(path) {
    if (!supported(path)) return
    const values = [base,baseline,current,lower,effective].map(root => at(root,path))
    const atomic = path.at(-1) === 'permission' || path.length === 3 && path[0] === 'council' && path[1] === 'presets'
    if (!atomic && values.every(v => !v.present || object(v.value)) && values.some(v => v.present && Object.keys(v.value).length)) {
      for (const key of new Set(values.flatMap(v => v.present ? Object.keys(v.value) : []))) walk([...path,key])
    } else if (values.some(v=>v.present)) record(path)
  }
  for (const key of ['agents','acpAgents','council','disabled_agents']) walk([key])
  for (const key of behaviorKeys) record([key], 'behavior', [defaults?.behavior || {}, layers.global.behavior || {}, settings, layers.global.behavior || {}])
  return { available:true, records, pending:records.filter(r=>r.status!=='global') }
}
