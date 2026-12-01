// Tiny DOM helpers shared by the panel modules. No user data ever reaches innerHTML.
export const $ = (id, doc = document) => doc.getElementById(id)

export function h(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag)
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key === 'dataset') Object.assign(node.dataset, value)
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value)
    else if (['disabled', 'hidden', 'checked', 'open', 'value', 'selected', 'tabIndex', 'readOnly', 'required'].includes(key)) node[key] = value
    else node.setAttribute(key, String(value))
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    node.append(typeof child === 'string' ? doc.createTextNode(child) : child)
  }
  return node
}

export const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export const bytes = text => new TextEncoder().encode(text).length

export const isComposing = event => Boolean(event?.isComposing || event?.keyCode === 229)

// Badge tone helper: empty tone removes the attribute (neutral badge).
export function setTone(node, tone) {
  if (tone) node.setAttribute('data-tone', tone)
  else node.removeAttribute('data-tone')
}

export function badge(doc, text, tone) {
  const node = h(doc, 'span', { class: 'oc-badge', text })
  setTone(node, tone)
  return node
}

export function button(doc, label, { variant = '', className = '', title, onClick, disabled, ariaLabel, type = 'button' } = {}) {
  const classes = ['oc-btn', ...variant.split(' ').filter(Boolean).map(v => `oc-btn-${v}`), className].filter(Boolean).join(' ')
  const node = h(doc, 'button', { class: classes, type, title, 'aria-label': ariaLabel, onclick: onClick, disabled }, label)
  return node
}

export function banner(doc, tone, title, body, ...actions) {
  const main = h(doc, 'div', { class: 'oc-banner-main' },
    title ? h(doc, 'div', { class: 'oc-banner-title', text: title }) : null,
    body ? h(doc, 'div', { class: 'oc-banner-body' }, body) : null)
  const wrap = h(doc, 'div', { class: 'oc-banner' }, main)
  setTone(wrap, tone)
  if (actions.length) wrap.append(h(doc, 'div', { class: 'oc-banner-actions' }, actions))
  return wrap
}
