import test from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { browserId } from '../openchamber/panel/id.js'
import { harness, button, setValue } from './panel-harness.mjs'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const fallback = Object.freeze({ getRandomValues: bytes => webcrypto.getRandomValues(bytes) })
const tick = async () => { for (let n = 0; n < 8; n++) await new Promise(resolve => setImmediate(resolve)) }
const posts = (a, route) => a.calls.filter(c => c.method === 'POST' && c.path === route).map(c => JSON.parse(c.body))

test('browser IDs prefer native crypto, set RFC4122 bits, and reject missing secure randomness', () => {
  const native = { randomUUID() { assert.equal(this, native); return 'native-id' }, getRandomValues() { assert.fail('native must be preferred') } }
  assert.equal(browserId(native), 'native-id')
  for (const value of [0, 255]) {
    const source = { getRandomValues(bytes) { assert.equal(this, source); assert.equal(bytes.length, 16); return bytes.fill(value) } }
    assert.equal(browserId(source), value === 0 ? '00000000-0000-4000-8000-000000000000' : 'ffffffff-ffff-4fff-bfff-ffffffffffff')
  }
  for (const source of [null, {}, { randomUUID: false }]) assert.throws(() => browserId(source), /Secure browser randomness is unavailable/)
  assert.equal(new Set(Array.from({ length: 100 }, () => browserId(fallback))).size, 100)
})

test('real panel handlers import, reset, autosave/retry and publish without randomUUID', async () => {
  let failSave = true, failImport = true
  const a = await harness({ crypto: fallback, reply: ({ method, route }) => {
    if (method === 'PATCH' && failSave) { failSave = false; throw new Error('lost save') }
    if (route === '/workbench/import-native' && failImport) { failImport = false; throw new Error('lost import') }
  } })
  a.$('open-raw-btn').click()
  setValue(a.$('raw-jsonc-textarea'), '{"edited":true}')
  a.$('raw-apply-btn').click()
  await a.save()
  button(a.$('stale-actions'), '保留当前修改重试').click()
  await tick()
  assert.equal(a.patchBodies().length, 2)
  assert.deepEqual(a.patchBodies()[0], a.patchBodies()[1])
  assert.match(a.patchBodies()[0].mutationId, uuid)
  a.$('import-native-btn').click()
  a.$('import-from-target-btn').click()
  a.$('data-confirm').click()
  await tick()
  button(a.$('stale-actions'), '保留当前修改重试').click()
  await tick()
  const imported = posts(a, '/workbench/import-native')
  assert.equal(imported.length, 2)
  assert.deepEqual(imported[0], imported[1])
  assert.match(imported[0].mutationId, uuid)
  a.$('reset-defaults-btn').click()
  a.$('data-confirm').click()
  await tick()
  assert.match(posts(a, '/workbench/reset-defaults')[0].mutationId, uuid)
  a.$('tab-settings').click()
  a.$('preview-generate-btn').click()
  await tick()
  a.$('publish-exec-btn').click()
  await tick()
  const operations = posts(a, '/workbench/operations')
  assert.equal(operations.length, 1)
  assert.match(operations[0].operationId, uuid)
  const stored = [...a.hostStore.entries()]
  assert.equal(stored.length, 1)
  assert.match(stored[0][0].slice('omo-workbench-pending-operation-v5:'.length), uuid)
  assert.equal(stored[0][1].operationId, operations[0].operationId)
  assert.notEqual(stored[0][0].split(':').at(-1), operations[0].operationId)
  button(a.$('global-toast-actions'), '查询状态').click()
  await tick()
  assert.equal(posts(a, '/workbench/operations').length, 1)
  assert.equal(a.hostStore.size, 0)
})
