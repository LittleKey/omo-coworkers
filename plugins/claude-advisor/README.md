# Claude advisor: ownership and current-project guard

`claude-advisor` plugin ownership and Settings enablement (`claudeGuardEnabled` in
`.omo-coworkers/behavior.json`, loaded by `openchamber/plugin/index.mjs`) live in
`omo-coworkers`; OMO native configuration (`oh-my-opencode-slim.json(c)`) is also
managed by `omo-coworkers` rather than `dotfiles/opencode/`. The companion
[`dotfiles/opencode/claude-advisor.md`](../../../dotfiles/opencode/claude-advisor.md)
documents the strict source convention of setting `acpAgents.claude.permissionMode: "reject"`
with no fixed `cwd` (note that `omo-coworkers` built-in defaults ship with portable
`permissionMode: "ask"` unless edited in the workbench). OMO resolves the working
directory as `args.cwd ?? config.cwd ?? ctx.directory`. This guard accepts only
`{agent, prompt}` for Claude `acp_run`, so callers cannot override the directory:
each consultation inherits the current session's project, including when switching
projects. The root OMO template need not acquire an `acpAgents` block.

Claude can normally read files within that project, including hidden `.opencode`
evidence such as `.opencode/bcp/exports/`. This relies on existing Claude access,
not a new blanket read grant. Explicit deny rules, sensitive-file protections,
and symlinks pointing outside the project can still prevent access. Missing
evidence must be reported rather than bypassed.

`reject` rejects additional ACP permission requests; it is not the transport
wrapper's OpenCode permission policy and does not revoke operations Claude
already allows. In particular, a read-only consultation request is **not a
read-only sandbox**: existing shell or editing permissions remain effective.
Access outside the project requires separate authorization; none is configured
here.

Keep the configuration free of a fixed `cwd`, auto-approval, external-cache
directory allowlists, and invented `allowedTools`/`add-dir` arguments. The ACP
adapter does not honor ordinary Claude CLI extra arguments as an authorization
mechanism. Do not change actual Claude settings to make this source policy work.

## Focused source regression

All Node test execution on this host must use the existing bounded wrapper
`.opencode/work/memory-incident/bounded-node.py` (384 MiB cgroup, 128 MiB Node heap,
30 s limit, no swap), not unbounded `node` commands. From the `omo-coworkers`
repository root:

```sh
python3 .opencode/work/memory-incident/bounded-node.py --label claude-advisor-guard -- --test plugins/claude-advisor/guard.test.mjs
```

These tests check the v1/v2 dispatch guard entries and the shared `guard.mjs`
predicate directly (with extension loader lifecycle and Settings wiring tested
separately); they neither launch Claude nor verify live Claude permissions. Do
not enable the extension guard alongside an older deployed standalone
`claude-advisor` copy under `~/.config/opencode/` — remove legacy deployed
discovery copies in a separate backed-up cutover first.
