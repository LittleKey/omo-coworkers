// OMO-Coworkers native configuration workbench — DOM/behaviour restored from the accepted
// prototype (.opencode/work/configuration-ux-redesign/hydrogen/prototype.html) and wired to the
// real API v5 through model.js. The backend stays the only writer: every edit is a private
// draft autosave; publishing goes through a fixed server preview whose machine checks gate the write.
import { connectHost } from './vendor/host.js'
import { applyHostReady } from './vendor/theme.js'
import { request, parseNative, modelId, createDraftQueue, usablePreview, catalogPath } from './model.js'
import { createDiagnostics } from './diagnostics.js'
import { editField } from './fields.js'
import { $, h, badge, button, banner, setTone, bytes } from './dom.js'
import { mountCombobox, resetCombos, refreshCombos } from './combobox.js'
import { mountOrderedList, focusAddInput } from './lists.js'
import { renderChangeReview } from './diff.js'
import { createEditor } from './editor.js'
import { createRecovery, createLegacy, parseLegacyOperation } from './recovery.js'
import { browserId } from './id.js'
import { agentState, setAgentEnabled, writeDisabledAgents } from './agent-state.js'
import { validateNewAgent, insertAgent } from './add-agent.js'
import { reviewLayers, layerValue, fieldLayerRecords } from './layers.js'
import { effectiveConfig, rootLocks, rootNote } from './root-overlay.js'
import { fieldValue, sourceFieldValue } from './fields.js'

const trace = createDiagnostics()
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const objectValue = value => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

let host, snapshot, queue
let tab = 'roles'
let selected = null
let preview = null, previewText = '', previewError = '', renderedPreviewId = null
let operationBusy = false, previewBusy = false, actionBusy = false, applied = false
let publicationReceipt = null, publicationRefresh = '', publicationRefreshPending = false
let previewSettings = null
let previewEpoch = 0
let logs=false, logTimer = null
let catalog = { models: [], status: 'waiting', diagnostics: [] }
let catalogRaw = null
let catalogEpoch = 0, contextEpoch = 0, contextDirectory = null, refreshing = null // null | { epoch, generation, directory } (the request that owns the in-flight refresh)
const fieldDrafts = new Map()
const ui = { listState: {}, undo: null, undoMsg: '' }
let pickerOrigin = null
let confirmAction = null
let pickerActive = -1
let pendingOnly = false
// Publication recovery. Every in-flight or unresolved publish owns one durable handle
// (recovery.js); a restored handle is queried by its own id and never re-sent.
let operations = [] // { key?, legacy?, operationId, revision, state, runtime, code }
let recovery = null
let recoveryReady = false // the durable recovery list has been read; publishing stays closed until then
let recoveryError = ''
let recoveryInvalid = [] // stored values that are not valid records: shown, never queried, never deleted

const memory = () => queue.state.memory
const parsedOrNull = () => { try { return parseNative(memory().text) } catch { return null } }
const effectiveOrNull = () => { const source = parsedOrNull(); return source && effectiveConfig(source, queue.state.layers) }
const displayValue = path => fieldValue(effectiveOrNull(), path)
const canWrite = path => rootLocks(queue?.state.layers, path).length === 0
function disableRootControls(node) {
  for (const child of node.children) {
    if (['INPUT','TEXTAREA','SELECT','BUTTON'].includes(child.tagName)) child.disabled = true
    if (child.children) disableRootControls(child)
  }
}
function guardedText(text) {
  const before = parsedOrNull(), after = parseNative(text)
  if (!before) return false
  const changedLock = (queue.state.layers?.rootOverlay?.readonly || []).some(lock => !same(sourceFieldValue(before,lock.path),sourceFieldValue(after,lock.path)))
  if (changedLock) { toast('warning','根配置控制此字段','结构化编辑不能修改只读字段；原有 preset 草稿保持不变。'); return false }
  return true
}
const busy = () => operationBusy || previewBusy || actionBusy

function layerReview() {
  return queue ? reviewLayers({ layers: queue.state.layers, defaults: snapshot?.defaults, ...memory() }) : { available:false, records:[] }
}
function restoreLayer(record) {
  if (record.scope === 'native' && !canWrite(record.path)) return
  if (fieldDrafts.size) { toast('warning','存在未完成输入','请先完成或取消字段输入后再恢复。'); return }
  if (record.scope === 'behavior') queue.editSetting(record.path[0], record.lower.value)
  else {
    try { queue.editText(editField(memory().text, record.path, record.lower.value, { remove: !record.lower.present })) }
    catch (e) { error(e); return }
  }
  invalidateUndo('恢复字段后，先前的列表撤销记录已失效。')
  renderAll()
}
function layerComparison(record) {
  const detail = h(document,'details',{class:'oc-layer-compare'})
  detail.append(h(document,'summary',{text:record.root ? '根配置 · 查看来源' : record.status === 'fill' ? '默认待补齐' : '对比','aria-label':record.root ? '根配置只读，展开对比' : record.status === 'fill' ? '默认待补齐，展开对比' : '草稿已修改，展开对比'}))
  const body = h(document,'div',{class:'oc-layer-values'})
  for (const [label,value] of record.root ? [['当前生效声明',record.effective],['preset 草稿',record.current],['preset 基准',record.global]] : [['全局',record.global],['当前',record.current],['默认',record.default]]) {
    body.append(h(document,'div',null,h(document,'span',{class:'oc-muted',text:label}),h(document,'pre',{class:'mono',text:layerValue(value)})))
  }
  if (record.root) body.append(h(document,'p',{class:'oc-field-hint',text:rootNote(record.path)}))
  if (record.status === 'draft' && !record.root) body.append(button(document,record.global.present ? '恢复全局' : '撤销草稿修改',{className:'oc-btn-xs',onClick:()=>restoreLayer(record)}))
  detail.append(body)
  return detail
}
function renderLayerOverview() {
  const box = $('layer-overview')
  if (!box) return
  const layers = queue.state.layers, review = layerReview()
  box.hidden = !layers
  $('layer-legacy').hidden = layers?.mode !== 'legacy-unresolved'
  $('layer-controls').hidden = !review.available
  $('layer-unavailable').hidden = !layers || review.available || layers.mode === 'legacy-unresolved'
  $('layer-unavailable').textContent = review.invalid ? '草稿原文尚未完成，差异暂不可用；原文与输入已保留。' : '暂时无法读取全局配置，差异暂不可用。'
  if (!review.available) return
  const draft = review.pending.filter(r=>r.status==='draft').length, fill = review.pending.length-draft
  $('layer-count').textContent = `${review.pending.length} 项待发布`
  $('layer-count-detail').textContent = `${draft} 修改 · ${fill} 补齐`
  $('layer-all').setAttribute('aria-pressed',String(!pendingOnly))
  $('layer-pending').setAttribute('aria-pressed',String(pendingOnly))
}
function renderLayerMarks() {
  if (!queue?.state.layers) return
  const review = layerReview()
  for (const [id,key] of [['toggle-claude-guard','claudeGuardEnabled'],['settings-vibeguard-toggle','vibeguardEnabled'],['settings-stale-reasoning-toggle','staleReasoningEnabled']]) {
    const control = $(id)
    if (!control?.parentNode) continue
    let wrap = control.parentNode
    if (!wrap.classList.contains('oc-layer-setting')) {
      wrap = h(document,'div',{class:'oc-layer-setting','data-layer-path':JSON.stringify([key]),'data-layer-scope':'behavior'})
      control.parentNode.insertBefore(wrap,control); wrap.append(control)
    }
  }
  for (const node of document.querySelectorAll('[data-layer-path]')) {
    const path = JSON.parse(node.getAttribute('data-layer-path')), scope = node.getAttribute('data-layer-scope') || 'native'
    const records = fieldLayerRecords(review.records,path,scope).filter(r=>r.status!=='global' || r.root)
    const locks = scope === 'native' ? rootLocks(queue.state.layers,path) : []
    if (locks.length) { node.classList.add('oc-root-readonly'); disableRootControls(node) }
    else node.classList.remove('oc-root-readonly')
    const old = [...node.children].filter(n=>n.classList?.contains('oc-layer-compare'))
    const signature = records.length ? JSON.stringify(records) : ''
    if (node.layerSignature !== signature) {
      old.forEach(n=>n.remove())
      for (const record of records) {
        const next=layerComparison(record)
        if (records.length>1) next.firstChild.append(` · ${record.path.slice(path.length).join('.')}`)
        if (old.some(n=>n.open)) next.open=true
        node.append(next)
      }
      node.layerSignature = signature
    }
    node.classList.remove('oc-layer-draft','oc-layer-fill')
    if (records.some(r=>r.status!=='global' && !r.root)) node.classList.add(`oc-layer-${records.some(r=>r.status==='draft' && !r.root)?'draft':'fill'}`)
    // Never hide a focused or unfinished editor while its live value returns to global.
    const held = fieldDrafts.has(JSON.stringify(path)) || node.contains(document.activeElement)
    node.hidden = Boolean(review.available && pendingOnly && !records.some(r=>r.status!=='global') && !locks.length && !held)
  }
  for (const node of document.querySelectorAll('[data-editor-group-path]')) {
    if (rootLocks(queue.state.layers, JSON.parse(node.getAttribute('data-editor-group-path'))).length) {
      node.classList.add('oc-root-readonly'); disableRootControls(node)
    }
  }
  const summary = $('layer-publish-summary')
  if (summary) {
    summary.hidden = !review.available
    summary.replaceChildren()
    if (review.available) {
      summary.append(h(document,'h3',{class:'oc-card-title',text:'当前待发布内容'}))
      if (queue.state.layers?.rootOverlay?.readonly?.length) summary.append(h(document,'p',{class:'oc-field-hint',text:'普通角色仅发布到 preset，根 agents 保持原样。根配置控制的字段只读；原文中的同字段修改会保留，但不会覆盖根配置。权限与技能按原生规则合并。'}))
      for (const [status,title] of [['draft','草稿修改'],['fill','默认待补齐']]) {
        const records = review.pending.filter(r=>r.status===status)
        if (!records.length) continue
        const group = h(document,'details',{class:'oc-layer-group'},h(document,'summary',{text:`${title} · ${records.length} 项`}))
         for (const record of records) group.append(h(document,'div',{class:'oc-layer-summary-item'},h(document,'code',{text:record.path.join('.') + (record.root ? ' · 根配置参与，preset 修改不保证生效' : '')}),h(document,'pre',{text:`${layerValue(record.global)} → ${layerValue(record.current)}`})))
        summary.append(group)
      }
      if (!review.pending.length) summary.append(h(document,'p',{class:'oc-muted',text:'没有待发布的字段差异。'}))
      summary.append(h(document,'p',{class:'oc-field-hint',text:'仅本扩展支持的配置；实际写入内容以生成的固定预览为准。'}))
    }
  }
}

// Server machine checks (read-only results) and reminders. Nothing here is a human attestation.
const checkLabels = {
  sourceValidated: '草稿原文可解析且不含 preset 容器',
  candidateCompiled: '受管 preset 候选编译通过',
  targetBound: '写入目标已绑定且快照一致',
  promptAssetsChecked: '提示词资源通过个人内容保护检查',
  behaviorReadable: '本地行为设置可读',
  recoveryClear: '没有待恢复的发布记录',
  writeSwitch: '写入开关已开启（allowGlobalWrites）',
}
const warningLabels = {
  ROOT_AGENT_OVERRIDES: '根配置保持优先；普通角色仅写入 preset，部分 preset 修改不会生效',
  RUNTIME_BINDING_UNVERIFIED: '运行实例绑定未验证',
  WORK_PAUSED_UNVERIFIED: '其他修改是否暂停未验证',
  MANUAL_RELOAD_REQUIRED: '写入后需手动重载',
  GUARD_ENABLE: '将启用 Claude 外部代理护栏',
  GUARD_DISABLE: '将关闭 Claude 外部代理护栏',
  VIBEGUARD_ENABLE: '将启用 Vibeguard',
  VIBEGUARD_DISABLE: '将关闭 Vibeguard',
  STALE_REASONING_ENABLE: '将启用 Stale Reasoning',
  STALE_REASONING_DISABLE: '将关闭 Stale Reasoning',
}
const messages = {
  UNSUPPORTED_PRESET_IMPORT: '当前预设含 marketplace 激活，暂不能转换为平铺草稿；现有草稿未更改。',
  EMPTY_AGENT_PRESET: '没有可发布的角色，请添加至少一个角色后重新预览；私有草稿已保留。',
  SOURCE_PRESET_UNSUPPORTED: '维护源包含 preset / presets；请在高级原文中整理为独立配置后重新预览。不会自动转换。',
  ROOT_AGENT_OVERRIDES: '根配置保持优先；preset 修改会保留，受覆盖字段不会改变实际生效值。',
  INVALID_NATIVE_TARGET: '目标或合成后的配置无效；请人工核对目标配置，未执行自动修复。',
  STALE_PREVIEW: '预览已过期或发布格式已更新；请重新预览。旧操作只能查询结果。',
  PERSONAL_CONTENT_BLOCKED: '非官方定义内容存在修改冲突；请核对相关资源或字段后重试。',
  READ_ONLY: '当前为只读模式，未执行发布写入。',
  RECOVERY_REQUIRED: '目标需要恢复处理；未执行自动重试。',
}
const catalogLabels = { waiting: '等待模型目录', live: 'CLI 目录 · 运行时未验证', available: 'CLI 目录 · 运行时未验证', stale: '缓存目录 · 可能过期', ambiguous: '目录来源不明确', forbidden: '目录未授权', unbound: '尚未关联目录', unavailable: '目录暂不可用' }
const diagnosticLabels = { timeout: '超时（每条命令 18 秒上限）', 'location-mismatch': '来源目录失配', 'output-limit': '结果超限', 'malformed-output': '结果格式无效', 'cli-failed': 'CLI 未完成' }
const blockerText = {
  READ_ONLY: ['只读阻断：READ_ONLY（allowGlobalWrites 已关闭）', '当前工作台处于只读保护模式，可自由检查所有语义差异，但禁止提交写入操作。', '开启写入权限', () => { queue.editSetting('allowGlobalWrites', true); renderSettings(); renderStatus() }],
  ROOT_AGENT_OVERRIDES: ['发布阻断：根配置合并未通过验证', '根配置与 preset 的最终合并结果未通过服务端验证；草稿与根配置均保留，请检查预览详情。', '打开原始 JSONC', openRawModal],
  STALE_PREVIEW: ['快照已到期：STALE_PREVIEW', '预览已过期或发布格式已更新；请重新生成预览。旧操作只能查询结果。', '重新生成预览', openPreview],
  UNSAFE_OR_UNAVAILABLE_TARGET: ['发布阻断：目标不可用或不安全', '服务端未绑定可写目标，不能生成预览或发布。', '打开原始 JSONC', openRawModal],
  OPERATION_PENDING: ['发布结果待查询', '有发布操作的结果尚未确认；查询到结果前不会再次发布。', '查询状态', queryOperations],
  TARGET_MISMATCH: ['发布阻断：预览目标不可用', '预览返回的目标标识缺失或不一致，不能发布；请重新生成预览。', '重新生成预览', openPreview],
  FIELD_DRAFTS: ['存在未完成的字段输入', '以下输入未写入草稿；请取消或修正后再发布。', null],
  // A service that still demands attestations predates the machine checks. This panel never
  // checks, sends or pretends to satisfy them: the preview cannot be published from here.
  LEGACY_CONFIRMATIONS: ['服务端仍要求逐项确认：LEGACY_CONFIRMATIONS', '当前 omo-coworkers 扩展服务返回了旧版确认清单，本页面不会代为勾选或提交确认。请更新或重新加载 omo-coworkers 扩展服务后重新生成预览。', null],
  CHECK_FAILED: ['自动检查未通过：CHECK_FAILED', '预览所列检查项中存在未通过项；服务端写入前会再次执行同样的检查。请处理对应阻断后重新生成预览。', null],
  CHECKS_MISSING: ['服务端未返回自动检查结果：CHECKS_MISSING', '当前 omo-coworkers 扩展服务既没有返回旧版确认清单，也没有返回自动检查结果；本页面无法判断能否发布。请更新或重新加载 omo-coworkers 扩展服务后重新生成预览。', null],
  RECOVERY_STORAGE: ['无法读取发布恢复记录：RECOVERY_STORAGE', '宿主存储不可用或读取失败；在恢复记录可读之前不会发布，以免产生无法追踪的写入。', '重新读取', restoreOperations],
}

function call(method, path, body) {
  return request({ serviceRequest: input => (logs ? trace.serviceRequest(host,input) : host.serviceRequest(input)) }, method, path, body)
}
function error(e) {
  const code = /^[A-Z_]+$/.test(e?.code || '') ? e.code : 'REQUEST_FAILED'
  const message = messages[e?.code] || e?.message || '无法读取本地服务'
  const context = [['resource', '资源'], ['field', '字段']]
    .filter(([key]) => typeof e?.[key] === 'string' && e[key])
    .map(([key, label]) => `${label}：${e[key]}`).join('；')
  toast('error', `未完成 · ${code}`, `${message}${context ? ` ${context}。` : ''}本页输入已保留。`)
  return code
}
function toast(tone, title, body, actions = []) {
  const node = $('global-toast')
  setTone(node, tone)
  $('global-toast-title').textContent = title || ''
  $('global-toast-body').textContent = body || ''
  $('global-toast-actions').replaceChildren(...actions.map(([label, fn, variant]) => button(document, label, { variant: variant || 'ghost', className: 'oc-btn-xs', onClick: fn })))
  node.hidden = false
}
function openDialog(id, returnFocus = document.activeElement) {
  const dialog = $(id)
  dialog.returnFocus = returnFocus
  if (!dialog.open) dialog.showModal()
}
function closeDialog(id) {
  const dialog = $(id)
  if (dialog.open) dialog.close()
}
function showData(title, text, { note = '', confirmLabel = '确认', onConfirm = null } = {}) {
  $('data-title').textContent = title
  $('data-text').textContent = text
  $('data-note').textContent = note
  const confirm = $('data-confirm')
  confirm.hidden = !onConfirm
  confirm.textContent = confirmLabel
  confirmAction = onConfirm
  openDialog('data-dialog')
}
const exportText = () => showData('原生草稿原文 · 可复制保存', memory().text)

// ---- field editor (typed scalars + generic passthrough) ----
// The ACP transport wrapper has no variant / requestedVariant / wrapperVariant (OMO schema). The ban
// applies to the agent's DIRECT fields only: acpAgents.<name>.env.<anything> stays editable.
const ACP_UNSUPPORTED = ['variant', 'requestedVariant', 'wrapperVariant']
const isAcpAgentPath = path => Array.isArray(path) && path.length === 2 && path[0] === 'acpAgents'
const editor = createEditor({
  drafts: fieldDrafts,
  readText: () => memory().text,
  commit: text => queue.editText(text),
  onChanged: change => changed(change),
  onInvalid: message => toast('error', '未完成', message),
  blockedKeys: path => (isAcpAgentPath(path) ? ACP_UNSUPPORTED : []),
  blockedMessage: name => `不支持 ${name}：ACP 传输包装模型没有 variant / requestedVariant / wrapperVariant 字段；外部进程内部使用的模型不会被推断或改写。`,
  displayValue,
  canWrite,
  beforeCommit: guardedText,
})

function changed({ quiet, focusAdd } = {}) {
  renderStatus()
  renderNav()
  renderAgentInheritanceHint()
  if (quiet) { renderLayerMarks(); renderPreviewState(); return }
  renderPane()
  renderSettings()
  if (focusAdd) focusAddInput(focusAdd)
}
function stateChanged() {
  if (!queue) return
  renderStatus()
  renderLayerMarks()
  renderPreviewState()
}
function invalidateUndo(message) {
  if (ui.undo) { ui.undo = null; ui.undoMsg = message }
}
function applyRawText(text, message) {
  invalidateUndo(message)
  queue.editText(text)
  applied = false
  renderAll()
}
function renderAll() {
  renderStatus()
  // The rail stays truthful even while the settings tab is visible (raw/import/reset change the object list).
  if (tab !== 'roles') renderNav()
  switchTab(tab)
}

// ---- status / badges ----
function renderStatus() {
  if (!queue) return
  renderLayerOverview()
  const state = queue.state
  let tone = 'success', text = `已保存 · rev ${state.revision}`
  if (state.phase === 'conflict') { tone = 'error'; text = `冲突 ${state.error?.code || 'STALE_REVISION'} (本地 rev ${state.revision})` }
  else if (state.phase === 'failed') { tone = 'error'; text = '保存失败 · 可重试' }
  else if (state.phase === 'invalid') { tone = 'warning'; text = '输入未完成 · 已保留' }
  else if (state.phase === 'waiting') { tone = 'warning'; text = `等待自动保存… (rev ${state.revision})` }
  else if (state.phase === 'saving') { tone = 'info'; text = '正在保存…' }
  if (fieldDrafts.size) text += ' · 字段输入未完成'
  if (operationBusy) text = '发布中…'
  $('draft-status-badge').textContent = text
  setTone($('draft-status-badge'), tone)
  const tabBadge = $('settings-badge')
  const checks = Array.isArray(preview?.checks) ? preview.checks : []
  const failed = checks.filter(item => item.status === 'failed').length
  const blocked = blockers()
  if (operationBusy || operations.length) { tabBadge.textContent = operationBusy ? '发布中…' : '待查询'; setTone(tabBadge, 'error') }
  else if (applied && !preview) { tabBadge.textContent = '已写入 · 待刷新'; setTone(tabBadge, 'success') }
  else if (blocked.length) { tabBadge.textContent = blocked.includes('FIELD_DRAFTS') ? '未完成字段输入' : blocked[0]; setTone(tabBadge, 'error') }
  else if (preview && !usablePreview(preview)) { tabBadge.textContent = '快照到期'; setTone(tabBadge, 'error') }
  else if (preview && checks.length) { tabBadge.textContent = failed ? `自动检查 ${failed} 项未通过` : previewCurrent() && previewHasNoChanges() ? '无差异' : '自动检查通过'; setTone(tabBadge, failed ? 'error' : 'success') }
  else { tabBadge.textContent = previewError || '待预览'; setTone(tabBadge, previewError ? 'error' : 'warning') }
  renderStale()
}
function renderStale() {
  const node = $('stale-banner')
  const phase = queue.state.phase
  if (phase !== 'conflict' && phase !== 'failed') { node.hidden = true; return }
  const conflict = phase === 'conflict'
  $('stale-title').textContent = conflict ? `草稿保存冲突 (${queue.state.error?.code || 'STALE_REVISION'})` : '保存失败 · 可重试'
  $('stale-body').textContent = conflict
    ? '草稿已被其他页面更新；本页输入仍保留。请先导出，再明确选择读取最新。'
    : '保存未完成；本页输入仍保留。可重试同一请求；如需放弃此请求，请先导出再读取最新草稿。'
  $('stale-actions').replaceChildren(
    button(document, '导出本页原文', { variant: 'ghost', className: 'oc-btn-xs', onClick: exportText }),
    conflict ? null : button(document, '保留当前修改重试', { variant: 'primary', className: 'oc-btn-xs', onClick: () => queue.retry() }),
    button(document, '采纳最新草稿', { className: 'oc-btn-xs', onClick: acceptLatest }))
  node.hidden = false
}
function acceptLatest() {
  showData('放弃本页并读取最新', '将丢弃本页未保存的草稿修改，读取服务端最新草稿。未完成的字段输入不会被写入，也不会被清除：它们会保留并标为与当前值冲突，等待你明确处理。', {
    confirmLabel: '读取最新', onConfirm: async () => {
      if (queue.state.phase === 'saving') { toast('warning', '正在保存', '请等待当前保存完成后再读取最新。'); return }
      try {
        const next = await call('GET', '/workbench')
        queue.acceptLatest(next)
        snapshot = next
        invalidateUndo('已读取最新草稿，先前的列表撤销记录已失效。')
        applied = false
        toast('success', `已采纳服务端最新草稿 (rev ${next.revision})`, '本页已按最新草稿重新渲染。')
        renderAll()
      } catch (e) { error(e) }
    },
  })
}
function renderHostMode() {
  const dark = document.documentElement.dataset.ocTheme === 'dark'
  $('host-mode-badge').textContent = dark ? '深色主题' : '浅色主题'
}

// ---- navigation rail ----
function inheritedModelLabel(cfg) {
  if (!cfg || Object.hasOwn(cfg, 'model')) return ''
  if (cfg.inheritModelFrom === 'session') return '继承当前会话模型'
  if (cfg.inheritModelFrom === 'orchestrator') return '继承 orchestrator 模型'
  return ''
}
function renderAgentInheritanceHint() {
  const hint = $('agent-inheritance-hint')
  if (!hint) return
  const entry = entries().find(item => item.key === selected && item.kind === 'agent')
  const label = inheritedModelLabel(entry && effectiveOrNull()?.agents?.[entry.path[1]])
  hint.textContent = label ? `${label}；${entry && !canWrite([...entry.path,'model']) ? '来源由根配置控制，当前只读。' : '填写显式模型后将优先使用该模型。'}` : ''
  hint.hidden = !label
}
function entries() {
  const doc = effectiveOrNull()
  const list = []
  if (!doc) return list
  for (const role of Object.keys(objectValue(doc.agents) || {})) {
    const cfg = objectValue(doc.agents[role]) || {}
    const state = agentState(doc, role)
    list.push({ kind: 'agent', key: JSON.stringify(['agents', role]), path: ['agents', role], group: 'agents', label: role, sub: cfg.model || inheritedModelLabel(cfg) || '(未设 model)', badge: state.error ? '状态待核对' : state.disabled ? '草稿已关闭' : (cfg.variant || '未设 variant'), tone: state.error || state.disabled ? 'warning' : '' })
  }
  for (const name of Object.keys(objectValue(doc.acpAgents) || {})) {
    const cfg = objectValue(doc.acpAgents[name]) || {}
    const state = agentState(doc, name, 'acp')
    list.push({ kind: 'acp', key: JSON.stringify(['acpAgents', name]), path: ['acpAgents', name], group: 'acp', label: name, sub: `wrapper: ${cfg.wrapperModel || '未设'}`, badge: state.error ? '状态待核对' : state.disabled ? '草稿已关闭' : 'ACP · 草稿启用', tone: state.error || state.disabled ? 'warning' : 'info' })
  }
  const council = objectValue(doc.council)
  const presets = objectValue(council?.presets)
  if (presets) {
    for (const key of Object.keys(presets)) {
      const members = Object.keys(objectValue(presets[key]) || {}).length
      list.push({ kind: 'council', key: JSON.stringify(['council', 'presets', key]), path: ['council', 'presets', key], group: 'council', label: `presets.${key}`, sub: `${members} 个议会成员`, badge: key === council.default_preset ? '默认' : 'Roster', tone: 'primary' })
    }
  } else if (council) {
    list.push({ kind: 'council', key: JSON.stringify(['council']), path: ['council'], group: 'council', label: 'council', sub: '未设置 presets', badge: 'Roster', tone: 'primary' })
  }
  return list
}
function renderNav() {
  const list = entries()
  const pending = layerReview().pending || []
  if (!list.some(entry => entry.key === selected)) selected = list[0]?.key ?? null
  const groups = { agents: $('rail-agents'), acp: $('rail-acp'), council: $('rail-council') }
  for (const node of Object.values(groups)) node.replaceChildren()
  const scopeSelect = $('mobile-scope-select')
  scopeSelect.replaceChildren()
  scopeSelect.lastGroup = null
  const groupLabels = { agents: '核心角色 (agents)', acp: '外部 ACP (acpAgents)', council: '议会花名册 (council)' }
  for (const entry of list) {
    const count = pending.filter(r => r.scope === 'native' && entry.path.every((v,i) => r.path[i] === v)).length
    groups[entry.group].append(h(document, 'button', {
      class: 'oc-rail-item', type: 'button', 'data-key': entry.key, 'aria-current': entry.key === selected ? 'true' : 'false',
      onclick: () => select(entry.key),
    },
      h(document, 'span', { class: 'oc-rail-item-main' }, h(document, 'span', { class: 'oc-rail-item-name', text: entry.label }), h(document, 'span', { class: 'oc-rail-item-sub', text: entry.sub })),
      count ? badge(document, `${count} 待发布`, 'warning') : badge(document, entry.badge, entry.tone)))
    if (!scopeSelect.lastGroup || scopeSelect.lastGroup !== entry.group) {
      scopeSelect.lastGroup = entry.group
      scopeSelect.append(h(document, 'optgroup', { label: groupLabels[entry.group] }))
    }
    scopeSelect.lastChild.append(h(document, 'option', { value: entry.key, selected: entry.key === selected }, `${entry.group === 'agents' ? '角色' : entry.group === 'acp' ? 'ACP' : 'Council'} · ${entry.label}${count ? ` · ${count} 待发布` : ''} (${entry.sub})${entry.group === 'acp' ? ` · ${entry.badge}` : ''}`))
  }
  scopeSelect.value = selected ?? ''
  for (const [group, node] of Object.entries(groups)) node.hidden = !list.some(entry => entry.group === group)
}
function select(key, { focus = false } = {}) {
  if (!key || key === selected) return
  selected = key
  if (tab !== 'roles') switchTab('roles')
  else { renderNav(); renderPane() }
  if (focus) $('role-title')?.focus?.()
}

// ---- editor pane ----
function beginContext() {
  const ctx = editor.begin()
  ctx.listState = ui.listState
  ctx.undo = ui.undo
  ctx.undoMsg = ui.undoMsg
  ctx.setUndo = (undo, message) => { ui.undo = undo; ui.undoMsg = message || ''; ctx.undo = undo; ctx.undoMsg = ui.undoMsg }
  // Every write from a mounted control is refused once its session was replaced (raw edit, re-render).
  ctx.isCurrent = () => editor.assertSession(ctx)
  ctx.commit = text => { if (!ctx.isCurrent()) return false; return editor.commitText(text, ctx) }
  ctx.known = knownStrings
  ctx.openRaw = openRawModal
  ctx.displayValue = displayValue
  ctx.canWrite = canWrite
  return ctx
}
function mountList(parent, ctx, path, listKey, options) {
  const list = mountOrderedList(parent, { listKey, path, ctx, onChanged: changed, onInvalid: message => toast('error', '未完成', message), ...options })
  list.card.setAttribute('data-layer-path', JSON.stringify(path))
  return list
}
const modelOptions = () => catalog.models.map(m => ({ id: modelId(m), provider: m.providerID, badge: 'CLI', tone: 'info' }))
const variantOptions = modelPath => () => {
  const model = displayValue(modelPath)
  const entry = catalog.models.find(m => modelId(m) === model)
  return (entry?.variants || []).filter(v => typeof v === 'string').map(v => ({ id: v, badge: 'CLI', tone: 'warning' }))
}
const inCatalog = id => catalog.models.some(m => modelId(m) === id)
function describeModel(value) {
  if (value === undefined || value === '') return { tone: '', text: '未设置 (省略键)' }
  const long = value.length > 52 ? `完整字面值 (${value.length} 字符): ${value}` : ''
  if (inCatalog(value)) return { tone: 'info', text: '目录建议 (unverified)', long }
  return { tone: 'primary', text: '自由文本 · 原样保留', long }
}
const describeVariant = variants => value => {
  if (value === undefined) return { tone: '', text: '未设置，沿用默认行为' }
  if (value === '') return { tone: 'warning', text: '显式空字符串 ""' }
  const long = value.length > 52 ? `完整字面值 (${value.length} 字符): ${value}` : ''
  if (variants().some(item => item.id === value)) return { tone: 'warning', text: '目录建议 (unverified)', long }
  return { tone: 'primary', text: '自由文本 · 原样保留', long }
}
function combo(parent, ctx, { id, label, path, allowClear = false, placeholder = '', options, describe, emptyText, popupTitle }) {
  const mine = ctx
  let base = editor.currentValue(path)
  const stale = control => {
    toast('error', '原字段已改变', '原字段已改变或控件已过期；请重新打开角色后再编辑此字段。')
    control?.setAttribute?.('aria-invalid', 'true')
  }
  const live = control => editor.assertCurrent(mine) || (stale(control), false)
  const own = detail => detail?.control ?? document.getElementById(id)
  const apply = (value, { liveTyping, control = own(arguments[1]) } = {}) => {
    if (!canWrite(path)) return
    const current = editor.currentValue(path)
    if (same(current, value) && live()) { base = current; return }
    if (!same(current, base) || !live(control)) { if (editor.assertSession(mine)) stale(control); return }
    try {
      const hadFocus = Boolean(control) && document.activeElement === control
      if (!editor.commitText(editField(memory().text, path, value), mine)) return
      base = value
      changed({ quiet: liveTyping })
      // A full re-render replaces the input node; keep keyboard focus on the same field.
      if (!liveTyping && hadFocus) document.getElementById(id)?.focus?.()
    } catch (e) { toast('error', '未完成', e.message) }
  }
  const mounted = mountCombobox(parent, {
    id, label, value: displayValue(path), allowClear, placeholder, options, disabled: !canWrite(path), describe: canWrite(path) ? describe : () => ({tone:'',text:'根配置 · 只读'}), emptyText, popupTitle, doc: document,
    onApply: apply,
    onClear: detail => {
      if (!canWrite(path)) return
      const control = own(detail)
      if (!same(editor.currentValue(path), base) || !live(control)) { if (editor.assertSession(mine)) stale(control); return }
      try { if (!editor.commitText(editField(memory().text, path, undefined, { remove: true }), mine)) return; base = undefined; changed({}) } catch (e) { toast('error', '未完成', e.message) }
    },
    // The picker lists this field's own candidates (options), never a different catalog.
    onBrowse: origin => { if (canWrite(path)) openPicker({ ...origin, options }) },
  })
  parent.lastChild.setAttribute('data-layer-path', JSON.stringify(path))
  return mounted
}
function knownStrings(path) {
  const name = path[path.length - 1]
  const found = new Set()
  const walk = node => {
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (UNSAFE.has(key)) continue
      if (key === name && Array.isArray(value)) {
        for (const item of value) if (typeof item === 'string') found.add(item)
      }
      if (value && typeof value === 'object') walk(value)
    }
  }
  walk(parsedOrNull())
  return [...found]
}
function setRoleEnabled(ctx, role, enabled, kind = 'agent') {
  if (!editor.commitText) return
  const doc = parsedOrNull()
  try {
    if (!doc) throw new Error('草稿原文无法解析，请先修正原文。')
    const list = setAgentEnabled(doc, role, enabled, kind)
    if (!list) return
    if (!editor.commitText(writeDisabledAgents(memory().text, list), ctx)) return
    changed({})
    $('agent-enabled-toggle')?.focus?.()
  } catch (e) { toast('error', '未完成', e.message) }
}
function enabledSwitch(ctx, name, doc, kind = 'agent') {
  const state = agentState(doc, name, kind)
  return h(document, 'div', { 'data-layer-path': JSON.stringify(['disabled_agents']) }, h(document, 'button', {
    id: 'agent-enabled-toggle', class: 'oc-check', type: 'button', role: 'switch',
    'aria-checked': String(!state.disabled), disabled: Boolean(state.error || state.reason),
    onclick: () => setRoleEnabled(ctx, name, state.disabled, kind),
  }, h(document, 'span', { class: 'oc-switch-track', 'aria-hidden': 'true' }),
  h(document, 'span', { class: 'oc-check-text' },
    h(document, 'span', { class: 'oc-check-label' }, kind === 'acp' ? '启用 ACP ' : '启用角色 ', h(document, 'code', { class: 'oc-badge', text: name })),
    h(document, 'span', { class: 'oc-check-desc', text: state.error || state.reason || '仅修改草稿，保留原有配置。保存后待发布；发布并手动重载后生效，当前进程不受影响。' }))))
}
function addMember(ctx, presetPath, raw, hint) {
  const key = raw.trim()
  if (key === '') return
  if (UNSAFE.has(key)) { hint.textContent = '不支持此字段名'; return }
  if (objectValue(editor.currentValue(presetPath))?.[key] !== undefined) { hint.textContent = '成员已存在'; return }
  try { if (!editor.commitText(editField(memory().text, [...presetPath, key], {}), ctx)) return; changed({}) } catch (e) { hint.textContent = e.message }
}
// Agent keys with dedicated controls; everything else is a passthrough key (edited in 高级字段 or raw JSONC).
const AGENT_EDITED = new Set(['model', 'variant', 'skills', 'mcps', 'temperature', 'maxTokens', 'enabled', 'skills_include_local', 'description', 'prompt', 'orchestratorPrompt', 'skills_add', 'skills_remove'])
function passthroughCard(parent, keys) {
  parent.append(h(document, 'div', { class: 'oc-card oc-card-elevated' },
    h(document, 'div', { class: 'oc-card-head' }, h(document, 'h3', { class: 'oc-card-title', text: `原样保留的附加键 (${keys.length})` }), badge(document, '高级字段可编辑')),
    h(document, 'div', { class: 'mono oc-small oc-muted', text: `${keys.join(', ')} — 可在下方“高级字段”或“原始 JSONC”中查看完整内容。` })))
}

function renderPane() {
  resetCombos()
  const pane = $('editor-pane')
  pane.replaceChildren(h(document, 'div', { id: 'catalog-notice', class: 'oc-detail' }))
  renderCatalogNotice()
  const list = entries()
  const entry = list.find(item => item.key === selected) || list[0]
  if (!entry) {
    const unparsable = parsedOrNull() === null
    pane.append(banner(document, unparsable ? 'error' : 'warning',
      unparsable ? '草稿原文无法解析为 JSON / JSONC' : '未找到编辑对象',
      unparsable ? '结构化视图不可用，但私有草稿原文完整保留；请在“原始 JSONC”中修正语法后再编辑。' : '草稿中没有可编辑的角色；请在“原始 JSONC”中检查 agents 结构。',
      button(document, '打开原始 JSONC', { className: 'oc-btn-xs', onClick: openRawModal })))
    return
  }
  const ctx = beginContext()
  const doc = effectiveOrNull()
  if (entry.kind === 'agent') renderAgent(pane, ctx, entry.path[1], doc)
  else if (entry.kind === 'acp') renderAcp(pane, ctx, entry.path[1], doc)
  else renderCouncil(pane, ctx, entry.path.length === 3 ? entry.path[2] : null, doc)
  renderLayerMarks()
}
function renderAgent(pane, ctx, role, doc) {
  const cfg = objectValue(doc?.agents?.[role])
  const state = agentState(doc, role)
  const stateBadge = badge(document, state.error ? '状态待核对' : state.disabled ? '草稿已关闭' : '草稿启用', state.error || state.disabled ? 'warning' : 'success')
  const head = h(document, 'div', { class: 'oc-card' },
    h(document, 'div', { class: 'oc-card-head' }, h(document, 'div', null,
      h(document, 'h2', { class: 'oc-card-title', id: 'role-title', tabIndex: -1 }, h(document, 'span', { class: 'mono', text: `agents.${role}` }), ' ', stateBadge),
      h(document, 'p', { class: 'oc-card-desc', text: '模型与推理深度支持自由文本输入与目录建议；应用建议仅回填当前字段，不会重写其他角色。' }))))
  head.append(enabledSwitch(ctx, role, doc))
  if (rootLocks(queue.state.layers,['agents',role],true).length) head.append(h(document,'p',{class:'oc-field-hint',text:'根配置参与当前生效值：灰色字段由根配置控制，其余字段仍可修改 preset。原始 JSONC 仅展示 preset 草稿；移除其中角色不会移除根配置角色。'}))
  pane.append(head)
  if (!cfg) { pane.append(banner(document, 'warning', '角色字段不是对象', `agents.${role} 不是 JSON 对象，请在“原始 JSONC”中检查。`)); return }
  const modelCard = h(document, 'div', { class: 'oc-card' },
    h(document, 'div', { class: 'oc-card-head' }, h(document, 'h3', { class: 'oc-card-title', text: '模型与推理深度' }), badge(document, catalogLabel(), 'info')))
  const inheritance = inheritedModelLabel(cfg)
  modelCard.append(h(document, 'div', { id: 'agent-inheritance-hint', class: 'oc-field-hint', hidden: !inheritance,
    text: inheritance ? `${inheritance}；${canWrite(['agents',role,'model']) ? '填写显式模型后将优先使用该模型。' : '来源由根配置控制，当前只读。'}` : '' }))
  const columns = h(document, 'div', { class: 'oc-two-col' })
  const modelPath = ['agents', role, 'model'], variantPath = ['agents', role, 'variant']
  combo(columns, ctx, { id: `model-input-${role}`, label: '模型标识 (model)', path: modelPath, placeholder: '输入或搜索 provider/model，支持自由文本', options: modelOptions, describe: describeModel, popupTitle: 'CLI 目录 · provenance: unverified' })
  combo(columns, ctx, { id: `variant-input-${role}`, label: '推理深度 (variant)', path: variantPath, allowClear: true, placeholder: '未设置 (点击选择目录建议或自由输入)', options: variantOptions(modelPath), describe: describeVariant(variantOptions(modelPath)), emptyText: '目录未提供建议', popupTitle: '目录建议 · 仅精确匹配当前 model' })
  modelCard.append(columns)
  pane.append(modelCard)
  mountList(pane, ctx, ['agents', role, 'skills'], `agent:${role}:skills`, { title: '技能列表 (skills)', subtitle: '严格保持数组顺序、重复条目与前导/尾随空格；支持单条、批量预览与单步撤销。', placeholder: '输入技能名或否定规则 (如 !lark-*) 后回车' })
  mountList(pane, ctx, ['agents', role, 'mcps'], `agent:${role}:mcps`, { title: 'MCP 工具 (mcps)', subtitle: '与 skills 共享一致的有序列表交互与字面值语义。', placeholder: '输入 MCP 名称 (如 gh_grep) 后回车' })
  const extra = Object.keys(cfg).filter(key => !AGENT_EDITED.has(key))
  if (extra.length) passthroughCard(pane, extra)
  const details = h(document, 'details', { class: 'oc-card oc-card-elevated' }, h(document, 'summary', { class: 'oc-summary', text: '高级字段 · 其余可编辑字段与附加键' }))
  const typed = h(document, 'div', { class: 'oc-detail' })
  const grid = h(document, 'div', { class: 'oc-two-col' })
  for (const key of ['temperature', 'maxTokens']) editor.scalar(grid, ['agents', role, key], { label: `${key} (number)`, type: 'number', mono: true, removable: true, hint: cfg[key] === undefined ? '未设置 (省略键)' : '' })
  for (const key of ['enabled', 'skills_include_local']) editor.scalar(grid, ['agents', role, key], { label: `${key} (boolean)`, type: 'boolean', choices: [['true', 'true (启用)'], ['false', 'false (禁用)']], removable: true, hint: cfg[key] === undefined ? '未设置 (省略键)' : '' })
  typed.append(grid)
  const texts = h(document, 'div', { class: 'oc-detail' })
  for (const key of ['description', 'prompt', 'orchestratorPrompt']) if (Object.hasOwn(cfg, key)) editor.scalar(texts, ['agents', role, key], { label: `${key} (string)`, rows: 4, removable: true })
  typed.append(texts)
  for (const key of ['skills_add', 'skills_remove']) mountList(typed, ctx, ['agents', role, key], `agent:${role}:${key}`, { title: `${key} (高级列表)`, subtitle: '与 skills 相同的有序列表语义；按原样保留字面值。', placeholder: `输入 ${key} 条目后回车` })
  for (const key of extra) {
    if (UNSAFE.has(key)) continue
    editor.generic(typed, cfg[key], ['agents', role, key])
  }
  editor.addKey(typed, ['agents', role], { label: '在角色下添加字段' })
  details.append(typed)
  pane.append(details)
}
function renderAcp(pane, ctx, name, doc) {
  pane.append(banner(document, 'info', '传输包装模型 (wrapperModel) ≠ 外部 ACP 内部模型', `acpAgents.${name}.wrapperModel 仅决定本地代理如何包装调用该 ACP 工具；不会自动推断或改写外部进程内部使用的模型。`))
  const cfg = objectValue(doc?.acpAgents?.[name])
  if (!cfg) { pane.append(banner(document, 'warning', 'ACP 字段不是对象', `acpAgents.${name} 不是 JSON 对象，请在“原始 JSONC”中检查。`)); return }
  const base = ['acpAgents', name]
  const card = h(document, 'div', { class: 'oc-card' }, h(document, 'div', { class: 'oc-card-head' }, h(document, 'h2', { class: 'oc-card-title mono', id: 'role-title', tabIndex: -1, text: `acpAgents.${name}` }), badge(document, '外部 ACP 代理', 'info')))
  card.append(enabledSwitch(ctx, name, doc, 'acp'))
  combo(card, ctx, { id: `acp-wrapper-${name}`, label: '传输包装模型 (wrapperModel · 仅本地调用包装)', path: [...base, 'wrapperModel'], placeholder: '选择或输入 wrapperModel', options: modelOptions, describe: describeModel, popupTitle: 'CLI 目录 · provenance: unverified' })
  const row = h(document, 'div', { class: 'oc-two-col' })
  editor.scalar(row, [...base, 'command'], { label: '执行命令 (command)', mono: true, placeholder: '如 claude / agy', removable: true })
  // OMO 3.0.8 schema enum: ask | allow | reject (openchamber/native-config/schema/omo-3.0.8.json).
  editor.scalar(row, [...base, 'permissionMode'], { label: '权限模式 (permissionMode)', choices: [['ask', 'ask (每次询问)'], ['allow', 'allow (自动允许)'], ['reject', 'reject (拒绝)']], removable: true })
  card.append(row)
  editor.scalar(card, [...base, 'timeoutMs'], { label: '超时 (timeoutMs · 毫秒)', type: 'number', mono: true, removable: true, hint: doc?.acpAgents?.[name]?.timeoutMs === undefined ? '未设置 (省略键)' : '' })
  pane.append(card)
  const env = objectValue(cfg.env)
  const inner = h(document, 'div', { class: 'oc-card oc-card-elevated' })
  if (env) {
    inner.append(h(document, 'div', { class: 'oc-card-head' }, h(document, 'h3', { class: 'oc-card-title' }, '内部模型与推理环境变量 (', h(document, 'code', null, 'env'), ')'), badge(document, '作用于外部进程', 'primary')))
    const grid = h(document, 'div', { class: 'oc-two-col' })
    for (const key of Object.keys(env)) editor.scalar(grid, [...base, 'env', key], { label: `env.${key}`, mono: true, removable: true })
    inner.append(grid)
  } else {
    inner.append(h(document, 'div', { class: 'oc-card-head' }, h(document, 'h3', { class: 'oc-card-title' }, '环境变量 (', h(document, 'code', null, 'env'), ')'), badge(document, '未设置 · 省略键')),
      h(document, 'p', { class: 'oc-card-desc', text: '未声明 env；可添加环境变量键。不会从 wrapperModel 推断外部进程内部模型。' }))
  }
  editor.addKey(inner, [...base, 'env'], { label: '新环境变量名', buttonLabel: '添加环境变量', placeholder: '新环境变量名' })
  pane.append(inner)
  mountList(pane, ctx, [...base, 'args'], `acp:${name}:args`, { title: '启动参数 (args)', subtitle: '保持精确参数顺序与空白语义。', placeholder: '输入 CLI 启动参数 (如 acp) 后回车' })
  // Every dedicated control is excluded from the passthrough/advanced generic editors, so no field
  // is drawn twice (duplicate DOM ids). Unsupported direct fields are read-only here, raw only.
  const ACP_EDITED = ['wrapperModel', 'command', 'permissionMode', 'timeoutMs', 'env', 'args', 'prompt', 'description', 'orchestratorPrompt']
  const extra = Object.keys(cfg).filter(key => !ACP_EDITED.includes(key) && !ACP_UNSUPPORTED.includes(key))
  if (extra.length) passthroughCard(pane, extra)
  const unsupported = ACP_UNSUPPORTED.filter(key => Object.hasOwn(cfg, key))
  if (unsupported.length) {
    pane.append(banner(document, 'warning', '不支持直接编辑的 ACP 字段', `${unsupported.map(key => `acpAgents.${name}.${key}`).join('、')} 已存在于原文：ACP 传输包装模型没有 variant / requestedVariant / wrapperVariant，此页面不提供专用或通用编辑控件，字段在原文中原样保留（发布时按原样提交）。`,
      button(document, '打开原始 JSONC', { className: 'oc-btn-xs', onClick: openRawModal })))
  }
  const details = h(document, 'details', { class: 'oc-card oc-card-elevated' }, h(document, 'summary', { class: 'oc-summary', text: '高级字段 · 其余可编辑字段与附加键' }))
  const body = h(document, 'div', { class: 'oc-detail' })
  for (const key of ['prompt', 'description', 'orchestratorPrompt']) if (Object.hasOwn(cfg, key)) editor.scalar(body, [...base, key], { label: `${key} (string)`, rows: 4, removable: true })
  for (const key of extra) { if (UNSAFE.has(key)) continue; editor.generic(body, cfg[key], [...base, key]) }
  editor.addKey(body, base, { label: '在 ACP 代理下添加字段' })
  details.append(body)
  pane.append(details)
}
function renderCouncil(pane, ctx, presetKey, doc) {
  pane.append(banner(document, 'info', `Council 花名册整表管理 (council.presets.${presetKey ?? '—'})`, '发布时服务端会整体同步此花名册；从此处移除的成员将在发布预览的 Council 作用域下显式标出。'))
  const council = objectValue(doc?.council)
  const presets = objectValue(council?.presets)
  const preset = presetKey ? objectValue(presets?.[presetKey]) : null
  if (!council) { pane.append(banner(document, 'warning', '缺少 council', '草稿中没有 council 对象；可在“原始 JSONC”中添加。')); return }
  const settingsCard = h(document, 'div', { class: 'oc-card' }, h(document, 'div', { class: 'oc-card-head' }, h(document, 'h3', { class: 'oc-card-title', text: 'Council 设置' })))
  editor.scalar(settingsCard, ['council', 'default_preset'], { label: '默认花名册键 (default_preset)', mono: true, removable: true, hint: '发布时该键指向受管 preset 使用的花名册。' })
  pane.append(settingsCard)
  if (!preset) { pane.append(banner(document, 'warning', '未找到花名册', `council.presets.${presetKey ?? ''} 不存在。`)); return }
  const members = Object.keys(preset)
   const head = h(document, 'div', { class: 'oc-card', 'data-layer-path': JSON.stringify(['council','presets',presetKey]) }, h(document, 'div', { class: 'oc-card-head' }, h(document, 'h2', { class: 'oc-card-title mono', id: 'role-title', tabIndex: -1, text: `council.presets.${presetKey}` }), badge(document, `${members.length} 名成员`)))
  const input = h(document, 'input', { class: 'oc-input mono', type: 'text', placeholder: '输入新议会成员键名 (如 claude-opus-5-5)', 'aria-label': '新议会成员键名', autocomplete: 'off', spellcheck: 'false' })
  const hint = h(document, 'div', { class: 'oc-field-hint', role: 'status' })
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); addMember(ctx, ['council', 'presets', presetKey], input.value, hint) } })
  head.append(h(document, 'div', { class: 'oc-list-add-row' }, input, button(document, '添加成员', { variant: 'primary', onClick: () => addMember(ctx, ['council', 'presets', presetKey], input.value, hint) })), hint)
  pane.append(head)
  for (const key of members) {
    const member = objectValue(preset[key]) || {}
    const memberCard = h(document, 'div', { class: 'oc-card' },
      h(document, 'div', { class: 'oc-card-head' },
        h(document, 'h3', { class: 'oc-card-title mono', text: key }),
        button(document, '从花名册移除', { variant: 'danger', className: 'oc-btn-xs', onClick: () => {
          try { if (!editor.commitText(editField(memory().text, ['council', 'presets', presetKey, key], undefined, { remove: true }), ctx)) return; changed({}) } catch (e) { toast('error', '未完成', e.message) }
        } })))
    const columns = h(document, 'div', { class: 'oc-two-col' })
    const modelPath = ['council', 'presets', presetKey, key, 'model']
    combo(columns, ctx, { id: `council-model-${key}`, label: '成员模型 (model)', path: modelPath, placeholder: '输入或选择模型', options: modelOptions, describe: describeModel, popupTitle: 'CLI 目录 · provenance: unverified' })
    combo(columns, ctx, { id: `council-variant-${key}`, label: '推理深度 (variant)', path: ['council', 'presets', presetKey, key, 'variant'], allowClear: true, placeholder: '未设置', options: variantOptions(modelPath), describe: describeVariant(variantOptions(modelPath)), emptyText: '目录未提供建议', popupTitle: '目录建议 · 仅精确匹配当前 model' })
    memberCard.append(columns)
    pane.append(memberCard)
    const extra = Object.keys(member).filter(k => !['model', 'variant'].includes(k))
    if (extra.length) passthroughCard(memberCard, extra)
    const details = h(document, 'details', { class: 'oc-card oc-card-elevated' }, h(document, 'summary', { class: 'oc-summary', text: '高级字段 · 其余可编辑字段与附加键' }))
    const body = h(document, 'div', { class: 'oc-detail' })
    for (const k of extra) { if (UNSAFE.has(k)) continue; editor.generic(body, member[k], ['council', 'presets', presetKey, key, k]) }
    editor.addKey(body, ['council', 'presets', presetKey, key], { label: '在成员下添加字段' })
    details.append(body)
    pane.append(details)
  }
}

// ---- catalog (model directory) ----
function catalogLabel() { return catalogLabels[catalog.status] || '目录状态未知' }
function catalogDescription() {
  const codes = (catalog.diagnostics || []).filter(code => /^(models|variants):[a-z-]+$/.test(code)).map(code => code.replace(/^(models|variants):([a-z-]+)$/, (_, phase, code2) => `${phase}：${diagnosticLabels[code2] || code2}`))
  return codes.join(' · ')
}
function renderCatalogNotice() {
  const node = $('catalog-notice')
  if (!node) return
  node.replaceChildren()
  const variantCodes = (catalog.diagnostics || []).filter(code => /^variants:(location-mismatch|timeout)$/.test(code))
  if (!variantCodes.length) return
  node.append(banner(document, 'warning', '部分 CLI 目录探测失败（Models 已加载，Variants 探测异常）',
    `模型建议仍可用 (provenance: unverified)。${variantCodes.map(code => code.endsWith('location-mismatch') ? 'variants:location-mismatch（来源目录失配）：成功返回的结果目录与请求目录不一致。' : 'variants:timeout（超时）：探测超过 18s 时限。').join(' ')} 仅显示有限脱敏诊断。`,
    button(document, '查看原始诊断', { className: 'oc-btn-xs', onClick: openDiagModal })))
}
function fromCatalog(next) {
  return { models: Array.isArray(next.models) ? next.models : [], status: next.status || 'unavailable', diagnostics: Array.isArray(next.diagnostics) ? next.diagnostics : [], provenance: next.provenance, fetchedAt: next.fetchedAt, cache: next.cache, error: next.error || null }
}
function renderCatalogUi() {
  $('cache-status').textContent = `${catalogLabel()}${catalogDescription() ? ` · ${catalogDescription()}` : ''}${refreshing ? ' · 刷新中…' : ''}`
  refreshCombos()
  renderCatalogNotice()
  const head = $('editor-pane')?.querySelector?.('.oc-card-head .oc-badge[data-tone="info"]')
  if (head) head.textContent = catalogLabel()
  // An open picker follows every catalog/context update (refresh, failed/empty result, directory
  // change): its list is rebuilt from the current candidates, keeping the search text.
  if ($('picker')?.open && pickerOrigin) renderOptions()
}
async function refreshCatalog(refresh = false) {
  const directory = contextDirectory ?? null
  const generation = contextEpoch
  const epoch = ++catalogEpoch
  // The in-flight refresh is OWNED by this request { epoch, generation }. A context switch drops an
  // owner from an older scope (selectContext), and a completion only clears its own epoch, so a
  // late response for directory A can neither keep directory B blocked nor clear B's newer refresh.
  refreshing = { epoch, generation, directory }
  renderCatalogUi()
  try {
    const next = await call('GET', catalogPath(directory, refresh))
    if (epoch !== catalogEpoch || generation !== contextEpoch) return
    catalogRaw = next
    catalog = next.catalogContext?.requestedDirectory === directory ? fromCatalog(next) : { models: [], status: 'unbound', diagnostics: [] }
  } catch (e) {
    if (epoch !== catalogEpoch || generation !== contextEpoch) return
    catalog = { models: [], status: 'unavailable', diagnostics: [] }
    catalogRaw = { error: e.code || 'unavailable' }
  } finally {
    // Only the request that still owns the state clears it: an older request's finally never
    // clears a newer in-flight refresh of the current scope.
    if (epoch === catalogEpoch && generation === contextEpoch && refreshing?.epoch === epoch) { refreshing = null; renderCatalogUi() }
  }
}
const absoluteDirectory = directory => directory.startsWith('/') || /^[A-Za-z]:[\\/]/.test(directory) || /^\\\\/.test(directory)
async function selectContext(directory, { notify = false } = {}) {
  if (typeof directory !== 'string' || directory.trim() === '') directory = null
  // The service only accepts absolute directory paths (service/main.mjs: POST /workbench/context).
  if (directory !== null && !absoluteDirectory(directory)) {
    if (notify) toast('error', '目录未应用', '请输入绝对路径目录（如 /home/user/project）；服务端只接受绝对路径，当前作用域保持不变。')
    $('ctx-dir-input').value = contextDirectory ?? ''
    return 'invalid'
  }
  $('ctx-dir-input').value = directory ?? ''
  if (directory === contextDirectory) {
    if (notify) toast('info', '目录未变化', `仍按 ${directory || '未绑定目录'} 作用域探测。`)
    return 'unchanged'
  }
  contextDirectory = directory
  const generation = ++contextEpoch
  catalogEpoch += 1
  // A refresh that belongs to the PREVIOUS scope no longer owns the "refreshing" state: its late
  // completion is ignored by the epoch / generation checks in refreshCatalog and must not keep the
  // new scope blocked (candidates unapplicable, automatic refresh stalled). A refresh that already
  // belongs to the new generation, if any, is left untouched.
  if (refreshing && refreshing.generation !== contextEpoch) refreshing = null
  catalog = { models: [], status: directory ? 'waiting' : 'unbound', diagnostics: [] }
  renderCatalogUi()
  if (directory === null) {
    // The API cannot clear a binding: an empty scope only stops this page from requesting suggestions.
    catalogRaw = null
    renderCatalogUi()
    return 'applied'
  }
  try {
    const next = await call('POST', '/workbench/context', { directory })
    if (generation !== contextEpoch) return 'applied'
    if (next.catalogContext?.requestedDirectory !== directory) catalog = { models: [], status: 'unbound', diagnostics: [] }
    else { catalogRaw = next; catalog = fromCatalog(next) }
  } catch (e) {
    if (generation !== contextEpoch) return 'applied'
    catalog = { models: [], status: 'unavailable', diagnostics: [] }
    catalogRaw = { error: e.code || 'unavailable' }
  }
  renderCatalogUi()
  return 'applied'
}

// ---- picker (browse the full candidate list of the field that opened it) ----
// Rendering, keyboard navigation and apply all read ONE filtered array (`pickerList`), and the
// candidates are the opening combobox's own options: model / wrapperModel list model ids,
// variant lists only the exact-matching string variants. A variant can never receive a model id.
let pickerList = []
function pickerCandidates() {
  const source = pickerOrigin?.options
  if (typeof source !== 'function') return []
  return source().filter(item => item && typeof item.id === 'string').map(item => ({ id: item.id, provider: item.provider, note: item.note }))
}
// Focus return for cancel / top-right close / Escape and for apply: the SAME combobox's visible
// input that opened the picker (its toggle only when the input can no longer take focus). Never the
// "浏览完整目录" button: it lives inside the popup, which is already closed (hidden) when the dialog
// opens, so focusing it is a no-op that would leave focus on <body>.
function pickerFocusTarget(origin = pickerOrigin) {
  const usable = node => Boolean(node) && node.isConnected !== false && !node.disabled
  if (usable(origin?.control)) return origin.control
  if (usable(origin?.toggle)) return origin.toggle
  return origin?.control || origin?.toggle || document.activeElement
}
function openPicker(origin) {
  pickerOrigin = origin
  const picker = $('picker')
  $('search').value = ''
  pickerActive = -1
  renderOptions()
  // Closing the dialog (cancel button, close button, Escape) returns focus to the originating input.
  openDialog('picker', pickerFocusTarget(origin))
  $('search').focus?.()
}
// The context and catalog generations the rendered list was built from. An apply is accepted only
// while both are still current and the item is part of the rendered list (A's candidates never
// reach B's field).
let pickerGeneration = null
function renderOptions() {
  const box = $('options')
  box.replaceChildren()
  pickerGeneration = { context: contextEpoch, catalog: catalogEpoch }
  const query = $('search').value.trim().toLowerCase()
  const all = pickerCandidates()
  pickerList = all.filter(item => `${item.id} ${item.provider || ''} ${item.note || ''}`.toLowerCase().includes(query))
  $('cache-status').textContent = `${catalogLabel()}${catalogDescription() ? ` · ${catalogDescription()}` : ''}${refreshing ? ' · 刷新中…' : ''}`
  if (!pickerList.length) {
    box.append(h(document, 'div', { class: 'oc-popup-empty', text: all.length ? '无匹配建议。' : '目录未提供建议；关闭后可直接输入自由文本。' }))
    pickerActive = -1
    $('search').removeAttribute('aria-activedescendant')
    return
  }
  if (pickerActive >= pickerList.length) pickerActive = pickerList.length - 1
  pickerList.forEach((item, index) => box.append(h(document, 'button', {
    class: 'oc-option', type: 'button', role: 'option', id: `picker-opt-${index}`, 'data-active': index === pickerActive ? 'true' : 'false', 'aria-selected': 'false',
    onclick: () => applyPicker(item),
  },
    h(document, 'span', { class: 'oc-option-main' }, h(document, 'span', { class: 'oc-option-id', text: item.id }), item.note ? h(document, 'span', { class: 'oc-option-meta', text: item.note }) : null),
    badge(document, item.provider || 'CLI', 'info'))))
  if (pickerActive >= 0) $('search').setAttribute('aria-activedescendant', `picker-opt-${pickerActive}`)
  else $('search').removeAttribute('aria-activedescendant')
}
function applyPicker(item) {
  const origin = pickerOrigin
  // Re-validate the source at apply time: the list must still be the current candidate generation.
  const current = pickerGeneration && pickerGeneration.context === contextEpoch && pickerGeneration.catalog === catalogEpoch
  if (!current || refreshing || !pickerList.includes(item)) {
    toast('warning', '候选已更新', refreshing ? '目录建议正在刷新，请从更新后的列表重新选择；未写入任何字段。' : '目录或作用域已变化，请从更新后的列表重新选择；未写入任何字段。')
    pickerActive = -1
    renderOptions()
    return
  }
  const target = pickerFocusTarget(origin)
  if (target) $('picker').returnFocus = target
  closeDialog('picker')
  origin?.apply?.(item)
}
function closePicker() { closeDialog('picker') }

// ---- settings / preview ----
function blockers() {
  const list = []
  if (!snapshot?.writeTarget) list.push('UNSAFE_OR_UNAVAILABLE_TARGET')
  for (const code of snapshot?.blockers || []) list.push(code)
  if (previewError) list.push(previewError)
  if (preview && !usablePreview(preview)) list.push('STALE_PREVIEW')
  for (const code of preview?.blockers || []) list.push(code)
  // A service that still lists attestations gets none from here (see LEGACY_CONFIRMATIONS).
  if (preview?.requiredConfirmations?.length) list.push('LEGACY_CONFIRMATIONS')
  // A failed check blocks even when the service forgot to list it, and a preview without any
  // check result comes from neither the old nor the current service: it cannot be judged here.
  if (preview) {
    if (preview.checks?.some?.(item => item.status === 'failed')) list.push('CHECK_FAILED')
    if (!Array.isArray(preview.checks) || !preview.checks.length) list.push('CHECKS_MISSING')
  }
  // Publishing waits until the durable recovery list has been read: an unreadable record
  // may name an operation whose result is still unknown.
  if (!recoveryReady) list.push('RECOVERY_STORAGE')
  if (operations.length || operationBusy) list.push('OPERATION_PENDING')
  if (!memory().settings.allowGlobalWrites) list.push('READ_ONLY')
  if (fieldDrafts.size) list.push('FIELD_DRAFTS')
  if (preview && !previewTarget()) list.push('TARGET_MISMATCH')
  return [...new Set(list)]
}
function canGenerate() {
  return Boolean(queue) && queue.state.layers?.mode !== 'legacy-unresolved' && !busy() && !fieldDrafts.size && !queue.dirty() && queue.state.phase === 'saved' && Boolean(snapshot?.writeTarget)
}
// Behavior changes are included in changes by the service; prompt resources are separate.
// Missing/unknown resource facts must never stand in for an empty publication.
function previewHasNoChanges() {
  return Array.isArray(preview?.changes) && preview.changes.length === 0 && Array.isArray(preview.assets)
    && preview.assets.every(asset => typeof asset.hash === 'string' && asset.beforeHash === asset.hash)
}
function previewCurrent() {
  return preview && usablePreview(preview) && !previewError && queue.state.phase === 'saved' && !queue.dirty() && !fieldDrafts.size
    && queue.state.revision === preview.revision && memory().text === previewText && same(memory().settings, previewSettings)
}
function renderPublicationReceipt() {
  $('publish-receipt').hidden = !publicationReceipt
  if (!publicationReceipt) return
  $('publish-receipt-text').textContent = `已发布修订 ${publicationReceipt.revision ?? '未知'} · ${publicationReceipt.operationId}。发布并重载后生效，当前进程不受影响。`
  const current = previewCurrent()
  $('publication-refresh-text').textContent = publicationRefresh === 'waiting' ? '发布成功，正在等待草稿保存并刷新预览…'
    : publicationRefresh === 'failed' ? '发布成功，但预览刷新失败。成功回执已保留，可重试刷新。'
      : publicationRefresh === 'blocked' ? '发布成功；当前草稿尚未完成保存或存在未完成输入。请处理后重试刷新。'
        : current ? (previewHasNoChanges() ? '预览已刷新，没有待发布差异。' : `预览已刷新至修订 ${preview.revision}，仍有待发布变更。`)
          : '成功回执已保留；当前草稿有新修改，请保存完成后刷新预览。'
  $('publication-refresh-retry').hidden = current && publicationRefresh === 'ready'
  $('publication-refresh-retry').disabled = busy() || operations.length > 0
}
// The target a preview was compiled for. ONE value feeds both the facts shown in the review area
// and the targetId sent with the publish request (the service validates that id), so what is shown
// is exactly what is sent. `target` carries the full facts (path, relative, targetId, rootId);
// `writeTarget` is the bound write target. If they disagree nothing is sent.
function previewTarget() {
  if (!preview) return null
  const full = preview.target, bound = preview.writeTarget
  const fullId = typeof full?.targetId === 'string' ? full.targetId : null
  const boundId = typeof bound?.targetId === 'string' ? bound.targetId : null
  if (fullId && boundId && fullId !== boundId) return null
  const targetId = fullId || boundId
  if (!targetId) return null
  return { targetId, path: bound?.path ?? full?.path ?? '', relative: full?.relative ?? '', rootId: full?.rootId ?? '' }
}
function renderPreviewTarget() {
  const box = $('preview-target')
  const target = previewTarget()
  if (!preview || !target) { box.hidden = true; return }
  box.hidden = false
  const mode = $('preview-target-mode')
  mode.textContent = /\.jsonc$/i.test(target.path) ? 'JSONC 优先写入' : 'JSON 目标'
  setTone(mode, 'info')
  $('preview-target-path').textContent = target.path || '（服务端未返回路径）'
  const facts = $('preview-target-facts')
  facts.replaceChildren(h(document, 'span', { text: `targetId: ${target.targetId}${target.rootId ? ` · rootId: ${target.rootId}` : ''}${target.relative ? ` · 相对路径: ${target.relative}` : ''} ` }))
  const initial = snapshot?.writeTarget
  if (initial?.targetId && (initial.targetId !== target.targetId || (initial.path && target.path && initial.path !== target.path))) {
    facts.append(badge(document, '与初始快照目标不同', 'warning'))
    mode.textContent = '与初始快照不同'
    setTone(mode, 'warning')
  } else facts.append(badge(document, '与初始快照目标一致', ''))
}
// Target facts and switch states always mirror the server state, even while the settings tab is hidden.
function renderTargetAndSwitches() {
  if (!queue) return
  const settings = memory().settings
  const target = snapshot?.writeTarget || null
  $('settings-target-id').textContent = `targetId: ${target?.targetId ?? '—'}`
  setTone($('settings-target-id'), target ? 'info' : 'warning')
  $('settings-target-mode').textContent = target ? (/\.jsonc$/i.test(target.path) ? 'JSONC 优先写入' : 'JSON 目标') : '未绑定目标'
  $('settings-target-path').textContent = target?.path ?? '目标不可用或不安全，不能发布。'
  $('toggle-allow-writes').setAttribute('aria-checked', String(Boolean(settings.allowGlobalWrites)))
  $('toggle-claude-guard').setAttribute('aria-checked', String(Boolean(settings.claudeGuardEnabled)))
  $('settings-vibeguard-toggle').setAttribute('aria-checked', String(Boolean(settings.vibeguardEnabled)))
  $('settings-stale-reasoning-toggle').setAttribute('aria-checked', String(Boolean(settings.staleReasoningEnabled)))
}
function renderSettings() {
  if (!queue) return
  renderTargetAndSwitches()
  renderPreviewAll()
  renderPendingDrafts()
  renderLayerMarks()
}
function renderPreviewAll() {
  const stateBadge = $('preview-state-badge')
  if (!preview) {
    stateBadge.textContent = previewError || '尚未生成'
    setTone(stateBadge, previewError ? 'error' : 'warning')
    $('preview-snapshot-notice').hidden = true
    $('preview-target').hidden = true
    $('preview-diff-container').replaceChildren(h(document, 'div', { class: 'oc-diff-empty', text: previewError ? '预览未生成；请处理阻断项后重试。' : '尚未生成发布预览。' }))
    $('raw-changes-pre').textContent = '—'
    renderedPreviewId = null
  } else {
    const usable = usablePreview(preview)
    stateBadge.textContent = usable ? `固定修订 ${preview.revision}` : '快照已到期'
    setTone(stateBadge, usable ? 'success' : 'error')
    $('preview-snapshot-notice').hidden = false
    $('preview-meta-ids').textContent = `previewId: ${preview.previewId} · rev ${preview.revision} · diffDigest: ${preview.diffDigest}`
    if (renderedPreviewId !== preview.previewId) {
      renderChangeReview($('preview-diff-container'), preview.changes, document)
      $('raw-changes-pre').textContent = JSON.stringify(preview.changes ?? [], null, 2)
      renderedPreviewId = preview.previewId
    }
    renderPreviewTarget()
  }
  const list = $('prompt-resource-list')
  list.replaceChildren()
  if (!preview) list.append(h(document, 'div', { text: '尚未生成发布预览。' }))
  else if (!preview.assets?.length) list.append(h(document, 'div', { text: '无独立提示词资源变更。' }))
  for (const asset of preview?.assets || []) {
    const state = asset.beforeHash === null ? '缺失待补齐' : asset.beforeHash === asset.hash ? '已存在一致' : '将覆盖更新'
    list.append(h(document, 'div', { class: 'oc-row' }, h(document, 'span', { class: 'mono oc-small', text: asset.path }), badge(document, state, asset.beforeHash === null ? 'warning' : asset.beforeHash === asset.hash ? 'success' : 'warning'), h(document, 'span', { class: 'oc-small oc-muted', text: asset.hash })))
  }
  renderPreviewState()
}
function renderPreviewState() {
  if (!queue) return
  renderPublicationReceipt()
  const stateText = $('preview-state-text')
  if (!preview) stateText.hidden = true
  else {
    const usable = usablePreview(preview)
    const diverged = memory().text !== previewText || queue.state.revision !== preview.revision || queue.dirty()
    stateText.hidden = false
    stateText.textContent = !usable ? '快照已到期，请重新生成预览；旧操作只能查询结果。' : diverged ? `当前草稿与固定修订 ${preview.revision} 不同；本次仍发布固定快照，后续私有编辑保留。` : '固定快照 · 写入后需手动重载。'
    setTone(stateText, !usable ? 'error' : diverged ? 'warning' : '')
  }
  const blocked = blockers()
  const bannerNode = $('preview-blocker-banner')
  if (!blocked.length) bannerNode.hidden = true
  else {
    const [code, action] = blocked.includes('READ_ONLY') ? ['READ_ONLY', 'READ_ONLY'] : [blocked[0], blocked[0]]
    const text = blockerText[code] || [`发布阻断：${code}`, messages[code] ? `${messages[code]}本页输入已保留。` : '请处理服务端返回的阻断项后重新预览。', null]
    $('preview-blocker-title').textContent = blocked.map(item => item === 'FIELD_DRAFTS' ? '未完成字段输入' : item).join(' · ')
    $('preview-blocker-body').textContent = `${text[0]} ${text[1]}`
    $('preview-blocker-actions').replaceChildren(...(text[2] ? [button(document, text[2], { variant: 'primary', className: 'oc-btn-xs', onClick: text[3] })] : blocked.includes('FIELD_DRAFTS') ? [button(document, '查看未完成输入', { className: 'oc-btn-xs', onClick: () => $('pending-drafts-list').scrollIntoView?.() })] : []))
    bannerNode.hidden = false
  }
  renderChecks()
  $('preview-generate-btn').disabled = !canGenerate()
  renderStatus()
}
// Read-only results of the service's machine checks plus its reminders. There is nothing to
// tick: the publish button follows the checks and the blockers, and the service re-runs the
// same checks under its lock before writing.
function renderChecks() {
  const box = $('confirmations-list')
  const checks = Array.isArray(preview?.checks) ? preview.checks : []
  const failed = checks.filter(item => item.status === 'failed')
  box.replaceChildren()
  if (!preview) box.append(h(document, 'div', { class: 'oc-field-hint', text: '尚未生成发布预览。' }))
  else if (!checks.length) box.append(h(document, 'div', { class: 'oc-field-hint', text: preview.requiredConfirmations?.length ? '服务端返回了旧版确认清单，没有自动检查结果。' : '服务端未返回自动检查结果。' }))
  for (const item of checks) box.append(h(document, 'div', { class: 'oc-row', 'data-check': item.code },
    badge(document, item.status === 'passed' ? '通过' : '未通过', item.status === 'passed' ? 'success' : 'error'),
    h(document, 'span', { text: checkLabels[item.code] || '服务端检查项' }),
    h(document, 'code', { class: 'oc-badge', text: item.code })))
  const progress = $('confirm-progress-badge')
  if (!preview) { progress.textContent = '等待预览'; setTone(progress, '') }
  else if (!checks.length) { progress.textContent = '无检查结果'; setTone(progress, 'warning') }
  else { progress.textContent = failed.length ? `自动检查 ${failed.length} 项未通过` : `自动检查 ${checks.length} 项通过`; setTone(progress, failed.length ? 'error' : 'success') }
  renderWarnings()
  const blocked = blockers()
  const usable = preview ? usablePreview(preview) : false
  $('publish-exec-btn').disabled = !(preview && usable && !blocked.length && !busy() && !previewHasNoChanges())
  $('publish-hint-text').textContent = !preview ? (previewError ? `预览未生成：${previewError}` : '尚未生成发布预览')
    : !usable ? '快照已到期，请重新生成预览'
      : blocked.length ? `存在阻断项 (${blocked.join(', ')})，无法发布`
        : failed.length ? '自动检查未全部通过，无法发布'
          : previewHasNoChanges() ? '此固定快照没有待发布差异，无需再次发布。'
            : '自动检查已通过：发布固定快照，写入后需手动重载。'
}
// Reminders the service cannot verify, and every recovery handle this page still owes a result for.
function renderWarnings() {
  const box = $('publication-warnings')
  const rows = []
  for (const item of Array.isArray(preview?.warnings) ? preview.warnings : []) rows.push(h(document, 'div', { class: 'oc-row', 'data-warning': item.code },
    badge(document, warningLabels[item.code] || '提醒', 'warning'),
    h(document, 'span', { class: 'oc-small', text: item.message })))
  for (const handle of operations) {
    const state = { pending: '发布中', unknown: '未确认', conflict: '冲突', applied: '已写入' }[handle.state] || '待查询'
    const note = handle.code === 'NOT_FOUND' ? '服务端没有该编号的记录；结果无法确认，保留编号，不会重发。'
      : handle.state === 'conflict' ? '目标发生冲突；不覆盖、不自动重试，请核对目标文件。'
        : handle.state === 'unknown' ? '结果未知；不会自动重试发布。' : '结果尚未确认；查询前不会再次发布。'
    rows.push(h(document, 'div', { class: 'oc-row', 'data-operation': handle.operationId },
      badge(document, state, handle.state === 'applied' ? 'success' : 'warning'),
      h(document, 'code', { class: 'mono oc-small', text: handle.operationId }),
      h(document, 'span', { class: 'oc-small oc-muted', text: note }),
      h(document, 'span', { class: 'oc-spacer' }),
      button(document, '查询状态', { variant: 'ghost', className: 'oc-btn-xs', onClick: queryOperations })))
  }
  if (!recoveryReady) rows.push(h(document, 'div', { class: 'oc-row', 'data-warning': 'RECOVERY_STORAGE' },
    badge(document, '存储不可用', 'error'),
    h(document, 'span', { class: 'oc-small', text: `无法读取宿主存储中的发布恢复记录（${recoveryError || 'STORAGE_UNAVAILABLE'}）；读取成功前不会发布。` }),
    button(document, '重新读取', { variant: 'ghost', className: 'oc-btn-xs', onClick: restoreOperations })))
  for (const key of recoveryInvalid) rows.push(h(document, 'div', { class: 'oc-row', 'data-warning': 'INVALID_RECORD' },
    badge(document, '无法识别的记录', 'error'),
    h(document, 'span', { class: 'oc-small', text: `宿主存储记录 ${key} 不是有效的发布恢复记录；已原样保留，未查询。` })))
  box.replaceChildren(...rows)
  box.hidden = rows.length === 0
}
function renderPendingDrafts() {
  const box = $('pending-drafts-list')
  box.replaceChildren()
  box.hidden = fieldDrafts.size === 0
  if (!fieldDrafts.size) return
  box.append(h(document, 'div', { class: 'oc-banner-title', text: '未完成的字段输入（未写入草稿）' }))
  for (const [key, draft] of fieldDrafts) {
    // A draft whose original base no longer matches the live value is a conflict: it is kept, never
    // rebound, and the user must either cancel it or explicitly re-adopt it against the current value.
    // When the current raw text cannot be parsed, the live value is unknown: the draft (raw text and
    // original base) is still listed and can always be cancelled, but re-adoption waits until the
    // raw text is repaired — a parse failure is never treated as an absent field.
    const state = editor.draftState(key)
    const unparseable = state === 'unparseable'
    const conflicting = state === 'conflict'
    const row = h(document, 'div', { class: 'oc-row', 'data-draft': key, 'data-conflict': unparseable ? 'unparseable' : conflicting ? 'true' : 'false' },
      h(document, 'code', { class: 'mono oc-small', text: `${JSON.parse(key).join('.')} = ${JSON.stringify(draft.raw)}` }),
      h(document, 'span', { class: 'oc-field-hint', text: unparseable ? '当前草稿原文无法解析为 JSON / JSONC：未完成输入与它的原始基准已保留；修正原文前不能重新采用，可随时取消。' : conflicting ? '原字段已改变：未完成输入不会覆盖当前值，请明确取消或以当前值重新采用。' : draft.message || '输入未完成 · 已保留' }),
      h(document, 'span', { class: 'oc-spacer' }))
    if (unparseable) row.append(button(document, '打开原始 JSONC', { variant: 'ghost', className: 'oc-btn-xs', onClick: openRawModal }))
    if (conflicting) row.append(button(document, '以当前值重新采用', { variant: 'ghost', className: 'oc-btn-xs', onClick: () => { editor.rebaseDraft(key); renderPane(); renderSettings(); renderStatus() } }))
    row.append(button(document, '取消未完成输入', { variant: 'ghost', className: 'oc-btn-xs', onClick: () => { fieldDrafts.delete(key); renderPane(); renderSettings(); renderStatus() } }))
    box.append(row)
  }
}
async function openPreview() {
  if (!canGenerate()) return false
  const epoch = ++previewEpoch
  // Capture the revision and the text/hash actually saved at it BEFORE the request: the preview is
  // compiled from exactly that text, even when a later edit (N+1) is saved while the response is
  // still on its way. The pinned text shown as "本次固定原文" therefore always is revision N.
  const revision = queue.state.revision
  const savedText = queue.state.saved.text
  const savedHash = queue.state.hash
  const savedSettings = structuredClone(queue.state.saved.settings)
  previewBusy = true
  applied = false
  renderPreviewState()
  const stale = reason => {
    previewError = 'STALE_PREVIEW'
    preview = null
    toast('warning', '预览未采用', `${reason}请重新生成预览；本页输入已保留。`)
  }
  try {
    const next = await call('POST', '/workbench/preview', { revision, mode: 'publish' })
    if (epoch !== previewEpoch) { /* An applied recovery result invalidated this pre-publication request. */ }
    else if (next.revision !== revision) stale(`服务端预览返回的修订（${next.revision}）与请求的固定修订（${revision}）不一致。`)
    // sourceHash is the server hash of the compiled text; it must equal the saved draft hash of N.
    else if (typeof next.sourceHash === 'string' && savedHash && next.sourceHash !== savedHash) stale('服务端预览编译的原文与固定修订的已保存原文不一致。')
    else {
      preview = next
      previewText = savedText
      previewSettings = savedSettings
      previewError = ''
    }
  } catch (e) {
    if (epoch === previewEpoch) {
      previewError = error(e)
      preview = null
    }
  } finally {
    previewBusy = false
  }
  if (publicationReceipt && epoch === previewEpoch) publicationRefresh = preview ? 'ready' : 'failed'
  renderSettings()
  renderStatus()
  if (publicationRefreshPending) await refreshAfterPublication()
  return Boolean(preview)
}
// At most two saves: finish an existing flight, then flush edits made during it. If the
// user keeps editing, stop and offer a refresh retry rather than chasing an unbounded queue.
async function refreshAfterPublication() {
  if (!publicationReceipt || busy() || operations.length) return
  publicationRefreshPending = false
  publicationRefresh = 'waiting'
  actionBusy = true
  renderPreviewState()
  try {
    for (let round = 0; round < 2; round++) {
      if (fieldDrafts.size || ['failed', 'conflict', 'invalid'].includes(queue.state.phase)) break
      if (!queue.dirty() && queue.state.phase === 'saved') break
      await queue.flush()
    }
  } finally { actionBusy = false }
  if (!canGenerate()) {
    publicationRefresh = 'blocked'
    renderSettings()
    return
  }
  if (queue.state.layers && !queue.dirty() && !fieldDrafts.size) {
    const before = memory().text, revision = queue.state.revision
    try {
      const next = await call('GET','/workbench')
      if (!queue.dirty() && !fieldDrafts.size && queue.state.phase === 'saved' && memory().text === before && queue.state.revision === revision) {
        queue.acceptLatest(next); snapshot=next; renderAll()
      }
    } catch (e) { publicationRefresh='failed'; error(e); renderSettings(); return }
  }
  await openPreview()
}
// ---- publication recovery (one durable handle per operation; see recovery.js) ----
// The host bridge is the only durable store; window.localStorage can be blocked in the sandboxed
// panel and is read only for the legacy record older versions left there.
function ensureRecovery() {
  if (recovery) return
  let store = null
  // Reading the identifier itself throws in a sandboxed iframe: that only means "no legacy record".
  try { store = localStorage ?? null } catch { store = null }
  recovery = createRecovery({ storage: host?.storage, legacy: createLegacy(store) })
}
// Restored handles are QUERY-ONLY: each result is unknown, so nothing is ever re-sent, and a new
// publish waits until every handle has been resolved.
async function restoreOperations() {
  ensureRecovery()
  // A publish in flight owns its unsaved-or-saved handle; re-reading the list meanwhile must not
  // replace the page's handle list under it (the button stays closed until the read is repeated).
  if (operationBusy) return
  // The legacy record is read best-effort: an unusable one is reported and left untouched, and it
  // never keeps the host store from being read or a later publish from being saved.
  const legacyRaw = recovery.legacy.raw()
  const legacyId = parseLegacyOperation(legacyRaw ?? '')
  const unusableLegacy = Boolean(legacyRaw && !legacyId)
  operations = legacyId ? [{ legacy: true, operationId: legacyId, revision: null, state: 'unknown', runtime: 'pending', code: null }] : []
  recoveryError = ''
  recoveryInvalid = []
  try {
    const { handles, invalid } = await recovery.list()
    recoveryInvalid = invalid
    for (const item of handles) if (!operations.some(item2 => item2.operationId === item.operationId)) {
      operations.push({ key: item.key, operationId: item.operationId, revision: item.revision, state: 'unknown', runtime: 'pending', code: null })
    }
    recoveryReady = true
  } catch (e) {
    // The list could not be read. Nothing is dropped and nothing stands in for it in memory:
    // publishing simply stays closed until a later read succeeds.
    recoveryReady = false
    recoveryError = e?.message || 'STORAGE_UNAVAILABLE'
  }
  if (operations.length) toast('warning', '上次发布结果待查询', `${operations.map(item => item.operationId).join('、')}；不会自动重试发布，查询到结果前不能再次发布。`, [['查询状态', queryOperations, 'primary']])
  else if (unusableLegacy) toast('error', '无法识别的发布恢复记录', '本地保存的旧版发布恢复编号格式无效，未发起查询；原记录保持不变。')
  if (queue) { renderSettings(); renderStatus() }
}
// Forgets this one handle and removes exactly its own record. Other handles are untouched.
async function forget(handle) {
  operations = operations.filter(item => item !== handle)
  try {
    if (handle.legacy) recovery.legacy.remove(handle.operationId)
    else if (handle.key) await recovery.remove(handle)
  } catch (e) {
    // The result is known, but the durable record stayed: it comes back on the next load as an
    // already-resolved handle and is queried again — never re-sent.
    toast('warning', '恢复记录未能清除', `发布结果已确认，但本地恢复编号 ${handle.operationId} 未能删除；下次加载会再次查询该编号（不会重发）。`)
  }
}
async function handleOperation(result, handle) {
  if (!handle || !operations.includes(handle)) return
  if (result?.operationId !== handle.operationId) {
    handle.state = 'unknown'
    toast('error', '返回编号不匹配', '发布结果仍未确认；恢复编号已保留。', [['查询状态', queryOperations, 'primary']])
    return
  }
  handle.state = result.state
  handle.runtime = result.runtime
  handle.code = result.code
  if (result.state === 'applied') {
    await forget(handle)
    applied = true
    publicationReceipt = { revision: handle.revision ?? result.revision ?? null, operationId: handle.operationId }
    publicationRefresh = 'waiting'
    publicationRefreshPending = true
    previewEpoch++
    preview = null
    previewError = ''
    renderedPreviewId = null
    toast('success', '所列配置变更已写入 · 待手动重载', '独立资源与运行态另行确认。')
    return
  }
  toast('warning', result.state === 'conflict' ? '目标发生冲突' : '发布结果待确认', `${result.state === 'conflict' ? '不覆盖、不自动重试，' : '不会自动重试，'}请保留恢复编号 ${handle.operationId} 并核对目标。`, [['查询状态', queryOperations, 'primary']])
}
// Queries every outstanding handle by its own id. Nothing is ever re-sent, and a query that
// fails or comes back NOT_FOUND leaves the handle in place with its result still unknown.
async function queryOperations() {
  for (const handle of [...operations]) {
    try {
      const result = await call('GET', `/workbench/operations/${handle.operationId}`)
      await handleOperation(result.operation, handle)
    } catch (e) {
      handle.code = e?.code === 'NOT_FOUND' ? 'NOT_FOUND' : handle.code
      toast('warning', '结果仍未确认', `恢复编号 ${handle.operationId}：${e?.message || '无法查询'}。编号已保留，不会自动重试发布。`)
    }
  }
  if (queue) { renderSettings(); renderStatus() }
  if (publicationRefreshPending) await refreshAfterPublication()
}
async function publish() {
  // Single flight: the lock is taken before the first await, so consecutive clicks cannot
  // create a second id or a second request.
  if (!preview || !usablePreview(preview) || operationBusy || operations.length || !recoveryReady) return
  if (blockers().length || previewHasNoChanges()) return
  // The posted targetId comes from the same value the review area displays (see previewTarget()).
  const target = previewTarget()
  if (!target) { toast('error', '发布目标不可用', '预览返回的目标标识缺失或不一致；未发送请求，请重新生成预览。'); return }
  operationBusy = true
  renderStatus()
  renderPreviewState()
  // No attestations are sent: the service gates the write with its own machine checks.
  const body = { operationId: browserId(), previewId: preview.previewId, revision: preview.revision, diffDigest: preview.diffDigest, targetId: target.targetId, confirmations: [] }
  const handle = { operationId: body.operationId, revision: body.revision, state: 'pending', runtime: 'pending', code: null }
  try {
    // Durable handle first: a write that could not be traced afterwards is never started.
    Object.assign(handle, await recovery.save(body.operationId, body.revision))
  } catch (e) {
    // Only this unsent, in-memory handle is dropped; every stored recovery record is untouched.
    operationBusy = false
    toast('error', '无法保留发布恢复编号，未发送请求。', `${e?.message === 'STORAGE_UNAVAILABLE' ? '宿主存储不可用' : e?.message || '宿主存储写入失败'}；本页预览与草稿保持不变。`)
    renderSettings()
    renderStatus()
    return
  }
  operations.push(handle)
  try {
    const result = await call('POST', '/workbench/operations', body)
    await handleOperation(result.operation, handle)
  } catch (e) {
    if (e.disposition?.operationStarted === false) {
      // The request provably never started: this page's own unsent handle may be dropped.
      preview = null
      toast('error', '本次未提交发布', `${e.message}本页原文仍保留，请重新预览。`)
      await forget(handle)
    } else {
      handle.state = 'unknown'
      toast('warning', '发布结果未知；不会自动重试', `已保留恢复编号 ${body.operationId}，可查询状态。`, [['查询状态', queryOperations, 'primary']])
    }
  } finally {
    operationBusy = false
  }
  renderSettings()
  renderStatus()
  renderPreviewState()
  if (publicationRefreshPending) await refreshAfterPublication()
}
async function confirmReplace(route, title, extra = {}) {
  if (!queue) return
  if (busy() || ['failed', 'conflict'].includes(queue.state.phase)) { toast('warning', '当前无法替换草稿', '请先处理保存失败或冲突，并等待进行中的操作结束。'); return }
  actionBusy = true
  renderStatus()
  try { await queue.replace(body => call('POST', route, { ...body, ...extra }), () => call('GET', '/workbench')) } catch (e) { toast('error', title, e.message) }
  finally { actionBusy = false }
  if (queue.state.phase === 'saved') {
    invalidateUndo(route.endsWith('import-native') ? '导入原生配置已更新草稿结构，先前的列表撤销记录已失效。' : '已重置为默认工作台草稿，先前的列表撤销记录已失效。')
    applied = false
    toast('success', title, '私有草稿已更新并自动保存；未发布。')
  } else if (queue.state.error) error(queue.state.error)
  renderAll()
  if (publicationRefreshPending) await refreshAfterPublication()
}

// ---- modals ----
let addAgentFlight = false, addAgentGeneration = 0
function clearAgentErrors() {
  for (const key of ['id','model','inherit','form']) {
    $(`add-agent-${key}-error`).hidden = true
    $(`add-agent-${key}`)?.removeAttribute('aria-invalid')
  }
}
function agentFormError(e) {
  const key = ['id','model','inherit'].includes(e.field) ? e.field : 'form'
  $(`add-agent-${key}-error`).textContent = e.message
  $(`add-agent-${key}-error`).hidden = false
  if (key !== 'form') { $(`add-agent-${key}`).setAttribute('aria-invalid','true'); $(`add-agent-${key}`).focus?.() }
}
function agentFormInput() {
  return { id: $('add-agent-id').value, mode: $('add-agent-mode').value, model: $('add-agent-model').value,
    inherit: $('add-agent-inherit').value, description: $('add-agent-description').value }
}
function agentFormGuard() {
  if (!queue) throw new Error('草稿尚未连接，请稍后重试。')
  if (fieldDrafts.size) throw new Error('还有未完成的字段输入，请先完成或修正这些字段；输入已保留。')
  if (busy() || operations.length || ['failed','conflict'].includes(queue.state.phase)) throw new Error('请先处理保存失败或冲突，并等待进行中的操作结束后重试。')
}
function openAddAgent() {
  if (!queue || $('add-agent-modal').open) return
  addAgentGeneration++; addAgentFlight = false
  $('add-agent-submit').disabled = false; $('add-agent-submit').textContent = '加入草稿'
  for (const id of ['id','description','inherit']) $(`add-agent-${id}`).value = ''
  $('add-agent-mode').value = 'model'
  $('add-agent-model-wrap').hidden = false; $('add-agent-inherit-wrap').hidden = true
  $('add-agent-model-mount').replaceChildren()
  mountCombobox($('add-agent-model-mount'), { id: 'add-agent-model', label: '模型标识', value: '',
    placeholder: '输入 provider/model 或选择目录建议', options: modelOptions, describe: describeModel,
    popupTitle: '目录建议 · 可自由输入', doc: document, onApply: () => {} })
  $('add-agent-model').setAttribute('aria-describedby','add-agent-model-error')
  clearAgentErrors()
  openDialog('add-agent-modal'); $('add-agent-id').focus?.()
}
async function submitAddAgent(event) {
  event.preventDefault()
  if (addAgentFlight || !$('add-agent-modal').open) return
  clearAgentErrors()
  try { agentFormGuard(); validateNewAgent(memory().text, agentFormInput()) } catch (e) { agentFormError(e); return }
  addAgentFlight = true
  const generation = addAgentGeneration
  $('add-agent-submit').disabled = true; $('add-agent-submit').textContent = '核对名称…'
  try {
    const metadata = await call('GET','/workbench')
    if (generation !== addAgentGeneration || !$('add-agent-modal').open) return
    const names = metadata.targetAgentNames
    if (!Array.isArray(names) || names.some(name => typeof name !== 'string')) throw new Error('暂时无法确认目标配置中的角色名称，输入已保留，请重试。')
    // Never accept the remote draft: local edits/settings may have changed during this read.
    agentFormGuard()
    const text = memory().text
    const addition = validateNewAgent(text, agentFormInput(), names)
    const next = insertAgent(text, addition)
    queue.editText(next)
    invalidateUndo('新增角色后，先前的列表撤销记录已失效。')
    selected = JSON.stringify(['agents',addition.id])
    applied = false
    closeDialog('add-agent-modal')
    switchTab('roles'); renderAll(); $('role-title')?.focus?.()
    toast('success','已加入私有草稿 · 待发布','正在自动保存；发布并手动重载后生效，当前进程不受影响。')
  } catch (e) {
    if (generation === addAgentGeneration && $('add-agent-modal').open) agentFormError(e)
  } finally {
    if (generation === addAgentGeneration) {
      addAgentFlight = false; $('add-agent-submit').disabled = false; $('add-agent-submit').textContent = '加入草稿'
    }
  }
}
function rawBytes() { $('raw-byte-badge').textContent = `${bytes($('raw-jsonc-textarea').value).toLocaleString()} / 50,000 bytes` }
function openRawModal() {
  $('raw-jsonc-textarea').value = memory().text
  $('raw-error-text').hidden = true
  rawBytes()
  openDialog('raw-modal')
  $('raw-jsonc-textarea').focus?.()
}
function diagSummary() {
  const lines = [`状态: ${catalogLabel()} (${catalog.status})`, `来源: ${catalogRaw?.source || 'host-cli'} · provenance: ${catalogRaw?.provenance || 'unverified'}`, `模型条目: ${catalog.models.length}`]
  if (catalog.diagnostics.length) lines.push('诊断:', ...catalog.diagnostics.map(code => `  ${code}`))
  else lines.push('诊断: 无')
  if (catalogRaw?.cache) lines.push(`缓存: ${catalogRaw.cache.hit ? 'hit' : 'miss'} · ttl ${catalogRaw.cache.ttlMs ?? 60000}ms`)
  if (catalogRaw?.fetchedAt) lines.push(`fetchedAt: ${catalogRaw.fetchedAt}`)
  if (catalogRaw?.error) lines.push(`错误: ${catalogRaw.error.code || catalogRaw.error}`)
  if (catalogRaw?.refresh) lines.push(`刷新: ${catalogRaw.refresh.kind || 'cli'}`)
  return lines.join('\n')
}
function openDiagModal() {
  $('diag-raw-pre').textContent = catalogRaw ? diagSummary() : '尚未探测'
  $('diag-toggle-logs').setAttribute('aria-checked', String(logs))
  openDialog('diag-modal')
}
function setLogs(next) {
  logs = next
  if (logTimer) { clearTimeout(logTimer); logTimer = null }
  if (logs) logTimer = setTimeout(() => { logs = false; trace.clear() }, 1800000)
  $('diag-toggle-logs').setAttribute('aria-checked', String(logs))
}
function openImport() {
  $('import-error').hidden = true
  openDialog('import-dialog')
}

// ---- tabs / context bar ----
function switchTab(next, focus = false) {
  tab = next
  for (const [id, view, name] of [['tab-roles', 'view-roles', 'roles'], ['tab-settings', 'view-settings', 'settings']]) {
    const on = name === tab
    $(id).setAttribute('aria-selected', String(on))
    $(id).tabIndex = on ? 0 : -1
    $(view).hidden = !on
  }
  if (tab === 'settings') renderSettings()
  else { renderTargetAndSwitches(); renderNav(); renderPane() }
  if (focus) $(`tab-${tab}`).focus?.()
}
function bind() {
  $('layer-all').addEventListener('click',()=>{ pendingOnly=false; renderLayerOverview(); renderLayerMarks() })
  $('layer-pending').addEventListener('click',()=>{ pendingOnly=true; renderLayerOverview(); renderLayerMarks() })
  $('layer-summary').addEventListener('click',()=>{ switchTab('settings'); $('layer-publish-summary').scrollIntoView?.() })
  for (const choice of ['saved','global']) $(`layer-adopt-${choice}`).addEventListener('click',()=> {
    if (fieldDrafts.size) { toast('warning','存在未完成输入','请先完成或取消字段输入后再选择。'); return }
    showData(choice === 'saved' ? '采用已保存草稿' : '继承全局配置', choice === 'saved' ? '将当前已保存草稿相对全局配置的差异作为修改；原始草稿保留备份。' : '将使用全局配置与默认补齐项替换草稿；原始草稿保留备份。', { confirmLabel:'采用', onConfirm:()=>confirmReplace('/workbench/adopt-layers','已采用配置',{choice}) })
  })
  for (const id of ['picker', 'raw-modal', 'diag-modal', 'data-dialog', 'import-dialog', 'add-agent-modal']) {
    $(id).addEventListener('close', () => {
      const target = $(id).returnFocus
      // A delayed close may outlive a re-render; fall back to the live control with the same id.
      if (target) {
        if (target.isConnected === false && target.id) document.getElementById(target.id)?.focus?.()
        else target.focus?.()
      }
      if (queue) { renderStatus(); renderPreviewState() }
    })
  }
  $('tab-roles').addEventListener('click', () => switchTab('roles'))
  $('add-agent-btn').addEventListener('click', openAddAgent)
  $('add-agent-form').addEventListener('submit', submitAddAgent)
  for (const id of ['add-agent-close','add-agent-cancel']) $(id).addEventListener('click', () => closeDialog('add-agent-modal'))
  $('add-agent-modal').addEventListener('close', () => { addAgentGeneration++; addAgentFlight = false })
  $('add-agent-mode').addEventListener('change', () => {
    $('add-agent-model-wrap').hidden = $('add-agent-mode').value !== 'model'
    $('add-agent-inherit-wrap').hidden = $('add-agent-mode').value !== 'inherit'
    clearAgentErrors()
  })
  $('tab-settings').addEventListener('click', () => switchTab('settings'))
  for (const id of ['tab-roles', 'tab-settings']) $(id).addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    switchTab(tab === 'roles' ? 'settings' : 'roles', true)
  })
  $('ctx-tools-toggle').addEventListener('click', () => {
    const bar = $('context-bar')
    const open = bar.dataset.mobileOpen !== 'true'
    bar.dataset.mobileOpen = String(open)
    $('ctx-tools-toggle').setAttribute('aria-expanded', String(open))
    $('ctx-tools-state').textContent = open ? '收起 ▴' : '展开 ▾'
  })
  $('ctx-apply-btn').addEventListener('click', () => applyDirectory())
  $('ctx-dir-input').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); applyDirectory() } })
  $('catalog-refresh-btn').addEventListener('click', async () => { await refreshCatalog(true); toast('info', '已请求刷新目录建议', `${catalogLabel()}${catalogDescription() ? ` · ${catalogDescription()}` : ''}。`) })
  $('open-raw-btn').addEventListener('click', openRawModal)
  $('open-diag-btn').addEventListener('click', openDiagModal)
  $('import-native-btn').addEventListener('click', openImport)
  $('reset-defaults-btn').addEventListener('click', () => showData('重置为内置默认', '将把插件私有草稿原文替换为内置默认配置；写入开关与守卫设置保留，不发布。普通角色仅重置 preset 草稿，根 agents 不变；被覆盖字段在 preset 中的潜在修改会重置，但当前生效值不变。', { confirmLabel: '重置草稿', onConfirm: () => confirmReplace('/workbench/reset-defaults', '重置为内置默认') }))
  $('global-toast-close').addEventListener('click', () => { $('global-toast').hidden = true })
  $('toggle-allow-writes').addEventListener('click', () => { queue.editSetting('allowGlobalWrites', !memory().settings.allowGlobalWrites); renderSettings(); renderStatus() })
  $('toggle-claude-guard').addEventListener('click', () => { queue.editSetting('claudeGuardEnabled', !memory().settings.claudeGuardEnabled); renderSettings(); renderStatus() })
  for (const [id, key] of [['settings-vibeguard-toggle', 'vibeguardEnabled'], ['settings-stale-reasoning-toggle', 'staleReasoningEnabled']]) {
    $(id).addEventListener('click', () => { queue.editSetting(key, !memory().settings[key]); renderSettings(); renderStatus() })
  }
  $('preview-generate-btn').addEventListener('click', openPreview)
  $('publication-refresh-retry').addEventListener('click', refreshAfterPublication)
  $('view-pinned-btn').addEventListener('click', () => showData('本次固定草稿原文 · 发布时编译为受管 preset', previewText))
  $('publish-exec-btn').addEventListener('click', publish)
  $('mobile-scope-select').addEventListener('change', () => select($('mobile-scope-select').value))
  $('raw-close-btn').addEventListener('click', () => closeDialog('raw-modal'))
  $('raw-cancel-btn').addEventListener('click', () => closeDialog('raw-modal'))
  $('raw-jsonc-textarea').addEventListener('input', rawBytes)
  $('raw-apply-btn').addEventListener('click', () => {
    const text = $('raw-jsonc-textarea').value
    try { parseNative(text) } catch (e) { $('raw-error-msg').textContent = e.message; $('raw-error-text').hidden = false; return }
    $('raw-error-text').hidden = true
    applyRawText(text, '原始 JSONC 已被手动应用，先前的列表单步撤销记录已失效。')
    closeDialog('raw-modal')
  })
  $('diag-close-btn').addEventListener('click', () => closeDialog('diag-modal'))
  $('diag-ok-btn').addEventListener('click', () => closeDialog('diag-modal'))
  $('diag-toggle-logs').addEventListener('click', () => setLogs(!logs))
  $('diag-export-btn').addEventListener('click', () => showData('诊断元数据', trace.export()))
  $('diag-clear-btn').addEventListener('click', () => { trace.clear(); toast('info', '已清空本页诊断元数据', '') })
  $('picker-close').addEventListener('click', closePicker)
  $('picker-cancel').addEventListener('click', closePicker)
  $('search').addEventListener('input', () => { pickerActive = -1; renderOptions() })
  $('search').addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return
    // Navigation and apply use the same filtered list the options were rendered from.
    const count = pickerList.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!count) return
      event.preventDefault()
      pickerActive = event.key === 'ArrowDown' ? (pickerActive + 1) % count : (pickerActive <= 0 ? count - 1 : pickerActive - 1)
      renderOptions()
    } else if (event.key === 'Enter' && pickerActive >= 0) {
      const item = pickerList[pickerActive]
      if (!item) return
      event.preventDefault()
      applyPicker(item)
    }
  })
  $('refresh').addEventListener('click', () => refreshCatalog(true))
  $('data-close').addEventListener('click', () => { confirmAction = null; closeDialog('data-dialog') })
  $('data-confirm').addEventListener('click', async () => {
    const fn = confirmAction
    if (!fn) return
    confirmAction = null
    closeDialog('data-dialog')
    await fn()
  })
  $('import-close').addEventListener('click', () => closeDialog('import-dialog'))
  $('import-cancel').addEventListener('click', () => closeDialog('import-dialog'))
  $('import-from-target-btn').addEventListener('click', () => { closeDialog('import-dialog'); confirmReplace('/workbench/import-native', '导入原生配置为草稿') })
  $('import-confirm').addEventListener('click', () => {
    const text = $('import-text').value
    try { parseNative(text) } catch (e) { $('import-error').textContent = e.message; $('import-error').hidden = false; return }
    $('import-error').hidden = true
    closeDialog('import-dialog')
    applyRawText(text, '导入的原文已替换草稿，先前的列表单步撤销记录已失效。')
  })
  window.addEventListener('beforeunload', event => {
    if (queue && (queue.dirty() || fieldDrafts.size)) { event.preventDefault(); event.returnValue = '' }
  })
}
async function applyDirectory() {
  const directory = $('ctx-dir-input').value.trim()
  const outcome = await selectContext(directory || null, { notify: true })
  if (outcome === 'applied') toast('info', '已应用目录', `后续目录建议按 ${contextDirectory || '未绑定目录'} 作用域探测。`)
}

async function init() {
  bind()
  host = connectHost()
  host.onReady?.(context => { applyHostReady(context,document.documentElement); renderHostMode(); selectContext(context.directory) })
  host.onDirectory?.(directory => selectContext(directory))
  try { snapshot = await call('GET', '/workbench') } catch (e) { error(e); $('draft-status-badge').textContent = '未连接'; setTone($('draft-status-badge'), 'error'); return }
  queue = createDraftQueue(snapshot, body => call('PATCH', '/workbench/draft', body), stateChanged)
  // Not awaited: the panel renders at once with publishing closed, and restoreOperations() re-renders
  // once the durable recovery list has been read (or reports why it could not be).
  restoreOperations()
  renderAll()
  refreshCatalog()
  setInterval(() => { renderPreviewState(); if (!refreshing) refreshCatalog() }, 15000)
}
init()
