import { readFileSync } from "node:fs"
import { createVibeGuardV2Plugin } from "./v2-plugin.mjs"

// No global/project lookup; enabled in the copied rules is not runtime authority.
export default {
  id: "vibeguard",
  async setup(ctx) {
    const rules = JSON.parse(readFileSync(new URL("./rules.json", import.meta.url), "utf8"))
    return createVibeGuardV2Plugin({ config: {
      patterns: rules.patterns,
      prefix: "__VG_",
      ttlMs: 60 * 60 * 1000,
      maxMappings: 100000,
    } }).setup(ctx)
  },
}
