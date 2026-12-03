// Ordered list editor restored from the accepted prototype (mountOrderedList): literal
// entries with index, full text, up/down/remove per occurrence, filter that locks reorder,
// inline duplicate confirmation, batch paste preview, single-step undo with invalidation.
// Absent key, explicit [] and literal values stay distinct; nothing is trimmed or rewritten.
import { h, badge, button, isComposing } from './dom.js'
import { parseNative } from './model.js'
import { sourceFieldValue, editField } from './fields.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export const literal = item => typeof item === 'string' ? item : JSON.stringify(item)
const REMOVE = Symbol('remove-field')
const addInputs = {}
export const focusAddInput = listKey => { addInputs[listKey]?.focus?.() }

export function mountOrderedList(container, {
  listKey, path, title, subtitle = '', placeholder = '', ctx, onChanged, onInvalid, doc = document,
  removable = true, addLabel = '添加',
}) {
  const state = ctx.listState
  const st = state[listKey] || (state[listKey] = { filter: '', batchOpen: false, batchText: '', pendingDup: null })
  const baseValue = currentValue()
  const known = typeof ctx.known === 'function' ? ctx.known(path) : []

  function currentValue() { return ctx.displayValue ? ctx.displayValue(path) : sourceFieldValue(parseNative(ctx.text), path) }

  function guard() {
    if (ctx.canWrite && !ctx.canWrite(path)) return false
    if (ctx.isCurrent && !ctx.isCurrent()) { onInvalid?.('列表已改变或控件已过期；请重新打开后操作'); return false }
    if (same(currentValue(), baseValue)) return true
    onInvalid?.('列表已改变或控件已过期；请重新打开后操作')
    return false
  }
  function editList(reason) {
    if (ctx.undo && ctx.undo.listKey === listKey) ctx.setUndo(null, `${reason}后列表已改变，先前的单步撤销记录已失效。`)
  }
  // Array operations need a real array. A malformed value (e.g. skills: 42 or args: {}) is shown
  // as-is and never treated as [] — no handler may reach findIndex/some/spread on it.
  const malformed = live => live !== undefined && !Array.isArray(live)
  function arrayGuard() {
    if (!guard()) return false
    if (malformed(currentValue())) { onInvalid?.('字段值不是数组，不能进行列表操作；请在“原始 JSONC”中修正。'); return false }
    return true
  }
  function commit(next) {
    if (ctx.canWrite && !ctx.canWrite(path)) return false
    try {
      return ctx.commit(next === REMOVE ? editField(ctx.text, path, undefined, { remove: true }) : editField(ctx.text, path, next)) !== false
    } catch (error) { onInvalid?.(error.message); return false }
  }

  const countBadge = badge(doc, '', '')
  const batchToggle = button(doc, '批量粘贴', { className: 'oc-btn-xs', onClick: () => { st.batchOpen = !st.batchOpen; onChanged?.({}) } })
  const headRight = h(doc, 'div', { class: 'oc-row' })
  const removeButton = removable && baseValue !== undefined ? button(doc, '移除字段', {
    variant: 'ghost', className: 'oc-btn-xs', title: '从 JSONC 中移除此数组（恢复为省略键）',
    onClick: () => { editList('移除字段'); if (arrayGuard() && commit(REMOVE)) onChanged?.({}) },
  }) : null
  if (removeButton) headRight.append(removeButton)
  headRight.append(batchToggle)
  const card = h(doc, 'div', { class: 'oc-card', 'data-list': listKey },
    h(doc, 'div', { class: 'oc-card-head' },
      h(doc, 'div', null, h(doc, 'h3', { class: 'oc-card-title' }, title, ' ', countBadge),
        subtitle ? h(doc, 'p', { class: 'oc-card-desc', text: subtitle }) : null),
      headRight))
  const body = h(doc, 'div', { class: 'oc-detail', style: undefined })
  card.append(body)

  const addInput = h(doc, 'input', {
    class: 'oc-input', type: 'text', placeholder, 'aria-label': `新增 ${title}`, list: `${listKey}-known`,
    autocomplete: 'off', spellcheck: 'false',
  })
  addInputs[listKey] = addInput
  addInput.addEventListener('keydown', event => { if (event.key === 'Enter' && !isComposing(event)) { event.preventDefault(); tryAdd(addInput.value) } })
  const datalist = h(doc, 'datalist', { id: `${listKey}-known` }, ...[...new Set(known)].map(value => h(doc, 'option', { value })))
  const addButton = button(doc, addLabel, { variant: 'primary', onClick: () => tryAdd(addInput.value) })

  function tryAdd(raw) {
    if (raw === '') return
    if (!arrayGuard()) { onChanged?.({}); return }
    const live = currentValue() ?? []
    const existing = live.findIndex(item => same(item, raw))
    if (existing >= 0) { st.pendingDup = { listKey, value: raw, existingIndex: existing }; onChanged?.({ focusAdd: listKey }); return }
    editList('追加条目')
    if (commit([...live, raw])) onChanged?.({ focusAdd: listKey })
  }

  const filterInput = h(doc, 'input', {
    class: 'oc-input oc-list-filter', type: 'search', placeholder: `筛选 ${title}（不影响实际顺序）`,
    'aria-label': `筛选 ${title}`, value: st.filter,
  })
  const lockBadge = badge(doc, '筛选中已锁定排序，防止误改隐藏项位置', 'warning')
  lockBadge.hidden = true
  filterInput.addEventListener('input', () => { st.filter = filterInput.value; renderRows() })
  const listBox = h(doc, 'div', { class: 'oc-ordered-list', role: 'list', 'aria-label': title })
  const toolbar = h(doc, 'div', { class: 'oc-list-toolbar' }, filterInput, lockBadge)

  const batchText = h(doc, 'textarea', { class: 'oc-textarea', rows: '3', 'aria-label': `批量粘贴 ${title}`,
    placeholder: '例如:\nlark-doc\nlark-wiki\n!yogo-products' })
  batchText.value = st.batchText
  const batchPreview = h(doc, 'div', { class: 'oc-batch-preview' })
  const batchCount = h(doc, 'span', { class: 'oc-small oc-muted' })
  const batchCommit = button(doc, '批量追加 (0)', { className: 'oc-btn-xs', variant: 'primary', disabled: true })
  // Explicit cancel for a batch: clears the kept text and folds the box (the only way besides a
  // successful append to drop it).
  const batchClear = button(doc, '清空', { variant: 'ghost', className: 'oc-btn-xs', title: '清空尚未追加的批量文本并收起', onClick: () => { st.batchText = ''; st.batchOpen = false; onChanged?.({}) } })
  const batchBox = h(doc, 'div', { class: 'oc-batch-box' },
    h(doc, 'div', { class: 'oc-small oc-muted', text: '每行一条，原样保留各行前后空格与重复项（仅跳过完全空白的换行隔断）：' }),
    batchText, batchPreview,
    h(doc, 'div', { class: 'oc-row', style: undefined }, batchCount, h(doc, 'span', { class: 'oc-spacer' }), batchClear, batchCommit))

  function batchLines() { return batchText.value.split(/\r?\n/).filter(line => line.length > 0) }
  function renderBatchPreview() {
    const rawLines = batchText.value.split(/\r?\n/)
    const lines = rawLines.filter(line => line.length > 0)
    const liveValue = currentValue()
    const live = Array.isArray(liveValue) ? liveValue : []
    const skipped = rawLines.length - lines.length
    let duplicates = 0, paddedCount = 0
    batchPreview.replaceChildren()
    if (!lines.length) batchPreview.append(h(doc, 'span', { class: 'oc-small oc-muted', text: '预览区：输入后实时显示即将追加的条目。' }))
    lines.forEach((line, index) => {
      const padded = /^\s|\s$/.test(line)
      const duplicate = live.some(item => same(item, line)) || lines.indexOf(line) !== index
      if (padded) paddedCount += 1
      if (duplicate) duplicates += 1
      const token = h(doc, 'span', { class: 'oc-batch-token' }, padded ? '␣ ' : null, JSON.stringify(line))
      if (padded) token.title = '包含前导或尾随空格，将原样保留'
      batchPreview.append(token, duplicate ? badge(doc, '重复', 'warning') : null)
    })
    batchCount.textContent = lines.length
      ? `${lines.length} 项 · 跳过 ${skipped} 空行 · ${duplicates} 重复 · ${paddedCount} 项含首尾空白 · 保留顺序与字面空格`
      : '尚未输入'
    batchCommit.textContent = `批量追加 (${lines.length})`
    batchCommit.disabled = lines.length === 0
  }
  // Every keystroke enters the page state, so folding the box or switching roles keeps the text.
  batchText.addEventListener('input', () => { st.batchText = batchText.value; renderBatchPreview() })
  batchCommit.addEventListener('click', () => {
    const lines = batchLines()
    if (!lines.length) return
    if (!arrayGuard()) { onChanged?.({}); return }
    editList('批量追加')
    // arrayGuard() has excluded a malformed value; an omitted key (undefined) is a legal starting
    // point and is treated as an empty array, so the array is created only by a successful append.
    const live = currentValue() ?? []
    if (commit([...live, ...lines])) { st.batchText = ''; st.batchOpen = false; onChanged?.({}) }
  })

  function renderRows() {
    const live = currentValue()
    const filter = st.filter.trim().toLowerCase()
    const filtering = filter.length > 0
    lockBadge.hidden = !filtering
    if (malformed(live)) {
      countBadge.textContent = '类型错误 · 非数组'
      setToneLocal(countBadge, 'error')
      listBox.replaceChildren()
      listBox.append(h(doc, 'div', { class: 'oc-diff-empty', role: 'alert', text: `原值 ${JSON.stringify(live)} · 不是数组，列表操作已停用。` }))
      return
    }
    const items = Array.isArray(live) ? live : []
    countBadge.textContent = items.length ? `${items.length} 项 · 显式数组` : live !== undefined ? '0 项 · 显式空数组 []' : '未设置 · 省略键'
    setToneLocal(countBadge, items.length ? 'success' : live !== undefined ? 'warning' : '')
    listBox.replaceChildren()
    if (live === undefined) { listBox.append(h(doc, 'div', { class: 'oc-diff-empty', text: '未设置：JSONC 中省略此键，添加条目后才写入数组。' })); return }
    if (!items.length) { listBox.append(h(doc, 'div', { class: 'oc-diff-empty', text: '显式空数组 (`[]`)。' })); return }
    const counts = new Map()
    for (const item of items) counts.set(literal(item), (counts.get(literal(item)) || 0) + 1)
    const visible = items.map((item, index) => ({ item, index })).filter(({ item }) => literal(item).toLowerCase().includes(filter))
    if (!visible.length) { listBox.append(h(doc, 'div', { class: 'oc-diff-empty', text: '无匹配条目；清空筛选可查看全部顺序。' })); return }
    for (const { item, index } of visible) {
      const shown = literal(item)
      const row = h(doc, 'div', { class: 'oc-ordered-row', 'data-occ-id': index },
        h(doc, 'div', { class: 'oc-ordered-main' },
          h(doc, 'span', { class: 'oc-row-index', text: `#${index + 1}` }),
          h(doc, 'span', { class: 'oc-row-value', text: shown }),
          typeof item === 'string' && /^\s|\s$/.test(item) ? badge(doc, '保留首尾空格', 'warning') : null,
          counts.get(shown) > 1 ? badge(doc, '重复条目') : null),
        h(doc, 'div', { class: 'oc-row-controls' },
          icon('↑', '上移', `上移 ${shown}`, filtering || index === 0, () => move(index, -1)),
          icon('↓', '下移', `下移 ${shown}`, filtering || index === items.length - 1, () => move(index, 1)),
          icon('✕', '移除此项', `移除 ${shown}`, false, () => remove(index), true)))
      listBox.append(row)
    }
  }
  function setToneLocal(node, tone) { if (tone) node.setAttribute('data-tone', tone); else node.removeAttribute('data-tone') }
  function icon(glyph, title, ariaLabel, disabled, onClick, danger = false) {
    return h(doc, 'button', { class: `oc-icon-btn${danger ? ' oc-icon-btn-danger' : ''}`, type: 'button', title, 'aria-label': ariaLabel, disabled, onclick: onClick }, glyph)
  }
  function move(index, delta) {
    if (!arrayGuard()) { onChanged?.({}); return }
    const items = currentValue()
    const target = index + delta
    if (!Array.isArray(items) || target < 0 || target >= items.length) return
    const next = [...items]; [next[index], next[target]] = [next[target], next[index]]
    editList('移动条目')
    if (commit(next)) onChanged?.({})
  }
  function remove(index) {
    if (!arrayGuard()) { onChanged?.({}); return }
    const items = currentValue()
    if (!Array.isArray(items) || index >= items.length) return
    editList('移除条目')
    const entry = items[index], after = items.filter((_, i) => i !== index)
    if (commit(after)) { ctx.setUndo({ listKey, index, entry, after }, ''); onChanged?.({}) }
  }

  function render() {
    body.replaceChildren()
    const live = currentValue()
    if (malformed(live)) {
      // Malformed value: keep it verbatim, say so, and offer only the raw entry — no array controls
      // are mounted at all (not even hidden) until the value is an array again.
      if (removeButton) removeButton.remove()
      batchToggle.remove()
      countBadge.textContent = '类型错误 · 非数组'
      setToneLocal(countBadge, 'error')
      body.append(h(doc, 'div', { class: 'oc-banner', 'data-tone': 'error', role: 'alert' },
        h(doc, 'div', { class: 'oc-banner-main' },
          h(doc, 'div', { class: 'oc-banner-title', text: `${path.join('.')} 不是数组（实际为 ${live === null ? 'null' : typeof live}）` }),
          h(doc, 'div', { class: 'oc-banner-body' }, '原值 ', h(doc, 'code', { class: 'mono', text: JSON.stringify(live) }),
            ' 已原样保留；在显式修正前不能添加、移动、移除或批量追加。请在“原始 JSONC”中改为数组或删除该键。')),
        h(doc, 'div', { class: 'oc-banner-actions' }, button(doc, '打开原始 JSONC', { className: 'oc-btn-xs', onClick: () => ctx.openRaw?.() }))))
      body.append(listBox)
      renderRows()
      return
    }
    if (removeButton) { headRight.prepend(removeButton); removeButton.hidden = false }
    headRight.append(batchToggle)
    batchToggle.hidden = false
    batchToggle.textContent = st.batchOpen ? '收起批量粘贴' : '批量粘贴'
    if (ctx.undo && ctx.undo.listKey === listKey) {
      const undo = ctx.undo
      body.append(h(doc, 'div', { class: 'oc-banner', 'data-tone': 'info', role: 'status' },
        h(doc, 'div', { class: 'oc-banner-main' },
          h(doc, 'div', { class: 'oc-banner-title', text: `已移除第 ${undo.index + 1} 项` }),
          h(doc, 'div', { class: 'oc-banner-body mono', text: `${JSON.stringify(literal(undo.entry))}（私有草稿单步撤销，仅本次面板会话有效）` })),
        h(doc, 'div', { class: 'oc-banner-actions' }, button(doc, '撤销移除', { variant: 'primary', className: 'oc-btn-xs', onClick: undoRemove }))))
    } else if (ctx.undoMsg) {
      body.append(h(doc, 'div', { class: 'oc-banner', 'data-tone': 'warning' },
        h(doc, 'div', { class: 'oc-banner-body', text: ctx.undoMsg }),
        h(doc, 'div', { class: 'oc-banner-actions' }, button(doc, '知道了', { variant: 'ghost', className: 'oc-btn-xs', onClick: () => { ctx.setUndo(null, ''); onChanged?.({}) } }))))
    }
    body.append(h(doc, 'div', { class: 'oc-list-add-row' }, addInput, datalist, addButton))
    // A pending duplicate question only applies while the referenced occurrence is still in the
    // current value: an omitted key or a shifted list makes the question obsolete, so it is dropped
    // here (nothing is written) instead of claiming a duplicate that no longer exists.
    const pending = st.pendingDup && st.pendingDup.listKey === listKey ? st.pendingDup : null
    if (pending && !(Array.isArray(live) && same(live[pending.existingIndex], pending.value))) {
      st.pendingDup = null
    } else if (pending) {
      body.append(h(doc, 'div', { class: 'oc-inline-confirm', role: 'alert' },
        h(doc, 'span', null, '已存在相同条目 ', h(doc, 'code', { class: 'mono', text: JSON.stringify(pending.value) }), `（第 ${pending.existingIndex + 1} 项）。是否仍要保留重复条目并追加？`),
        h(doc, 'div', { class: 'oc-row' },
          button(doc, '追加重复项', { variant: 'primary', className: 'oc-btn-xs', onClick: () => {
            if (!arrayGuard()) { onChanged?.({}); return }
            const liveItems = currentValue() ?? []
            if (!same(liveItems[pending.existingIndex], pending.value)) {
              // The occurrence the question referred to is gone (e.g. the key became omitted): the
              // confirmation is void, so nothing is appended from a premise that no longer holds.
              st.pendingDup = null
              onInvalid?.('列表已改变，重复确认已失效；请重新添加。')
              onChanged?.({ focusAdd: listKey })
              return
            }
            editList('追加重复条目')
            st.pendingDup = null
            if (commit([...liveItems, pending.value])) onChanged?.({ focusAdd: listKey })
          } }),
          button(doc, '取消', { className: 'oc-btn-xs', onClick: () => { st.pendingDup = null; onChanged?.({ focusAdd: listKey }) } }))))
    }
    if (st.batchOpen) body.append(batchBox)
    if ((Array.isArray(live) && live.length) || st.filter) body.append(toolbar)
    body.append(listBox)
    renderRows()
    if (st.batchOpen) renderBatchPreview()
  }
  function undoRemove() {
    const undo = ctx.undo
    if (!undo || undo.listKey !== listKey) return
    if (!arrayGuard()) { onChanged?.({}); return }
    const live = currentValue()
    if (!same(live, undo.after)) { ctx.setUndo(null, '列表已被其他更改替代，撤销不可用。'); onChanged?.({}); return }
    ctx.setUndo(null, '')
    const next = [...live]; next.splice(Math.min(undo.index, next.length), 0, undo.entry)
    if (commit(next)) onChanged?.({})
  }

  render()
  if (container) container.append(card)
  return { card, renderRows, addInput, filterInput }
}
