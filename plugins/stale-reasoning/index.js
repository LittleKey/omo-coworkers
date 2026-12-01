// Adapted from the OpenCode v2.1.2 fork of Raindrops-dev/opencode-stale-reasoning.
// See LICENSE and FORK.md. State belongs to one setup lifetime.
const CODES = new Set(["invalid_encrypted_content", "thinking_signature_invalid"])
const VERIFY = /The encrypted content for item (\S+) could not be verified/

export default {
  id: "stale-reasoning",
  async setup(ctx) {
    const foreign = new Set(), poisoned = new Set(), retried = new Map()
    const registrations = []
    let active = true, wrapped, original
    const cleanup = async () => {
      if (!active) return
      active = false
      if (wrapped && globalThis.fetch === wrapped) globalThis.fetch = original
      const errors = []
      for (const reg of registrations.reverse()) {
        try { if (typeof reg === "function") await reg(); else await reg?.dispose?.() }
        catch (error) { errors.push(error) }
      }
      foreign.clear(); poisoned.clear(); retried.clear()
      if (errors.length) throw new AggregateError(errors, "stale-reasoning cleanup failed")
    }
    const register = async (kind, handler) => {
      const reg = await ctx.session.hook(kind, event => { if (active) return handler(event) })
      if (reg) registrations.push(reg)
    }
    const handle = async request => {
      if (!active || request.method !== "POST" || !/\/(responses|chat\/completions|completions)(\?|$)/.test(request.url)) return original(request)
      let body
      try { body = JSON.parse(await request.clone().text()) } catch { return original(request) }
      if (!body || !Array.isArray(body.input)) return original(request)
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!active) return original(request)
        const ids = body.input.filter(i => i?.type === "reasoning" && i.encrypted_content && i.id).map(i => i.id)
        let dropped = 0
        const out = body.input.flatMap(item => {
          if (item?.type !== "reasoning" || !item.encrypted_content || !foreign.has(item.id)) return [item]
          dropped++
          const summary = Array.isArray(item.summary) ? item.summary.filter(s => s?.text) : []
          return summary.length ? [{ type: "reasoning", summary }] : []
        })
        const headers = new Headers(request.headers)
        headers.delete("content-length")
        const response = await original(dropped ? new Request(request, { headers, body: JSON.stringify({ ...body, input: out }) }) : request)
        if (response.status !== 400 || !active) return response
        let error
        try { error = JSON.parse(await response.clone().text())?.error } catch { return response }
        const named = VERIFY.exec(error?.message ?? "")?.[1]?.replace(/[.,;:]+$/, "")
        if (!CODES.has(error?.code) && !named) return response
        const marked = named && ids.includes(named) ? ids : named ? [] : ids
        if (!marked.length) return response
        for (const id of marked) foreign.add(id)
      }
      return original(request)
    }
    try {
      await register("retry", event => {
        const msg = event.error?.message ?? ""
        const named = VERIFY.exec(msg)?.[1]?.replace(/[.,;:]+$/, "")
        if (!named && !CODES.has(event.error?.code)) return
        if (event.error?.status !== undefined && event.error.status !== 400) return
        if (named) foreign.add(named)
        poisoned.add(event.sessionID)
        const key = named ?? msg.slice(0, 64)
        let seen = retried.get(event.sessionID)
        if (!seen) retried.set(event.sessionID, seen = new Set())
        if (event.attempt <= 2 && !seen.has(key)) {
          seen.add(key)
          event.decision = { retry: true, delay: 0 }
        }
      })
      for (const kind of ["context", "generate", "title", "compaction"]) {
        await register(kind, event => {
          for (const msg of event.messages ?? []) {
            const parts = msg?.parts ?? msg?.content
            if (!Array.isArray(parts)) continue
            for (const part of parts) {
              if (!part || typeof part !== "object") continue
              const holders = []
              const pm = part.providerMetadata
              if (pm && typeof pm === "object") holders.push(...Object.values(pm))
              holders.push(part.native ?? part.metadata?.native)
              for (const holder of holders) {
                if (holder && typeof holder === "object" && typeof holder.reasoningEncryptedContent === "string" && holder.reasoningEncryptedContent && (poisoned.has(event.sessionID) || (holder.itemId && foreign.has(holder.itemId)))) {
                  for (const key of Object.keys(holder)) delete holder[key]
                }
              }
            }
          }
        })
      }
      original = globalThis.fetch
      if (original) {
        wrapped = (input, init) => {
          if (!active) return original(input, init)
          try { return handle(input instanceof Request ? input : new Request(input, init)) }
          catch { return original(input, init) }
        }
        globalThis.fetch = wrapped
      }
      return cleanup
    } catch (error) {
      try { await cleanup() } catch (cleanupError) { throw new AggregateError([error, cleanupError], "stale-reasoning setup and cleanup failed") }
      throw error
    }
  },
}
