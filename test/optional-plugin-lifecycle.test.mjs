import test from "node:test"
import assert from "node:assert/strict"
import { createOptionalPluginLoader } from "../openchamber/plugin/index.mjs"
import stale from "../plugins/stale-reasoning/index.js"
import guard from "../plugins/claude-advisor/index.js"

function host(failAt, failDispose = false) {
  const callbacks = new Map(), removed = []
  const domain = { async hook(name, fn) {
    if (name === failAt) throw new Error(`setup ${name}`)
    callbacks.set(name, fn)
    return { dispose() { removed.push(name); if (failDispose) throw new Error(`dispose ${name}`) } }
  } }
  return { session: domain, tool: domain, callbacks, removed }
}
test("disabled startup has zero hooks and fetch effects", async () => {
  const ctx = host(), original = globalThis.fetch
  const cleanup = await createOptionalPluginLoader(() => ({})).setup(ctx)
  assert.equal(ctx.callbacks.size, 0)
  assert.equal(globalThis.fetch === original, true)
  await cleanup()
})
test("loader reverses cleanup and retains every partial failure", async () => {
  const order = []
  const child = name => ({ async setup() { return () => { order.push(name); throw new Error(name) } } })
  const loader = createOptionalPluginLoader(() => ({ claudeGuardEnabled: true, staleReasoningEnabled: true, vibeguardEnabled: true }), {
    claudeAdvisor: child("guard"), staleReasoning: child("stale"), vibeguard: { setup() { throw new Error("setup") } },
  })
  await assert.rejects(loader.setup({}), e => e instanceof AggregateError && e.errors[1].errors.length === 2)
  assert.deepEqual(order, ["stale", "guard"])
})
test("guard returns registration cleanup", async () => {
  const ctx = host(); await (await guard.setup(ctx))()
  assert.deepEqual(ctx.removed, ["execute.before"])
})
test("each startup switch enables only its child", async () => {
  for (const [flag, key] of [["claudeGuardEnabled", "claudeAdvisor"], ["staleReasoningEnabled", "staleReasoning"], ["vibeguardEnabled", "vibeguard"]]) {
    const started = [], stopped = []
    const children = Object.fromEntries(["claudeAdvisor", "staleReasoning", "vibeguard"].map(name => [name, { setup() { started.push(name); return () => stopped.push(name) } }]))
    const cleanup = await createOptionalPluginLoader(() => ({ [flag]: true }), children).setup({})
    assert.deepEqual(started, [key]); await cleanup(); assert.deepEqual(stopped, [key])
  }
})
test("stale retry filtering, state isolation and foreign wrapper teardown", async () => {
  const ctx = host(), original = globalThis.fetch
  const cleanup = await stale.setup(ctx), wrapped = globalThis.fetch
  const retry = { sessionID: "s", attempt: 1, error: { code: "invalid_encrypted_content" } }
  ctx.callbacks.get("retry")(retry)
  assert.deepEqual(retry.decision, { retry: true, delay: 0 })
  const again = { ...retry, decision: undefined }; ctx.callbacks.get("retry")(again)
  assert.equal(again.decision, undefined)
  const holder = { itemId: "rs_1", reasoningEncryptedContent: "cipher" }
  ctx.callbacks.get("context")({ sessionID: "s", messages: [{ parts: [{ providerMetadata: { openai: holder } }] }] })
  assert.deepEqual(holder, {})
  const foreign = (...args) => wrapped(...args)
  globalThis.fetch = foreign
  try {
    await cleanup(); assert.equal(globalThis.fetch === foreign, true)
    const inert = { ...retry, decision: undefined }; ctx.callbacks.get("retry")(inert)
    assert.equal(inert.decision, undefined)
    assert.deepEqual(ctx.removed, ["compaction", "title", "generate", "context", "retry"])
  } finally { globalThis.fetch = original }
  const fresh = host(), done = await stale.setup(fresh)
  try {
    const newHolder = { itemId: "rs_1", reasoningEncryptedContent: "cipher" }
    fresh.callbacks.get("context")({ sessionID: "s", messages: [{ content: [{ native: newHolder }] }] })
    assert.equal(newHolder.reasoningEncryptedContent, "cipher")
  } finally { await done() }
})
test("stale partial setup reverses and reports cleanup failures", async () => {
  const ctx = host("generate", true), original = globalThis.fetch
  await assert.rejects(stale.setup(ctx), e => e instanceof AggregateError && e.errors[1].errors.length === 2)
  assert.deepEqual(ctx.removed, ["context", "retry"])
  assert.equal(globalThis.fetch === original, true)
})
test("stale fetch retries actual request and retained wrapper becomes pass-through", async () => {
  const original = globalThis.fetch, bodies = []
  const fake = async request => {
    bodies.push(await request.clone().json())
    return bodies.length === 1 ? Response.json({ error: { code: "invalid_encrypted_content" } }, { status: 400 }) : Response.json({ ok: true })
  }
  globalThis.fetch = fake
  let cleanup
  try {
    cleanup = await stale.setup(host())
    const wrapped = globalThis.fetch
    const request = () => new Request("https://fixture.invalid/responses", { method: "POST", body: JSON.stringify({ input: [{ type: "reasoning", id: "rs_1", encrypted_content: "cipher", summary: [{ text: "summary" }] }] }) })
    assert.equal((await wrapped(request())).status, 200)
    assert.deepEqual(bodies[1].input, [{ type: "reasoning", summary: [{ text: "summary" }] }])
    const later = (...args) => wrapped(...args)
    globalThis.fetch = later
    await cleanup()
    assert.equal(globalThis.fetch === later, true)
    await later(request())
    assert.equal(bodies[2].input[0].encrypted_content, "cipher")
  } finally { if (cleanup) await cleanup(); globalThis.fetch = original }
})
