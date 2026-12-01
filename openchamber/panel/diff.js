// Semantic publication preview: group real server `changes` by scope/role/field the way the
// accepted prototype does (oc-diff-scope boxes with before/after chips). Source records are
// never rewritten: every row keeps its original index and the raw record stays inspectable.
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Expand object ancestors without changing source changes/digest. Absence is explicit,
// because the protocol represents missing sides with null on added/deleted records.
export function projectChanges(changes) {
  const rows = []
  function walk(path, before, after, hasBefore, hasAfter, index) {
    if (hasBefore && hasAfter && same(before, after)) return
    if ((object(before) || !hasBefore) && (object(after) || !hasAfter) && ((hasBefore && object(before)) || (hasAfter && object(after)))) {
      const keys = new Set([...Object.keys(object(before) ? before : {}), ...Object.keys(object(after) ? after : {})])
      if (keys.size) { for (const k of keys) walk([...path, k], before?.[k], after?.[k], hasBefore && Object.hasOwn(before || {}, k), hasAfter && Object.hasOwn(after || {}, k), index); return }
    }
    let scope = '全局根配置', role = '结构与其他字段', field = path
    if (path[0] === 'preset') { scope = '激活 preset'; role = '当前指向'; field = path.slice(1) }
    else if (path[0] === '@metadata') { scope = '独立守卫'; role = '守卫设置'; field = path.slice(1) }
    else if (path[0] === 'presets') {
      scope = `受管 preset · ${path[1] ?? '结构'}`
      if (['agents', 'acpAgents'].includes(path[2])) { role = `${path[2]} / ${path[3] ?? '结构'}`; field = path.slice(4) }
      else if (path[2] === 'council') { role = `Council / ${path.slice(3, -1).join(' / ') || '结构'}`; field = path.slice(-1) }
      else field = path.slice(2)
    }
    else if (path[0] === 'council') { scope = '全局 Council'; role = path[1] === 'presets' ? `席位 / ${path.slice(2, -1).join(' / ') || '结构'}` : 'Council 设置'; field = path.slice(-1) }
    else if (['agents', 'acpAgents'].includes(path[0])) { scope = '全局根配置'; role = `${path[0]} / ${path[1] ?? '结构'}`; field = path.slice(2) }
    rows.push({ path, before, after, hasBefore, hasAfter, kind: !hasBefore ? 'added' : !hasAfter ? 'deleted' : 'changed', index, scope, role, field })
  }
  changes.forEach((c, index) => walk(c.keys || [], c.before, c.after, c.kind !== 'added', c.kind !== 'deleted', index))
  return rows
}

const KIND = { changed: ['变更', 'info'], added: ['新增', 'success'], deleted: ['已删除 / 移除', 'error'] }
// One distinguishable JSON representation for every type: "null" vs null, "1" vs 1, "" explicit.
// Absence and deletion are separate words and never go through this formatter.
export const show = value => JSON.stringify(value)
const clip = (text, max = 220) => text.length > max ? `${text.slice(0, max)}…` : text

export function renderChangeReview(container, changes, document = globalThis.document) {
  container.replaceChildren()
  const make = (t, s, cls) => { const n = document.createElement(t); if (cls) n.className = cls; if (s !== undefined && s !== null) n.textContent = s; return n }
  const rows = projectChanges(changes || [])
  const groups = new Map()
  // Raw traceability without per-leaf copies: every original change record is serialized and
  // mounted ONCE per change index; each row links to that shared record.
  const records = new Map()
  const indexBox = make('div', null, 'oc-diff-raw-index')
  for (const r of rows) {
    let group = groups.get(r.scope)
    if (!group) {
      group = make('div', null, 'oc-diff-scope'); group.dataset.scope = r.scope
      group.append(make('div', null, 'oc-diff-scope-head'), make('div', null, 'oc-diff-items'))
      container.append(group); groups.set(r.scope, group)
    }
    group._count = (group._count || 0) + 1
    group._roles = group._roles || new Set(); group._roles.add(r.role)
    const item = make('div', null, 'oc-diff-item'); item.dataset.kind = r.kind; item.dataset.changeIndex = String(r.index)
    const keyRow = make('div', null, 'oc-diff-key-row')
    keyRow.append(make('span', r.path.join(' / ') || '(根)', 'oc-diff-key mono'))
    if (r.role !== '结构与其他字段') keyRow.append(make('span', r.role, 'oc-badge mono'))
    keyRow.append(make('span', KIND[r.kind][0], 'oc-badge')); keyRow.lastChild.setAttribute('data-tone', KIND[r.kind][1])
    item.append(keyRow)
    const vals = make('div', null, 'oc-diff-vals')
    const beforeText = r.hasBefore ? show(r.before) : ''
    const afterText = r.hasAfter ? show(r.after) : ''
    const before = make('span', r.hasBefore ? clip(beforeText) : '(未声明)', r.hasBefore ? 'oc-val-before mono' : 'oc-muted mono')
    if (r.hasBefore && beforeText.length > 220) before.title = beforeText
    vals.append(before, make('span', '→', 'oc-muted'))
    if (r.hasAfter) { const after = make('span', clip(afterText), 'oc-val-after mono'); if (afterText.length > 220) after.title = afterText; vals.append(after) }
    else vals.append(make('span', r.hasBefore && object(r.before) ? '结构已删除' : '已删除', 'oc-val-deleted mono'))
    item.append(vals)
    if (Array.isArray(r.before) || Array.isArray(r.after)) {
      const list = make('div', null, 'oc-diff-array')
      list.append(make('div', '编号前后列表 · 保留每次出现、重复与顺序', 'oc-small oc-muted'))
      for (const [name, v] of [['之前', r.before], ['之后', r.after]]) if (Array.isArray(v)) list.append(make('pre', `${name}\n${v.map((x, i) => `${i + 1}. ${JSON.stringify(x)}`).join('\n') || '[]'}`, 'oc-pre'))
      item.append(list)
    }
    let record = records.get(r.index)
    if (!record) {
      record = make('details', null, 'oc-diff-raw'); record.id = `change-raw-${r.index}`
      record.append(make('summary', `原始 changes[${r.index}]`), make('pre', JSON.stringify(changes[r.index], null, 2), 'oc-pre'))
      records.set(r.index, record); indexBox.append(record)
    }
    const ref = make('button', `原始 changes[${r.index}]`, 'oc-btn oc-btn-xs oc-btn-ghost oc-diff-ref')
    ref.type = 'button'; ref.dataset.changeIndex = String(r.index)
    ref.addEventListener('click', () => { record.open = true; record.scrollIntoView?.() })
    item.append(ref)
    group.lastChild.append(item)
  }
  for (const [scope, group] of groups) {
    const head = group.firstChild
    head.append(make('span', scope), make('span', `${group._count} 项`, 'oc-badge'))
  }
  if (!rows.length) container.append(make('div', '受管配置无差异。', 'oc-diff-empty'))
  if (records.size) {
    indexBox.prepend(make('div', `原始记录索引 · 每条 change 只挂载一次（共 ${records.size} 条）`, 'oc-small oc-muted'))
    container.append(indexBox)
  }
  const all = make('details', null, 'oc-card oc-card-elevated oc-diff-all')
  all.append(make('summary', `完整原始 changes (${(changes || []).length} 条)`, 'oc-summary'), make('pre', JSON.stringify(changes ?? [], null, 2), 'oc-pre'))
  container.append(all)
  container.dataset.changes = String((changes || []).length)
  container.dataset.rows = String(rows.length)
}
