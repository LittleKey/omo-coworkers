// Durable recovery handles for publication.
//
// The panel can run in a sandboxed iframe where window.localStorage is blocked on every access, so a
// handle lives in the host storage bridge (vendor/host.js `host.storage`). Each
// operation owns ONE key; the value carries only the operation id and the revision
// it was published from — never the request body, the native text or anything secret.
// A publish starts only after its handle is stored; a restored handle is queried by
// its own id and is never re-sent.

import { browserId } from './id.js'
export const PREFIX = 'omo-workbench-pending-operation-v5:'
export const LEGACY_KEY = 'omo-workbench-pending-operation-v5'
// The service only knows these ids (native-workbench.mjs; GET route in service/main.mjs).
export const OPERATION_ID = /^[A-Za-z0-9_-]{8,128}$/
const FORMAT = 1

// Only a plain object whose operation id is a real string counts (the service rejects anything
// else): a number or an array must not be coerced into a handle.
const record = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && value.format === FORMAT &&
  typeof value.operationId === 'string' && OPERATION_ID.test(value.operationId) && Number.isSafeInteger(value.revision) && value.revision >= 0 ? value : null

// Older panel versions kept one shared localStorage record: a bare id, or JSON.stringify({ operationId }).
export function parseLegacyOperation(text) {
  if (typeof text !== 'string') return null
  const trimmed = text.trim()
  if (OPERATION_ID.test(trimmed)) return trimmed
  try {
    const value = JSON.parse(trimmed)
    const id = value && typeof value === 'object' && !Array.isArray(value) ? value.operationId : null
    return typeof id === 'string' && OPERATION_ID.test(id) ? id : null
  } catch { return null }
}

// window.localStorage may throw on every access (sandboxed iframe): reading the legacy
// record is best-effort and never blocks the newer host storage.
export function createLegacy(store) {
  const raw = () => { try { const value = store?.getItem(LEGACY_KEY); return typeof value === 'string' ? value : null } catch { return null } }
  const read = () => { try { return parseLegacyOperation(store?.getItem(LEGACY_KEY)) } catch { return null } }
  // The shared record is removed only while it still names this operation: a late result for an
  // older operation must never delete a newer id another page stored meanwhile.
  const remove = operationId => {
    try { if (parseLegacyOperation(store?.getItem(LEGACY_KEY)) === operationId) store.removeItem(LEGACY_KEY); return true } catch { return false }
  }
  return { read, raw, remove }
}

const bridge = storage => Boolean(storage) && ['get', 'set', 'delete', 'keys'].every(name => typeof storage[name] === 'function')

export function createRecovery({ storage, legacy } = {}) {
  const available = () => bridge(storage)
  async function save(operationId, revision) {
    // Same rule as the service: the id must be a real string, nothing is coerced.
    if (typeof operationId !== 'string' || !OPERATION_ID.test(operationId)) throw new Error('INVALID_OPERATION_ID')
    if (!available()) throw new Error('STORAGE_UNAVAILABLE')
    const key = PREFIX + browserId()
    try { await storage.set(key, { format: FORMAT, operationId, revision }) } catch (error) {
      // The write may or may not have landed. Drop the key if it did, so no handle outlives a
      // request that was never sent; the caller still sees the failure and sends nothing.
      try { await storage.delete(key) } catch {}
      throw error
    }
    return { key, operationId }
  }
  async function list() {
    if (!available()) throw new Error('STORAGE_UNAVAILABLE')
    // The bridge answers with an array of strings (vendor/host.js). Anything else is a failed
    // read, not an empty list: pretending nothing is pending would reopen publishing while an
    // untracked operation may exist.
    const keys = await storage.keys()
    if (!Array.isArray(keys) || keys.some(key => typeof key !== 'string')) throw new Error('INVALID_STORAGE_REPLY')
    const handles = [], invalid = []
    // A value that is not a valid record is reported, never queried and never deleted.
    for (const key of keys.filter(key => key.startsWith(PREFIX))) {
      const value = record(await storage.get(key))
      if (value) handles.push({ key, operationId: value.operationId, revision: value.revision })
      else invalid.push(key)
    }
    handles.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    return { handles, invalid }
  }
  // Deletes exactly this handle's own record, and only while it still names the same operation.
  async function remove(handle) {
    if (!available()) throw new Error('STORAGE_UNAVAILABLE')
    const value = await storage.get(handle.key)
    if (value === undefined || value === null) return 'absent'
    if (record(value)?.operationId !== handle.operationId) return 'replaced'
    await storage.delete(handle.key)
    return 'removed'
  }
  return { available, save, list, remove, legacy }
}
