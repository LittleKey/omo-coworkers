import test from 'node:test'
import assert from 'node:assert/strict'
import { harness, checksReply, setValue, button } from './panel-harness.mjs'

const text = '{"agents":{"designer":{"model":"p/first","temperature":0.5}}}'
const tick = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
const calls = (a, route, method = 'POST') => a.calls.filter(c => c.method === method && c.path === route)
const applied = body => ({ ok: true, operation: { operationId: body.operationId, revision: body.revision, state: 'applied', runtime: 'pending' } })
const preview = (body, changes = [], extra = {}) => ({ ok: true, previewId: `preview-${body.revision}-${changes.length}`, revision: body.revision,
  sourceHash: body.revision === 1 ? 'draft' : 'saved', diffDigest: 'digest', expiresAt: Date.now() + 60000,
  checks: checksReply(), requiredConfirmations: [], blockers: [], changes, assets: [{ path: 'prompt.md', hash: 'asset', beforeHash: 'asset' }],
  target: { targetId: 'target', path: '/fixture/omo.json' }, writeTarget: { targetId: 'target', path: '/fixture/omo.json' }, ...extra })
const change = [{ keys: ['agents', 'designer', 'model'], kind: 'modified', before: 'p/old', after: 'p/first' }]
async function start(options = {}) {
  let count = 0
  const a = await harness({ text, operationReply: applied, previewReply: body => preview(body, ++count === 1 ? change : []), ...options })
  a.$('tab-settings').click()
  a.$('preview-generate-btn').click()
  await tick()
  return a
}
function edit(a, model) { a.$('tab-roles').click(); setValue(a.$('model-input-designer'), model, { change: true }); a.$('tab-settings').click() }

test('applied publication refreshes automatically, keeps independent receipt and disables an empty publication', async () => {
  const a = await start()
  a.$('publish-exec-btn').click(); await tick()
  assert.equal(calls(a, '/workbench/preview').length, 2)
  assert.equal(a.$('publish-receipt').hidden, false)
  const op = JSON.parse(calls(a, '/workbench/operations')[0].body)
  assert.match(a.$('publish-receipt-text').textContent, /已发布修订 1/)
  assert.ok(a.$('publish-receipt-text').textContent.includes(op.operationId))
  assert.match(a.$('publication-refresh-text').textContent, /没有待发布差异/)
  assert.equal(a.$('publish-exec-btn').disabled, true)
  assert.equal(a.hostStore.size, 0)
  edit(a, 'p/later')
  assert.equal(a.$('publish-receipt').hidden, false)
  assert.match(a.$('publication-refresh-text').textContent, /新修改/)
})

test('refresh failure preserves receipt; retry sends preview only', async () => {
  let count = 0
  const a = await start({ previewReply: body => ++count === 2 ? { ok: false, error: { code: 'SERVICE_UNAVAILABLE', reason: 'preview unavailable' } } : preview(body, count === 1 ? change : []) })
  a.$('publish-exec-btn').click(); await tick()
  const receipt = a.$('publish-receipt-text').textContent
  assert.match(a.$('publication-refresh-text').textContent, /刷新失败/)
  a.$('publication-refresh-retry').click(); await tick()
  assert.equal(calls(a, '/workbench/operations').length, 1)
  assert.equal(calls(a, '/workbench/preview').length, 3)
  assert.equal(a.$('publish-receipt-text').textContent, receipt)
  assert.match(a.$('publication-refresh-text').textContent, /没有待发布差异/)
})

test('edits during publication are saved before refresh; receipt N stays distinct from preview N+1', async () => {
  const gate = deferred()
  const a = await start({ operationReply: async body => { await gate.promise; return applied(body) }, previewReply: body => preview(body, change) })
  a.$('publish-exec-btn').click(); await tick()
  edit(a, 'p/later')
  gate.resolve(); await tick()
  assert.equal(a.patchBodies().length, 1)
  assert.match(a.patchBodies()[0].text, /p\/later/)
  assert.equal(JSON.parse(calls(a, '/workbench/preview').at(-1).body).revision, 2)
  assert.match(a.$('publish-receipt-text').textContent, /已发布修订 1/)
  assert.match(a.$('publication-refresh-text').textContent, /修订 2，仍有待发布变更/)
  a.$('view-pinned-btn').click()
  assert.equal(a.$('data-text').textContent, a.patchBodies()[0].text)
  assert.equal(a.$('publish-exec-btn').disabled, false)
})

test('an in-flight older save is followed by one latest save before preview', async () => {
  const publishGate = deferred(), saveGate = deferred()
  let saves = 0
  const a = await start({ operationReply: async body => { await publishGate.promise; return applied(body) },
    reply: async ({ route, body }) => { if (route !== '/workbench/draft') return; const rev = ++saves + 1; if (saves === 1) await saveGate.promise; return { ok: true, revision: rev, draft: { text: body.text, hash: 'saved' }, settings: body.settings } },
    previewReply: body => preview(body, change) })
  a.$('publish-exec-btn').click(); await tick()
  edit(a, 'p/second')
  const saving = a.save(); await tick()
  edit(a, 'p/third')
  publishGate.resolve(); await tick()
  assert.equal(calls(a, '/workbench/preview').length, 1)
  saveGate.resolve(); await saving; await tick()
  assert.equal(JSON.parse(calls(a, '/workbench/preview').at(-1).body).revision, 3)
  assert.match(a.patchBodies().at(-1).text, /p\/third/)
})

for (const failure of ['save', 'conflict', 'field']) test(`${failure} blocks refresh without hiding successful publication or clearing drafts`, async () => {
  const gate = deferred()
  const a = await start({ operationReply: async body => { await gate.promise; return applied(body) }, reply: ({ route }) => route === '/workbench/draft' ? { ok: false, error: { code: failure === 'conflict' ? 'STALE_REVISION' : 'SAVE_FAILED', reason: 'save failed' } } : null })
  a.$('publish-exec-btn').click(); await tick()
  if (failure === 'field') { a.$('tab-roles').click(); setValue(a.$('field-agents-designer-temperature'), '1e', { change: true }); a.$('tab-settings').click() }
  else edit(a, 'p/later')
  gate.resolve(); await tick()
  assert.equal(a.$('publish-receipt').hidden, false)
  assert.match(a.$('publication-refresh-text').textContent, /尚未完成保存|未完成输入/)
  assert.equal(calls(a, '/workbench/preview').length, 1)
  assert.equal(a.$('publish-exec-btn').disabled, true)
  assert.equal(calls(a, '/workbench/operations').length, 1)
})

test('recovered applied query refreshes with its own operation id; no POST replay', async () => {
  const a = await start({ operationReply: body => ({ ok: true, operation: { operationId: body.operationId, state: 'unknown' } }), queryReply: id => applied({ operationId: id, revision: 1 }) })
  a.$('publish-exec-btn').click(); await tick()
  assert.equal(calls(a, '/workbench/preview').length, 1)
  const op = JSON.parse(calls(a, '/workbench/operations')[0].body)
  button(a.$('global-toast-actions'), '查询状态').click(); await tick()
  assert.equal(calls(a, `/workbench/operations/${op.operationId}`, 'GET').length, 1)
  assert.equal(calls(a, '/workbench/operations').length, 1)
  assert.equal(calls(a, '/workbench/preview').length, 2)
  assert.ok(a.$('publish-receipt-text').textContent.includes(op.operationId))
})

for (const state of ['unknown', 'conflict', 'partial']) test(`${state} does not refresh or replay publication`, async () => {
  const a = await start({ operationReply: body => ({ ok: true, operation: { operationId: body.operationId, state } }) })
  a.$('publish-exec-btn').click(); await tick()
  assert.equal(a.$('publish-receipt').hidden, true)
  assert.equal(calls(a, '/workbench/preview').length, 1)
  assert.equal(calls(a, '/workbench/operations').length, 1)
  assert.equal(a.hostStore.size, 1)
})

test('resource additions and behavior changes remain publishable even when role configuration has no differences', async () => {
  for (const extra of [{ assets: [{ path: 'new.md', hash: 'new', beforeHash: null }] }, { changes: [{ keys: ['behavior', 'vibeguardEnabled'], kind: 'modified', before: false, after: true }] }]) {
    let count = 0
    const a = await start({ previewReply: body => preview(body, ++count === 1 ? change : [], count === 1 ? {} : extra) })
    a.$('publish-exec-btn').click(); await tick()
    assert.equal(a.$('publish-exec-btn').disabled, false)
    assert.match(a.$('publication-refresh-text').textContent, /仍有待发布变更/)
  }
})

test('continued editing during both save rounds stops automatic refresh and retains newest private text', async () => {
  const gate = deferred(), saves = [deferred(), deferred()]
  let count = 0
  const a = await start({ operationReply: async body => { await gate.promise; return applied(body) },
    reply: async ({ route, body }) => {
      if (route !== '/workbench/draft') return
      const index = count++
      await saves[index].promise
      return { ok: true, revision: index + 2, draft: { text: body.text, hash: 'saved' }, settings: body.settings }
    } })
  a.$('publish-exec-btn').click(); await tick()
  edit(a, 'p/second'); gate.resolve(); await tick()
  edit(a, 'p/third'); saves[0].resolve(); await tick()
  edit(a, 'p/fourth'); saves[1].resolve(); await tick()
  assert.equal(a.patchBodies().length, 2, 'refresh waits at most two saves')
  assert.equal(calls(a, '/workbench/preview').length, 1)
  assert.match(a.$('publication-refresh-text').textContent, /尚未完成保存/)
  a.$('tab-roles').click()
  assert.equal(a.$('model-input-designer').value, 'p/fourth')
})

test('applied recovery during an older preview invalidates that response and then refreshes', async () => {
  const gate = deferred()
  let count = 0
  const a = await start({ operationReply: body => ({ ok: true, operation: { operationId: body.operationId, state: 'unknown' } }),
    previewReply: async body => { const n = ++count; if (n === 2) await gate.promise; return preview(body, n < 3 ? change : []) } })
  a.$('publish-exec-btn').click(); await tick()
  a.$('preview-generate-btn').click(); await tick()
  button(a.$('publication-warnings'), '查询状态').click(); await tick()
  assert.equal(a.$('publish-receipt').hidden, false)
  assert.equal(calls(a, '/workbench/preview').length, 2)
  gate.resolve(); await tick()
  assert.equal(calls(a, '/workbench/preview').length, 3)
  assert.match(a.$('publication-refresh-text').textContent, /没有待发布差异/)
  assert.equal(calls(a, '/workbench/operations').length, 1)
})

test('automatic refresh rejects a mismatched source hash while keeping its successful receipt', async () => {
  let count = 0
  const a = await start({ previewReply: body => preview(body, ++count === 1 ? change : [], count === 1 ? {} : { sourceHash: 'wrong' }) })
  a.$('publish-exec-btn').click(); await tick()
  assert.equal(a.$('publish-receipt').hidden, false)
  assert.equal(a.$('preview-state-badge').textContent, 'STALE_PREVIEW')
  assert.match(a.$('publication-refresh-text').textContent, /刷新失败/)
  assert.equal(a.$('publish-exec-btn').disabled, true)
})
