import claudeAdvisor from "../../plugins/claude-advisor/index.js"
import staleReasoning from "../../plugins/stale-reasoning/index.js"
import vibeguard from "../../plugins/vibeguard/index.mjs"
import { readBehaviorSettings } from "./behavior-settings.mjs"

// Settings are operator authority, never session/plugin options.
export function createOptionalPluginLoader(readSettings = readBehaviorSettings, children = { claudeAdvisor, staleReasoning, vibeguard }) {
return {
  id: "omo-coworkers",
  async setup(ctx) {
    const settings = readSettings()
    const cleanups = []
    let disposed = false
    const cleanup = async () => {
      if (disposed) return
      disposed = true
      const errors = []
      for (const child of cleanups.reverse()) {
        try { if (typeof child === "function") await child(); else await child?.dispose?.() }
        catch (error) { errors.push(error) }
      }
      if (errors.length) throw new AggregateError(errors, "Optional plugin cleanup failed")
    }
    try {
      for (const [flag, child] of [["claudeGuardEnabled", children.claudeAdvisor], ["staleReasoningEnabled", children.staleReasoning], ["vibeguardEnabled", children.vibeguard]]) {
        if (settings[flag] === true) cleanups.push(await child.setup(ctx))
      }
      return cleanup
    } catch (error) {
      try { await cleanup() }
      catch (cleanupError) { throw new AggregateError([error, cleanupError], "Optional plugin setup and cleanup failed") }
      throw error
    }
  },
}
}

export default createOptionalPluginLoader()
