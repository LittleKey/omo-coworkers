import { parseNative } from './model.js'
import { editField } from './fields.js'
import { hasNativeAliasPrototypeCollision } from './native-agent-name.js'

// Pinned OMO 3.0.8: absent disabled_agents means observer; explicit [] means none.
// Disabled tokens are case-sensitive and alias-mapped without trimming. Agent/ACP
// names are trimmed, but ACP names are NOT alias-mapped by the runtime filter.
const aliases = { explore: 'explorer', librarian: 'explorer', 'frontend-ui-ux-engineer': 'designer' }
const canonical = name => Object.hasOwn(aliases, name) ? aliases[name] : name
const protectedNames = new Set(['orchestrator', 'councillor'])

export function agentState(doc, rawName, kind = 'agent') {
  if (hasNativeAliasPrototypeCollision(rawName.trim())) {
    return { disabled: false, error: '原生 OMO 3.0.8 不支持此角色名称，不能通过 disabled_agents 停用；请核对原始配置，原文已保留。' }
  }
  const list = Object.hasOwn(doc, 'disabled_agents') ? doc.disabled_agents : ['observer']
  if (!Array.isArray(list) || list.some(item => typeof item !== 'string')) {
    return { disabled: false, error: '顶层 disabled_agents 必须是字符串数组；请在“原始 JSONC”中修正，原文已保留。' }
  }
  const name = kind === 'acp' ? rawName.trim() : canonical(rawName.trim())
  const protectedName = protectedNames.has(name)
  const disabled = !protectedName && list.some(item => canonical(item) === name)
  const reason = protectedName ? '此角色受原生运行时保护，不能通过禁用列表关闭。'
    : !name || canonical(name) !== name ? '此 ACP 名称无法通过原生禁用列表关闭；请核对原始配置。' : ''
  return { list, name, disabled, reason, error: '' }
}

export function setAgentEnabled(doc, rawName, enabled, kind = 'agent') {
  const state = agentState(doc, rawName, kind)
  if (state.error || state.reason) throw new Error(state.error || state.reason)
  if (enabled === !state.disabled) return null
  // Remove only equivalent tokens. Unknown tokens, order and unrelated duplicates survive.
  return enabled ? state.list.filter(item => canonical(item) !== state.name) : [...state.list, state.name]
}

export function writeDisabledAgents(text, list) {
  const doc = parseNative(text)
  if (Object.hasOwn(doc, 'disabled_agents')) return editField(text, ['disabled_agents'], list)
  // Adding an absent field via editField serializes its parent. Here that parent is
  // the entire document: insert after the root opener instead to preserve every sibling byte.
  const prefix = text.match(/^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*\{/)
  if (!prefix) throw new Error('无法定位原生配置对象，原文已保留。')
  const at = prefix[0].length
  const next = text.slice(0, at) + `"disabled_agents": ${JSON.stringify(list)}${Object.keys(doc).length ? ',' : ''}` + text.slice(at)
  parseNative(next)
  return next
}
