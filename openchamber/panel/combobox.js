// Free-text combobox restored from the accepted prototype (mountCombobox): inline popup,
// suggestion list, long literal readout, optional "清除键". Keyboard contract: the first
// ArrowDown activates the FIRST option, the first ArrowUp the LAST; IME composition never
// intercepts keys; Enter on a free text keeps the text unchanged.
import { h, isComposing, setTone } from './dom.js'

const mounted = []
export const resetCombos = () => { mounted.length = 0 }
export const refreshCombos = () => { for (const combo of mounted) combo.refresh() }

export function mountCombobox(container, {
  id, label, value, allowClear = false, placeholder = '', options, describe, onApply, onClear, onBrowse,
  emptyText = '无匹配建议；可直接回车保留自由文本。', popupTitle = '', doc = document, disabled = false,
}) {
  let current = value
  let open = false
  let active = -1
  let composing = false
  let filtered = []
  let optionNodes = []
  let filterQuery = ''

  const status = h(doc, 'span', { class: 'oc-badge' })
  const field = h(doc, 'div', { class: 'oc-field' },
    h(doc, 'div', { class: 'oc-field-label-row' },
      h(doc, 'label', { class: 'oc-field-label', for: id, id: `${id}-label`, text: label }), status))
  const input = h(doc, 'input', {
    class: 'oc-combo-input', id, type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder,
    role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': `${id}-listbox`,
    'aria-labelledby': `${id}-label`, 'aria-disabled': disabled ? 'true' : 'false',
  })
  input.value = current ?? ''
  input.disabled = disabled
  const toggle = h(doc, 'button', { class: 'oc-combo-toggle', type: 'button', 'aria-label': `${label} 建议列表` }, '▾')
  toggle.disabled = disabled
  const clearBtn = allowClear
    ? h(doc, 'button', { class: 'oc-btn oc-btn-xs oc-btn-ghost', type: 'button', title: '从 JSONC 中移除此字段（保持未设置状态）' }, '清除键')
    : null
  const box = h(doc, 'div', { class: 'oc-combo-box' }, input, toggle, clearBtn)
  const long = h(doc, 'div', { class: 'oc-combo-long-preview', hidden: true })
  const head = h(doc, 'div', { class: 'oc-popup-head' }, h(doc, 'span', { text: popupTitle }))
  const list = h(doc, 'div', { class: 'oc-popup-list', role: 'listbox', id: `${id}-listbox`, 'aria-labelledby': `${id}-label` })
  const popup = h(doc, 'div', { class: 'oc-popup', hidden: true }, head, list)
  const combo = h(doc, 'div', { class: 'oc-combo' }, box, long, popup)
  field.append(combo)

  function updateBadges() {
    const info = describe ? describe(current) : { tone: '', text: '' }
    status.textContent = info.text || ''
    setTone(status, info.tone || '')
    if (info.long) { long.textContent = info.long; long.hidden = false } else long.hidden = true
    if (clearBtn) clearBtn.disabled = disabled || current === undefined
  }

  function renderOptions() {
    const query = filterQuery.trim().toLowerCase()
    const all = typeof options === 'function' ? options() : options
    filtered = all.filter(item => `${item.id} ${item.provider || ''} ${item.note || ''}`.toLowerCase().includes(query))
    const exact = filtered.some(item => item.id === input.value)
    if (query && !exact) filtered.push({ id: input.value, note: '使用当前自由文本（不经目录改写）', custom: true })
    list.replaceChildren()
    optionNodes = []
    if (!filtered.length) {
      list.append(h(doc, 'div', { class: 'oc-popup-empty', text: all.length ? '无匹配建议；可直接回车保留自由文本。' : emptyText }))
      active = -1
      return
    }
    if (active >= filtered.length) active = -1
    filtered.forEach((item, index) => {
      const option = h(doc, 'button', {
        class: 'oc-option', type: 'button', role: 'option', id: `${id}-opt-${index}`,
        'aria-selected': item.id === current ? 'true' : 'false',
        onmousedown: event => event.preventDefault(),
        onmouseenter: () => { active = index; refreshActive() },
        onclick: () => applyChoice(item),
      },
        h(doc, 'span', { class: 'oc-option-main' }, h(doc, 'span', { class: 'oc-option-id', text: item.id }),
          item.note ? h(doc, 'span', { class: 'oc-option-meta', text: item.note }) : null),
        item.badge ? h(doc, 'span', { class: 'oc-badge', 'data-tone': item.tone || 'info', text: item.badge }) : null)
      list.append(option)
      optionNodes.push(option)
    })
    refreshActive()
  }

  function refreshActive() {
    optionNodes.forEach((node, index) => {
      if (index === active) node.setAttribute('data-active', 'true')
      else node.removeAttribute('data-active')
    })
    if (open && active >= 0 && filtered[active]) {
      input.setAttribute('aria-activedescendant', `${id}-opt-${active}`)
      optionNodes[active]?.scrollIntoView?.({ block: 'nearest' })
    } else input.removeAttribute('aria-activedescendant')
  }

  function openPopup() {
    open = true
    filterQuery = ''
    popup.hidden = false
    input.setAttribute('aria-expanded', 'true')
    renderOptions()
  }
  function closePopup() {
    open = false
    active = -1
    popup.hidden = true
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
  }

  function applyChoice(item) {
    input.value = item.id
    current = item.id
    closePopup()
    updateBadges()
    onApply(item.id, { control: input })
    // A full re-render may have replaced this input; a detached node cannot take focus.
    if (input.isConnected !== false) input.focus()
  }

  function move(delta) {
    if (!open) openPopup()
    const count = filtered.length
    if (!count) return
    if (active < 0) active = delta > 0 ? 0 : count - 1
    else active = (active + delta + count) % count
    refreshActive()
  }

  function commitLive() {
    current = input.value
    filterQuery = input.value
    updateBadges()
    onApply(input.value, { liveTyping: true, control: input })
    if (open) renderOptions()
  }

  input.addEventListener('compositionstart', () => { composing = true })
  input.addEventListener('compositionend', () => { composing = false; commitLive() })
  input.addEventListener('input', () => { if (composing) return; commitLive() })
  input.addEventListener('focus', openPopup)
  input.addEventListener('click', () => { if (!open) openPopup() })
  input.addEventListener('keydown', event => {
    if (composing || isComposing(event)) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      if (active >= 0 && filtered[active]) applyChoice(filtered[active])
      else closePopup()
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      closePopup()
    } else if (event.key === 'Tab') closePopup()
  })
  input.addEventListener('focusout', event => {
    if (combo.contains && event.relatedTarget && combo.contains(event.relatedTarget)) return
    closePopup()
  })
  toggle.addEventListener('mousedown', event => event.preventDefault())
  toggle.addEventListener('click', () => {
    if (open) closePopup()
    else { openPopup(); input.focus() }
  })
  const browse = onBrowse ? h(doc, 'button', { class: 'oc-btn oc-btn-xs oc-btn-ghost', type: 'button' }, '浏览完整目录') : null
  if (browse) {
    browse.addEventListener('click', () => { closePopup(); onBrowse({ control: input, toggle, browse, apply: item => { input.value = item.id; current = item.id; updateBadges(); onApply(item.id, { control: input }) } }) })
    head.append(browse)
  }
  if (clearBtn) clearBtn.addEventListener('click', () => { closePopup(); onClear({ control: input }) })

  const api = {
    id, field, input, toggle, status,
    setValue(next) { current = next; input.value = next ?? ''; updateBadges(); if (open) renderOptions() },
    refresh() { if (open) renderOptions(); updateBadges() },
    close: closePopup,
    open: openPopup,
    focus() { input.focus() },
    get value() { return current },
  }
  mounted.push(api)
  updateBadges()
  if (container) container.append(field)
  return api
}
