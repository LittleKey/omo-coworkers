import { parseNative } from './model.js'
import { insertObjectField } from './fields.js'
import { hasNativeAliasPrototypeCollision } from './native-agent-name.js'

const reserved = new Set(['orchestrator','explorer','oracle','designer','fixer','observer','council','councillor','explore','librarian','frontend-ui-ux-engineer','document-writer','lark-operator','__proto__','prototype','constructor'])
export function validateNewAgent(text, input, targetNames) {
  const doc = parseNative(text)
  const id = input.id.trim()
  const fail = (field, message) => { const error = new Error(message); error.field = field; throw error }
  if (!/^[a-z][a-z0-9_-]*$/i.test(id)) fail('id', '角色 ID 须以字母开头，只能包含字母、数字、下划线和连字符。')
  if (reserved.has(id) || id.startsWith('councillor-')) fail('id', '此名称由内置角色、别名或默认配置保留，请换一个 ID。')
  if (hasNativeAliasPrototypeCollision(id)) fail('id', '原生 OMO 3.0.8 不支持此角色名称，请换一个 ID。')
  for (const key of ['agents','acpAgents']) {
    if (!Object.hasOwn(doc,key)) continue
    const group = doc[key]
    if (!group || typeof group !== 'object' || Array.isArray(group)) fail('form', `${key} 不是对象，请先在原始 JSONC 中修正；原文不会被覆盖。`)
    if (Object.keys(group).some(name => name.trim() === id)) fail('id', '此 ID 已用于草稿中的角色或 ACP，请换一个 ID。')
  }
  if (targetNames && targetNames.some(name => name.trim() === id)) fail('id', '目标配置已使用此 ID，请换一个 ID。')
  const config = {}
  if (input.mode === 'model') {
    if (!input.model.trim()) fail('model', '请输入模型，或改为继承现有角色的模型。')
    config.model = input.model
  } else if (input.mode === 'inherit' && ['session','orchestrator'].includes(input.inherit)) config.inheritModelFrom = input.inherit
  else fail('inherit', '请选择会话模型或 orchestrator 模型。')
  if (input.description !== '') config.description = input.description
  return { doc, id, config }
}
export function insertAgent(text, { doc, id, config }) {
  return Object.hasOwn(doc,'agents') ? insertObjectField(text,['agents'],id,config)
    : insertObjectField(text,[],'agents',{ [id]: config })
}
