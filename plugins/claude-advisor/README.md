# Claude collaborator: ownership and dispatch guard

`claude-advisor` plugin ownership and Settings enablement (`claudeGuardEnabled` in
`.omo-coworkers/behavior.json`, loaded by `openchamber/plugin/index.mjs`) live in
`omo-coworkers`; OMO native configuration (`oh-my-opencode-slim.json(c)`) is also
managed by `omo-coworkers` rather than `dotfiles/opencode/`. The companion
[`dotfiles/opencode/claude-advisor.md`](../../../dotfiles/opencode/claude-advisor.md)
documents the strict source convention of setting `acpAgents.claude.permissionMode: "reject"`
with no fixed `cwd` (note that `omo-coworkers` built-in defaults ship with portable
`permissionMode: "ask"` unless edited in the workbench). OMO resolves the working
directory as `args.cwd ?? config.cwd ?? ctx.directory`. This guard accepts
`{agent, prompt, optional cwd}` for Claude `acp_run`. With no configured or explicit
cwd, each task inherits the session directory. Callers may supply one optional
`<claude_cwd>absolute target directory</claude_cwd>` block outside the unique
`<claude_task>...</claude_task>` block; the wrapper forwards that path only as cwd,
never as task text, and never infers cwd from evidence paths. Unicode and spaces
are allowed in native `acp_run.cwd` paths; the outer `<claude_cwd>` block must use
an ASCII path because delegation checks the complete prompt for ASCII. Empty,
relative and control-character paths are rejected.
The ACP adapter checks directory existence. Model, timeout and other extra keys
remain rejected. The root OMO template need not acquire an `acpAgents` block.

Claude may analyze, implement, debug and verify as the task requires. To conserve
usage, focus it on decisions, targeted investigation and critical changes; avoid
bulk mechanical edits, repetitive searches, large test runs and routine migrations.
Delegate bounded execution when suitable tools exist; otherwise leave bulk
execution to the caller. Small necessary reads, edits and focused checks
remain allowed. The task is unchanged ASCII English within 512 KiB; referenced
files may use any language. English-only outbound communication is a requirement
on the caller and wrapperModel, not on Claude. Neither prescribes Claude's response
language, format, length or content. The wrapper returns Claude's response unchanged,
without translation, summarization, reformatting or additions.
The caller must include these execution preferences inside every `<claude_task>` payload so external Claude receives them; the wrapper must not append to or rewrite the task.

Claude can normally read files within that project, including hidden `.opencode`
evidence such as `.opencode/bcp/exports/`. This relies on existing Claude access,
not a new blanket read grant. Explicit deny rules, sensitive-file protections,
and symlinks pointing outside the project can still prevent access.

`reject` rejects additional ACP permission requests; it is not the transport
wrapper's OpenCode permission policy and does not revoke operations Claude
already allows. In particular, a read-only consultation request is **not a
read-only sandbox**: existing shell or editing permissions remain effective.
An explicit cwd is working-directory metadata, not authorization or a sandbox.
The portable default remains `permissionMode: "ask"`; this guard neither changes
permissions nor writes Claude settings or directory allowlists. External commits
or publishing require explicit authorization.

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
