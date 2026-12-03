// Test harness for openchamber/panel: executes the real panel modules (dom.js, combobox.js,
// lists.js, diff.js, editor.js, diagnostics.js, app.js) against the real index.html with a
// minimal DOM stub. Host/theme vendors and browser globals are injected. Every test drives the
// UI through real event handlers (dispatchEvent), never through source regexes.
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
export const panelDir = path.resolve(here, '../openchamber/panel')

export function makeEvent(type, init = {}) {
  const event = { type, defaultPrevented: false, target: null, currentTarget: null, bubbles: false, ...init }
  event.preventDefault = () => { event.defaultPrevented = true }
  event.stopImmediatePropagation = () => { event.stopped = true }
  return event
}

export class Element {
  constructor(tag = 'div', doc = null) {
    this.tagName = String(tag).toUpperCase()
    this.ownerDocument = doc
    this.children = []
    this.parentNode = null
    this.dataset = {}
    this.attributes = {}
    this.listeners = {}
    this.value = ''
    this.hidden = false
    this.disabled = false
    this.className = ''
    this.id = ''
    this.open = false
    this.focused = false
    this.textContent = ''
    this.style = {}
  }
  get classList() {
    const self = this
    return {
      add: (...c) => { self.className = [...new Set([...self.className.split(/\s+/).filter(Boolean), ...c])].join(' ') },
      remove: (...c) => { self.className = self.className.split(/\s+/).filter(x => x && !c.includes(x)).join(' ') },
      contains: c => self.className.split(/\s+/).includes(c),
    }
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node === null || node === undefined || node === false) continue
      if (typeof node === 'string') { this.children.push({ textNode: true, textContent: node, tagName: '#text', parentNode: this, children: [], dataset: {} }); continue }
      if (node.parentNode) node.parentNode.removeChild(node)
      node.parentNode = this
      this.children.push(node)
    }
  }
  appendChild(node) { this.append(node); return node }
  prepend(node) { if (node.parentNode) node.parentNode.removeChild(node); node.parentNode = this; this.children.unshift(node) }
  replaceChildren(...nodes) { for (const child of this.children) child.parentNode = null; this.children = []; this.append(...nodes) }
  removeChild(node) { const index = this.children.indexOf(node); if (index >= 0) { this.children.splice(index, 1); node.parentNode = null } return node }
  remove() { if (this.parentNode) this.parentNode.removeChild(this) }
  insertBefore(node, reference) {
    if (node.parentNode) node.parentNode.removeChild(node)
    const index = this.children.indexOf(reference)
    if (index < 0) this.append(node)
    else { node.parentNode = this; this.children.splice(index, 0, node) }
    return node
  }
  get lastChild() { return this.children.at(-1) ?? null }
  get firstChild() { return this.children[0] ?? null }
  get lastElementChild() { return this.children.filter(c => !c.textNode).at(-1) ?? null }
  setAttribute(name, value) { this.attributes[name] = String(value); if (name === 'id') this.id = String(value) }
  getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null }
  removeAttribute(name) { delete this.attributes[name]; if (name === 'id') this.id = '' }
  hasAttribute(name) { return Object.hasOwn(this.attributes, name) }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(item => item !== fn) }
  dispatchEvent(event) {
    event.currentTarget = this
    if (!event.target) event.target = this
    const list = this.listeners[event.type] || []
    for (const fn of [...list]) { fn.call(this, event); if (event.stopped) break }
    return !event.defaultPrevented
  }
  contains(node) { while (node) { if (node === this) return true; node = node.parentNode } return false }
  focus() {
    if (this.disabled) return
    // DOM semantics: focusing a node that is no longer connected to the document is a no-op.
    if (this.isConnected === false) return
    const doc = this.ownerDocument
    const wasActive = doc && doc.activeElement === this
    if (doc && !wasActive) {
      const previous = doc.activeElement
      doc.activeElement = this
      if (previous && typeof previous.dispatchEvent === 'function') previous.dispatchEvent(makeEvent('focusout', { relatedTarget: this }))
      previous && (previous.focused = false)
    }
    this.focused = true
    if (!wasActive) this.dispatchEvent(makeEvent('focus'))
  }
  blur() {
    if (this.ownerDocument && this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null
    this.focused = false
  }
  click() { if (this.disabled) return false; return this.dispatchEvent(makeEvent('click')) }
  showModal() { this.open = true }
  close() {
    if (!this.open) return
    this.open = false
    if (this.ownerDocument?.deferClose) this.ownerDocument.deferClose(() => this.dispatchEvent(makeEvent('close')))
    else this.dispatchEvent(makeEvent('close'))
  }
  querySelector() { return null }
  querySelectorAll() { return [] }
  scrollIntoView() {}
  select() {}
  setSelectionRange() {}
  getRootNode() { return this.ownerDocument }
  get isConnected() {
    let node = this
    while (node.parentNode) node = node.parentNode
    return Boolean(this.ownerDocument?.roots?.includes(node))
  }
}

export const descendants = node => [node, ...(node.children || []).flatMap(descendants)]
export const content = node => descendants(node).filter(item => !item.textNode).flatMap(item => [item.textContent, ...(item.children || []).filter(c => c.textNode).map(c => c.textContent)]).filter(Boolean).join('\n')
export const byClass = (root, cls) => descendants(root).filter(node => node.className && String(node.className).split(/\s+/).includes(cls))
export const byTag = (root, tag) => descendants(root).filter(node => node.tagName === String(tag).toUpperCase())
export const byText = (root, tag, text) => byTag(root, tag).find(node => node.textContent === text || content(node) === text)
export const buttons = (root, label) => descendants(root).filter(node => node.tagName === 'BUTTON' && (node.textContent === label || content(node).trim() === label))
export const button = (root, label) => buttons(root, label)[0]
// Bounded node summary. Never hand a harness Element to assert.equal/deepEqual: a failed
// strict comparison would diff a cyclic object graph (see memory-incident/findings.md).
export const describeNode = node => {
  if (node === null || node === undefined) return String(node)
  if (node.textNode) return `#text(${JSON.stringify(String(node.textContent).slice(0, 40))})`
  return `<${String(node.tagName).toLowerCase()}${node.id ? `#${node.id}` : ''}${node.className ? `.${String(node.className).trim().split(/\s+/).join('.')}` : ''}>`
}
for (const target of [Element.prototype]) target[Symbol.for('nodejs.util.inspect.custom')] = function () { return describeNode(this) }
export const sameNode = (actual, expected, message = '') => assert.ok(actual === expected, `${message}${message ? ': ' : ''}expected ${describeNode(expected)}, got ${describeNode(actual)}`)
export const absentNode = (actual, message = '') => assert.ok(actual === undefined || actual === null, `${message}${message ? ': ' : ''}expected no node, got ${describeNode(actual)}`)
export const hasClass = (node, cls) => Boolean(node && String(node.className).split(/\s+/).includes(cls))

export function setValue(control, value, { input = true, change = false } = {}) {
  control.value = value
  if (input) control.dispatchEvent(makeEvent('input'))
  if (change) control.dispatchEvent(makeEvent('change'))
}
export const press = (control, key, init = {}) => control.dispatchEvent(makeEvent('keydown', { key, ...init }))

export async function readHtml() { return readFile(path.join(panelDir, 'index.html'), 'utf8') }

// The service's machine checks, in the order native-workbench.mjs reports them.
export const CHECK_CODES = ['sourceValidated', 'candidateCompiled', 'targetBound', 'promptAssetsChecked', 'behaviorReadable', 'recoveryClear', 'writeSwitch']
export const checksReply = (failed = []) => CHECK_CODES.map(code => ({ code, status: failed.includes(code) ? 'failed' : 'passed' }))

// ---- module loader ----
const cache = new Map()
async function loadModule(file, ctx) {
  const full = path.resolve(file)
  if (cache.has(full)) return cache.get(full)
  let source = await readFile(full, 'utf8')
  const imports = []
  source = source.replace(/^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]\s*;?\s*$/gm, (_, names, spec) => {
    for (const raw of names.split(',')) {
      const [imported, local = imported] = raw.trim().split(/\s+as\s+/)
      if (imported) imports.push({ imported: imported.trim(), local: local.trim(), spec })
    }
    return ''
  })
  if (/^import\s/m.test(source)) throw new Error(`unsupported import form in ${full}`)
  const exports = []
  source = source.replace(/^export\s+(async\s+function|function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kind, name) => { exports.push(name); return `${kind} ${name}` })
  source = source.replace(/^export\s*\{([^}]*)\}\s*;?/gm, (_, names) => { for (const raw of names.split(',')) { const [from, local = from] = raw.trim().split(/\s+as\s+/); if (from) exports.push(`${local.trim()}:${from.trim()}`) } return '' })
  const deps = {}
  for (const item of imports) {
    const target = path.resolve(path.dirname(full), item.spec)
    const override = ctx.overrides[target]
    let loaded
    if (override?.__stub) loaded = override
    else {
      loaded = item.spec.startsWith('.') ? await loadModule(target, ctx) : await import(pathToFileURL(target).href)
      if (override) loaded = { ...loaded, ...override }
    }
    if (!(item.imported in loaded)) throw new Error(`${full} imports missing export ${item.imported} from ${item.spec}`)
    deps[item.local] = loaded[item.imported]
  }
  const globals = ['document', 'window', 'localStorage', 'setInterval', 'setTimeout', 'clearTimeout', 'clearInterval', 'TextEncoder', 'structuredClone', 'crypto', 'console']
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  const body = `${source}\nreturn { ${exports.map(name => name.includes(':') ? name : `${name}:${name}`).join(', ')} }`
  const module = await new AsyncFunction(...Object.keys(deps), ...globals, body)(...Object.values(deps), ...globals.map(name => ctx.globals[name]))
  cache.set(full, module)
  return module
}

export async function harness(options = {}) {
  cache.clear()
  const html = await readHtml()
  const elements = {}
  for (const [, id] of html.matchAll(/id="([^"]+)"/g)) elements[id] = new Element('div')
  const document = {
    roots: Object.values(elements),
    documentElement: Object.assign(new Element('html'), { style: { setProperty() {} }, dataset: {} }),
    activeElement: null,
    deferClose: options.deferClose || null,
    createElement(tag) { return new Element(tag, this) },
    createTextNode(text) { return { textNode: true, textContent: String(text), tagName: '#text', children: [], dataset: {}, [Symbol.for('nodejs.util.inspect.custom')]() { return describeNode(this) } } },
    getElementById(id) {
      if (elements[id]) return elements[id]
      for (const root of Object.values(elements)) { const found = descendants(root).find(node => node.id === id); if (found) return found }
      return null
    },
    querySelector() { return null },
    querySelectorAll(selector) {
      const attr = /^\[([^\]]+)\]$/.exec(selector)?.[1]
      return attr ? [...new Set(this.roots.flatMap(descendants))].filter(node=>node.hasAttribute?.(attr)) : []
    },
    addEventListener() {},
  }
  // Static markup is part of the document tree, exactly like parsed DOM nodes.
  for (const node of Object.values(elements)) node.ownerDocument = document
  const calls = [], timers = [], intervals = [], events = {}, storage = options.storage ?? new Map()
  let directoryListener = null
  // Host storage bridge (vendor/host.js `host.storage`), backed by a Map. `hostStorage` overrides it:
  // 'missing' (no bridge at all), 'fail' (every call rejects) or an object of methods to wrap.
  const hostStore = options.hostStore ?? new Map()
  const bridge = {
    get: async key => hostStore.get(key),
    set: async (key, value) => { hostStore.set(key, structuredClone(value)) },
    delete: async key => { hostStore.delete(key) },
    keys: async () => [...hostStore.keys()],
  }
  const hostStorage = options.hostStorage === 'missing' ? undefined
    : options.hostStorage === 'fail' ? Object.fromEntries(['get', 'set', 'delete', 'keys'].map(name => [name, async () => { throw new Error('STORAGE_UNAVAILABLE') }]))
      : options.hostStorage && typeof options.hostStorage === 'object' ? { ...bridge, ...options.hostStorage } : bridge
  const snapshot = options.snapshot || (() => ({ apiVersion: 5, revision: 1, draft: { text: options.text ?? '{}', hash: 'draft' }, settings: { allowGlobalWrites: true, claudeGuardEnabled: false, vibeguardEnabled: false, staleReasoningEnabled: false }, defaults: { text: '{}', hash: 'default' }, writeTarget: { path: '/fixture/omo.json', targetId: 'target' }, blockers: [], capabilities: { publish: true } }))
  const receipt = options.receipt || ((body, revision = 2) => ({ ok: true, revision, draft: { text: body.text, hash: 'saved' }, settings: body.settings }))
  const now = options.now || (() => Date.now())
  const host = {
    onReady: fn => fn({ directory: options.directory ?? '/fixture/project', theme: { mode: 'light' }, surface: 'panel' }),
    onDirectory: fn => { directoryListener = fn },
    storage: hostStorage,
    serviceRequest: async input => {
      calls.push(input)
      const method = input.method
      const url = new URL(input.path, 'http://fixture')
      const route = url.pathname
      let body = null
      if (input.body !== undefined && input.body !== null) body = JSON.parse(input.body)
      const reply = await options.reply?.({ method, route, url, body, input })
      if (reply) return { status: reply.status ?? 200, body: JSON.stringify(reply.data ?? reply) }
      const data = await defaultReply({ method, route, url, body, options, snapshot, receipt, now })
      return { status: data.ok === false ? 409 : 200, body: JSON.stringify(data) }
    },
  }
  const globals = {
    document,
    window: { addEventListener: (name, fn) => { (events[name] ??= []).push(fn) } },
    localStorage: options.localStorage ?? { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) },
    setInterval: fn => { intervals.push(fn); return intervals.length },
    setTimeout: (fn, ms) => { timers.push(fn); return timers.length },
    clearTimeout: () => {},
    clearInterval: () => {},
    TextEncoder, structuredClone, crypto: Object.hasOwn(options, 'crypto') ? options.crypto : crypto, console,
  }
  const overrides = {
    [path.join(panelDir, 'vendor/host.js')]: { __stub: true, connectHost: () => host },
    [path.join(panelDir, 'vendor/theme.js')]: { __stub: true, applyHostReady: () => {} },
    ...(options.overrides || {}),
  }
  const ctx = { globals, overrides }
  const model = await loadModule(path.join(panelDir, 'model.js'), ctx)
  if (!overrides[path.join(panelDir, 'model.js')]) {
    overrides[path.join(panelDir, 'model.js')] = { createDraftQueue: (snap, send, onChange) => model.createDraftQueue(snap, send, onChange, fn => timers.push(fn), () => {}) }
  }
  const modules = {}
  for (const name of ['dom.js', 'diagnostics.js', 'combobox.js', 'lists.js', 'diff.js', 'editor.js', 'app.js']) modules[name] = await loadModule(path.join(panelDir, name), ctx)
  await new Promise(resolve => setImmediate(resolve))
  const lastCall = (method, route) => calls.filter(call => call.method === method && call.path.startsWith(route)).at(-1)
  const patchBodies = () => calls.filter(call => call.method === 'PATCH').map(call => JSON.parse(call.body))
  return {
    elements, document, calls, timers, intervals, events, storage, host, hostStore, hostStorage, modules, html,
    directoryListener: () => directoryListener,
    flush: async () => { await new Promise(resolve => setImmediate(resolve)) },
    lastCall, patchBodies,
    async save() { for (let round = 0; round < 4; round++) { const pending = timers.splice(0); for (const fn of pending) await fn(); await new Promise(resolve => setImmediate(resolve)); if (!timers.length) break } },
    $: id => document.getElementById(id),
    pane: () => document.getElementById('editor-pane'),
  }
}

async function defaultReply({ method, route, url, body, options, snapshot, receipt, now }) {
  if (route === '/workbench' && method === 'GET') return { ok: true, ...(options.initial ?? snapshot()) }
  if (route === '/workbench/draft') return receipt(body)
  if (route === '/workbench/reset-defaults' || route === '/workbench/import-native') return options.importReply ? options.importReply(body, route) : receipt({ text: '{}', settings: (options.initial ?? options.snapshot?.() ?? snapshot()).settings }, 3)
  if (route === '/workbench/context') return { ok: true, models: [], status: body?.directory ? 'available' : 'unbound', catalogContext: { requestedDirectory: body?.directory ?? null } }
  if (route === '/workbench/preview') {
    const custom = typeof options.previewReply === 'function' ? await options.previewReply(body) : options.previewReply
    if (custom) return custom
    // Current service shape: machine checks instead of attestations (requiredConfirmations is empty).
    return { ok: true, mode: 'publish', previewId: 'preview', revision: body.revision, diffDigest: 'digest', expiresAt: now() + 60000, changes: [{ keys: ['custom', 'x'], kind: 'deleted', before: 1, after: null }], requiredConfirmations: [],
      checks: CHECK_CODES.map(code => ({ code, status: 'passed' })), warnings: [{ code: 'MANUAL_RELOAD_REQUIRED', message: '写入后需手动重载。' }],
      target: { path: '/fixture/omo.json', relative: 'omo.json', targetId: 'target', rootId: 'root-1', snapshot: null },
      writeTarget: { targetId: 'target', path: '/fixture/omo.json' }, assets: [{ path: 'guard.json', hash: 'guard', beforeHash: null }, { path: 'notes.md', hash: 'notes-hash', beforeHash: 'notes-hash' }], blockers: [] }
  }
  if (route === '/workbench/operations' && method === 'POST') {
    if (options.operationReply) return options.operationReply(body)
    throw new Error('lost')
  }
  if (route.startsWith('/workbench/operations/')) {
    if (options.queryReply) return options.queryReply(route.slice('/workbench/operations/'.length))
    return { ok: true, operation: { operationId: route.slice('/workbench/operations/'.length), state: 'applied' } }
  }
  if (route === '/models') {
    const directory = url.searchParams.get('directory')
    const custom = options.catalogReply ? await options.catalogReply(url, directory) : null
    if (custom) return custom
    return { ok: true, status: 'live', models: [{ providerID: 'p', id: 'a/b' }], catalogContext: { requestedDirectory: directory } }
  }
  return { ok: false, error: { code: 'NOT_FOUND', reason: `no fixture route ${method} ${route}` } }
}
