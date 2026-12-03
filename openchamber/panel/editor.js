// Structured field editors (typed scalars, enums, generic passthrough objects). Every write
// is a local JSONC edit through fields.editField, so comments and unknown sibling fields stay
// intact. Invalid intermediate input is kept as a page-local draft (never written) until the
// user cancels it; drafts block publishing and survive navigation.
import { h, badge, button, isComposing } from './dom.js'
import { sourceFieldValue, editField, typedValue } from './fields.js'
import { parseNative } from './model.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export const keyOf = path => JSON.stringify(path)
const REMOVE = Symbol('remove-field')
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])
const domId = path => `field-${path.map(part => String(part).replace(/[^a-zA-Z0-9_-]/g, '_')).join('-')}`
const parseJson = raw => { try { return JSON.parse(raw) } catch { throw new Error('请输入完整的 JSON 值（数组或对象）') } }
// An unfinished input remembers the value it was started from. If the field moved underneath
// it (raw import, reset, accepting a newer draft), the input is never rebound silently: it
// refuses to write until the user cancels it or explicitly re-adopts it against the current value.
const CONFLICT = '原字段已改变；未完成输入不会覆盖当前值。可“取消未完成输入”，或“以当前值重新采用”后再编辑。'
const REBASED = '已按当前值重新采用（尚未写入）；确认此输入后才会写入草稿。'
const UNPARSEABLE_HINT = '当前草稿原文无法解析为 JSON / JSONC：未完成输入与它的原始基准已保留；修正原文前不能重新采用，可随时取消。'
const UNPARSEABLE = Symbol('unparseable')

export function createEditor({ doc = document, drafts, readText, commit, onChanged, onInvalid, blockedKeys = () => [], blockedMessage, displayValue, canWrite = () => true, beforeCommit = () => true }) {
  let session = null
  // A session is the text a pane was rendered from. Controls keep working across quiet
  // commits (they update session.text) but refuse once the text moved under them elsewhere.
  function begin() { session = { text: readText(), listState: {}, undo: null, undoMsg: '' }; return session }
  function current() { return session }
  function currentValue(path) { return sourceFieldValue(parseNative(readText()), path) }
  // The live value of a field, or an explicit UNPARSEABLE outcome when the current private text is
  // not valid JSON / JSONC (the service accepts such text as a private draft). A parse failure is
  // never read as "the field is absent": unfinished inputs keep their raw text and original base.
  function liveValue(path) {
    try { return currentValue(path) } catch { return UNPARSEABLE }
  }
  // '' = no unfinished input, or its base still equals the live value; 'conflict' = the live value
  // differs from the original base; 'unparseable' = the current text cannot be parsed, so the live
  // value is unknown and the input can neither be written nor re-adopted until the text is repaired.
  function draftState(key) {
    const draft = drafts.get(key)
    if (!draft) return ''
    const live = liveValue(JSON.parse(key))
    if (live === UNPARSEABLE) return 'unparseable'
    return same(live, draft.base) ? '' : 'conflict'
  }
  // True while an unfinished input must not write: its original base no longer equals the live
  // field value, or the live value cannot be determined.
  function draftConflict(key) { return draftState(key) !== '' }
  function rebaseDraft(key) {
    const draft = drafts.get(key)
    if (!draft) return false
    const live = liveValue(JSON.parse(key))
    // Re-adoption needs a known current value. While the raw text cannot be parsed the input keeps
    // its original base: nothing is rebound, nothing is written and the user is told why.
    if (live === UNPARSEABLE) { onInvalid?.(UNPARSEABLE_HINT); onChanged?.({ quiet: true }); return false }
    // Explicit re-adoption only moves the base to the current value; nothing is written until the
    // user confirms the input again, and the hint says exactly that.
    drafts.set(key, { raw: draft.raw, base: live, message: REBASED, conflict: false })
    onChanged?.({})
    return true
  }
  // A control captures the session it was mounted in. It stays valid while that session is the
  // current one AND its text still equals the draft (a raw replacement or re-render invalidates it).
  function assertSession(mine) { return Boolean(mine) && mine === session && mine.text === readText() }
  function assertCurrent(mine = session) {
    if (assertSession(mine)) return true
    onInvalid?.('原字段已改变或控件已过期；请重新打开角色后操作')
    return false
  }
  function commitText(text, mine = session) {
    if (!assertSession(mine)) { onInvalid?.('原字段已改变或控件已过期；请重新打开角色后操作'); return false }
    if (!beforeCommit(text)) return false
    commit(text)
    if (session) session.text = text
    return true
  }
  function write(path, next, base, control, key, paint, mine = session) {
    if (!canWrite(path)) return false
    if (!assertCurrent(mine)) { if (control) { control.setAttribute('aria-invalid', 'true'); paint?.('原字段已改变或控件已过期；请重新打开角色后操作') } return false }
    if (!same(currentValue(path), base)) {
      drafts.set(key, { raw: control ? control.value : '', base, message: CONFLICT, conflict: true })
      if (control) { control.setAttribute('aria-invalid', 'true'); paint?.(CONFLICT) }
      onChanged?.({ quiet: true })
      return false
    }
    try {
      const text = next === REMOVE ? editField(readText(), path, undefined, { remove: true }) : editField(readText(), path, next)
      drafts.delete(key)
      commitText(text)
      onChanged?.({})
      return true
    } catch (error) { onInvalid?.(error.message); return false }
  }

  function scalar(parent, path, { label, type = 'string', rows = 0, choices = null, placeholder = '', hint = '', removable = false, mono = false, quiet = false } = {}) {
    const key = keyOf(path)
    const value = displayValue ? displayValue(path) : currentValue(path)
    const draft = drafts.get(key)
    const id = domId(path)
    const mine = session
    const field = h(doc, 'div', { class: 'oc-field', 'data-path': path.join('.'), 'data-layer-path': JSON.stringify(path) })
    field.append(h(doc, 'label', { class: 'oc-field-label', for: id, text: label }))
    let control
    if (choices) {
      control = h(doc, 'select', { class: 'oc-input', id, 'aria-label': label })
      if (removable) control.append(h(doc, 'option', { value: '' }, placeholder || '未设置 (省略键)'))
      for (const [v, text] of choices) control.append(h(doc, 'option', { value: v }, text))
      if (value !== undefined && !choices.some(([v]) => v === String(value))) control.append(h(doc, 'option', { value: String(value) }, String(value)))
      control.value = value === undefined ? '' : String(value)
    } else if (rows) {
      control = h(doc, 'textarea', { class: `oc-textarea${mono ? ' mono' : ''}`, rows: String(rows), id, 'aria-label': label, spellcheck: 'false' })
      // JSON fields start from the exact serialized value so [], [1], null and nested values round-trip.
      control.value = value === undefined ? '' : type === 'json' ? JSON.stringify(value) : String(value)
    } else {
      control = h(doc, 'input', { class: `oc-input${mono ? ' mono' : ''}`, type: 'text', id, 'aria-label': label, placeholder, autocomplete: 'off', spellcheck: 'false' })
      control.value = value === undefined ? '' : type === 'json' ? JSON.stringify(value) : String(value)
    }
    const hintNode = h(doc, 'div', { class: 'oc-field-hint', role: 'status', text: hint })
    const actions = h(doc, 'div', { class: 'oc-field-actions' })
    field.append(control, hintNode, actions)
    const paint = (message, invalid = Boolean(message)) => {
      hintNode.textContent = message || hint
      if (invalid) { control.setAttribute('aria-invalid', 'true'); hintNode.setAttribute('data-tone', 'error') } else { control.removeAttribute('aria-invalid'); hintNode.removeAttribute('data-tone') }
    }
    function cancel() { drafts.delete(key); onChanged?.({}) }
    function paintActions() {
      actions.replaceChildren()
      if (drafts.has(key)) {
        actions.append(button(doc, '取消未完成输入', { className: 'oc-btn-xs', onClick: cancel }))
        if (draftState(key) === 'conflict') actions.append(button(doc, '以当前值重新采用', { variant: 'ghost', className: 'oc-btn-xs', onClick: () => rebaseDraft(key) }))
      }
      if (removable && value !== undefined && !drafts.has(key)) actions.append(button(doc, '移除字段', { variant: 'ghost', className: 'oc-btn-xs', onClick: () => write(path, REMOVE, value, control, key, paint, mine) }))
    }
    const parse = raw => {
      if (type === 'number') return typedValue(raw, 'number')
      if (type === 'boolean') return raw === 'true'
      if (type === 'json') return parseJson(raw)
      return raw
    }
    function applyRaw(raw) {
      if (!canWrite(path)) return
      if (!assertCurrent(mine)) { paint('原字段已改变或控件已过期；请重新打开角色后操作'); return }
      // An unfinished input keeps its ORIGINAL base; it never rebinds to a value that arrived later.
      const held = drafts.get(key)
      const base = held ? held.base : value
      if (held && !same(currentValue(path), base)) { held.conflict = true; paint(CONFLICT); paintActions(); onInvalid?.(CONFLICT); onChanged?.({ quiet: true }); return }
      let next
      try { next = parse(raw) } catch (error) {
        drafts.set(key, { raw, base, message: error.message }); paint(error.message); paintActions(); onChanged?.({ quiet: true }); return
      }
      const removing = choices && raw === '' && value === undefined ? false : choices && raw === '' && removable
      const target = removing ? REMOVE : next
      if (target !== REMOVE && same(next, currentValue(path))) { if (drafts.has(key)) { drafts.delete(key); paint(''); paintActions(); onChanged?.({ quiet: true }) } return }
      write(path, target, base, control, key, paint, mine)
    }
    control.addEventListener('input', () => { if (drafts.has(key)) drafts.get(key).raw = control.value })
    control.addEventListener('keydown', event => { if (event.key === 'Enter' && !rows && !isComposing(event)) { event.preventDefault(); applyRaw(control.value) } })
    control.addEventListener('change', () => applyRaw(control.value))
    if (draft && canWrite(path)) {
      const state = draftState(key)
      control.value = draft.raw
      paint(state === 'conflict' ? CONFLICT : state === 'unparseable' ? UNPARSEABLE_HINT : draft.message || '输入未完成 · 已保留')
    }
    if (draft && !canWrite(path)) paint('原未完成输入已保留；当前展示根配置生效值，可取消未完成输入。', false)
    paintActions()
    parent.append(field)
    return { field, control, value }
  }

  function addKey(parent, path, { label = '字段名', buttonLabel = '添加字段', placeholder = '新字段名' } = {}) {
    const mine = session
    const row = h(doc, 'div', { class: 'oc-list-add-row' })
    const input = h(doc, 'input', { class: 'oc-input mono', type: 'text', placeholder, 'aria-label': label, autocomplete: 'off', spellcheck: 'false' })
    const hint = h(doc, 'div', { class: 'oc-field-hint', role: 'status' })
    function add() {
      const name = input.value.trim()
      if (name === '') return
      if (!canWrite([...path, name])) return
      if (UNSAFE.has(name)) { onInvalid?.('不支持此字段名'); hint.textContent = '不支持此字段名'; return }
      // Blocked keys are judged per parent path (e.g. only direct acpAgents.<name> fields).
      if (blockedKeys(path).includes(name)) { const message = blockedMessage ? blockedMessage(name, path) : `不支持 ${name} 字段`; onInvalid?.(message); hint.textContent = message; return }
      if (!assertCurrent(mine)) { hint.textContent = '原字段已改变或控件已过期；请重新打开角色后操作'; return }
      const parentValue = currentValue(path)
      if (parentValue !== undefined && (typeof parentValue !== 'object' || parentValue === null || Array.isArray(parentValue))) { hint.textContent = '父字段不是对象，不能添加子字段'; return }
      if (parentValue && Object.hasOwn(parentValue, name)) { hint.textContent = '字段已存在'; return }
      let text
      try {
        // A missing parent object (e.g. an undeclared `env`) is created explicitly as `{}` first.
        text = parentValue === undefined ? editField(readText(), path, {}) : readText()
        text = editField(text, [...path, name], '')
      } catch (error) { onInvalid?.(error.message); hint.textContent = error.message; return }
      if (!commitText(text)) return
      onChanged?.({})
    }
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && !isComposing(event)) { event.preventDefault(); add() } })
    row.append(input, button(doc, buttonLabel, { variant: 'primary', onClick: add }))
    parent.append(row, hint)
    return { row, input }
  }

  // Generic editor for passthrough values: typed by JSON type, recursive for objects.
  function generic(parent, value, path, { depth = 0 } = {}) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const box = depth ? h(doc, 'details', { class: 'oc-card oc-card-elevated', open: true }) : h(doc, 'div', { class: 'oc-detail' })
      box.setAttribute('data-editor-group-path', JSON.stringify(path))
      if (depth) box.append(h(doc, 'summary', { class: 'oc-summary', text: `${path[path.length - 1]} {对象 · ${Object.keys(value).length} 键}` }))
      const inner = h(doc, 'div', { class: 'oc-detail' })
      for (const name of Object.keys(value)) {
        if (UNSAFE.has(name)) { inner.append(h(doc, 'div', { class: 'oc-field-hint', text: `${name}：不安全的对象键，仅可在原始 JSONC 中查看` })); continue }
        generic(inner, value[name], [...path, name], { depth: depth + 1 })
      }
      if (!UNSAFE.has(String(path[path.length - 1]))) addKey(inner, path, { label: `在 ${path.join('.')} 下添加字段` })
      box.append(inner); parent.append(box); return
    }
    const name = String(path[path.length - 1])
    if (value === undefined) return
    if (typeof value === 'number') return scalar(parent, path, { label: `${name} (number)`, type: 'number', removable: true, mono: true })
    if (typeof value === 'boolean') return scalar(parent, path, { label: `${name} (boolean)`, type: 'boolean', choices: [['true', 'true'], ['false', 'false']], removable: true })
    if (typeof value === 'string') return scalar(parent, path, { label: `${name} (string)`, rows: value.length > 60 || value.includes('\n') ? 3 : 0, removable: true, mono: true })
    if (Array.isArray(value) || (value !== null && typeof value === 'object')) return scalar(parent, path, { label: `${name} (${Array.isArray(value) ? 'array' : 'object'} · JSON)`, type: 'json', rows: 3, removable: true, mono: true, hint: '以完整 JSON 文本编辑；应用时整体替换该字段。' })
    return scalar(parent, path, { label: `${name} (null)`, type: 'json', rows: 0, removable: true, mono: true })
  }

  return { begin, current, currentValue, commitText, scalar, addKey, generic, assertCurrent, assertSession, draftConflict, draftState, rebaseDraft }
}
