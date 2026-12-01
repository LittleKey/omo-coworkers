import test from "node:test"
import assert from "node:assert/strict"
import vibeguard from "../plugins/vibeguard/index.mjs"
import { createVibeGuardV2Plugin } from "../plugins/vibeguard/v2-plugin.mjs"
import { PlaceholderSession } from "../plugins/vibeguard/vibeguard/session.js"
import { buildPatternSet } from "../plugins/vibeguard/vibeguard/patterns.js"
import { redactText } from "../plugins/vibeguard/vibeguard/engine.js"
import { restoreText } from "../plugins/vibeguard/vibeguard/restore.js"
import { OutputStreamRestorer, createSseRestoreTransform } from "../plugins/vibeguard/stream-restore.mjs"

test("SSE overflow preserves every chunk and delimiter before restoring later events", async () => {
  for (const ending of ["\n\n", "\r\n\r\n"]) {
    const session = new PlaceholderSession({ prefix: "__VG_", ttlMs: 3600000, maxMappings: 100 })
    const patterns = buildPatternSet({ keywords: [{ value: "fixture-secret", category: "test" }] })
    const placeholder = redactText("fixture-secret", patterns, session).text
    const large = 'data: {"text":"' + "A".repeat(1048577)
    const tail = 'BCD"}'
    const normal = `data: ${JSON.stringify({ text: placeholder })}\n\n`
    const done = "data: [DONE]\n\n"
    // Oversized body crosses several chunks; every delimiter character is
    // split, including CR/LF pairs. Repeat with whole-event delivery as oracle.
    for (const delivery of [[large, "more", tail, ...ending], [large + "more" + tail + ending]]) {
      const chunks = [...delivery, ...delivery, normal, done]
      const source = new ReadableStream({ start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
        controller.close()
      } })
      const output = await new Response(source.pipeThrough(createSseRestoreTransform(new OutputStreamRestorer(session)))).text()
      const expected = (large + "more" + tail + ending).repeat(2) + 'data: {"text":"fixture-secret"}\n\n' + done
      assert.equal(output === expected, true, `complete byte-preserving overflow with ${JSON.stringify(ending)}, ${chunks.length} chunks`)
    }
  }
})

test("real engine restores adjacent placeholders", () => {
  const s = new PlaceholderSession({ prefix: "__VG_", ttlMs: 3600000, maxMappings: 100 })
  const patterns = buildPatternSet({ keywords: [{ value: "alpha", category: "one" }, { value: "beta", category: "two" }] })
  const a = redactText("alpha", patterns, s).text, b = redactText("beta", patterns, s).text
  assert.equal(restoreText(a + b, s), "alphabeta")
})
test("actual adapter callbacks redact and restore JSON, parsed tool values and SSE", async () => {
  const hooks = new Map(), removed = []
  const domain = { hook: async (name, fn) => { hooks.set(name, fn); return { dispose() { removed.push(name) } } } }
  const cleanup = await vibeguard.setup({ session: domain, tool: domain })
  try {
    const secret = "ghp_" + "A".repeat(36)
    const request = { sessionID: "s", messages: [{ content: [{ type: "text", text: secret }] }] }
    hooks.get("context")(request)
    const placeholder = request.messages[0].content[0].text
    assert.equal(placeholder.includes(secret), false)
    const tool = { sessionID: "s", input: Object.freeze({ token: placeholder }) }
    hooks.get("execute.before")(tool); assert.equal(tool.input.token, secret)
    const response = { sessionID: "s", response: Response.json({ text: placeholder }) }
    await hooks.get("http.response")(response); assert.deepEqual(await response.response.json(), { text: secret })
    const cut = Math.floor(placeholder.length / 2)
    const frames = [placeholder.slice(0, cut), placeholder.slice(cut)].map(content => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`).join("") + "data: [DONE]\n\n"
    const stream = { sessionID: "s", response: new Response(frames, { headers: { "content-type": "text/event-stream" } }) }
    await hooks.get("http.response")(stream)
    const text = await stream.response.text()
    const output = text.split("\n").filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)).choices?.[0]?.delta?.content ?? "").join("")
    assert.equal(output, secret)
    assert.equal(hooks.has("prompt"), false)
  } finally { await cleanup() }
  assert.equal(removed.length, 8)
})
test("adapter partial setup cleans every core registration", async () => {
  const removed = []
  const domain = { async hook(name) { if (name === "http.response") throw new Error("registration"); return { dispose() { removed.push(name); throw new Error(name) } } } }
  await assert.rejects(createVibeGuardV2Plugin({ config: { patterns: {} } }).setup({ session: domain }), e => e instanceof AggregateError && e.errors[1].errors.length === 4)
  assert.deepEqual(removed, ["title", "generate", "compaction", "context"])
})
