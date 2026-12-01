# Vendored privacy implementation

Local F1 stream patch: upstream stream-restore.mjs SHA256
`bb130e9ce0e0c51f0af292f84968f593330851df7cbb4b0eeb443f6ad88d1d4c`;
local patched SHA256
`e5e84dd051c54f2a7563ace0f5f8a41fdc6de37637ce4fb4d7fb2eb02d4479a5`.
Oversized SSE events now pass through all subsequent chunks and their exact
terminating blank line. Constant line-content/CRLF state replaces discarded
remainders; no oversized body is retained. Later ordinary events resume
restoration. Regression tests exercise the default 1 MiB limit, consecutive
oversized events, split LF/CRLF boundaries and a restored event before [DONE].

The seven files in `vibeguard/` are opencode-vibeguard@0.1.0 from
https://registry.npmjs.org/opencode-vibeguard/-/opencode-vibeguard-0.1.0.tgz.
Archive SHA512 (base64):
`qAyTC4ob0aoCAxiqq9Jw2CM9CYGBVg1VBl9MS7HWOuYIoZWl13Ukv8CeD1Ieg2BYp0jj6zAxzSK8GKClBxaJcg==`.
The exact archive MIT notice, Copyright (c) 2026 inkdust2021, is in LICENSE.
Only session.js changes: adjacent-placeholder non-greedy repair; stock SHA256
`9175bd052cc47ac4e155c568fac6b3902dd2b1c59bfa9c49323b95945065b45d`, patched
`5a4d3f18aeb24c45a2aefbdbcfd362cd443dd6a5446de67da073ba51e2be35af`.
The stock engine index and config remain vendored for provenance; the extension
does not load their standalone plugin/config loader.

v2-plugin.mjs and stream-restore.mjs originate from
ssh://github.com/littlekey/opencode-bcp.git, commit
29e4a711408ab8060e00106ff02f1ab20ed21e4a, under
integrations/community/src/privacy/. That package declares `"license": "MIT"`
in integrations/community/package.json; upstream has no standalone LICENSE
or named copyright holder for these adapter files. Original source notices
remain. The standard MIT permission text is reproduced in ADAPTER-LICENSE;
no original copyright holder is inferred.

Local adapter changes: explicit configuration, setup-scoped deactivation,
reverse cleanup and aggregation of cleanup failures. The default extension
entry (`plugins/vibeguard/index.mjs`, loaded by `openchamber/plugin/index.mjs`)
supplies the exact migrated `plugins/vibeguard/rules.json` (transferred from the
retired `dotfiles/opencode/vibeguard.config.json` after copy verification) and
normalized upstream defaults (prefix `__VG_`, TTL one hour, 100000 mappings).
The Settings startup flag (`vibeguardEnabled` in `.omo-coworkers/behavior.json`)
alone authorizes setup. No environment, global or project config lookup occurs.
The legacy rules `enabled`/`debug`/`allowedDomains` fields are retained as source
evidence; upstream normalization ignores `allowedDomains`, and startup setup
does not consult `enabled`. No patterns have been added. Any pre-existing
deployed copy under `~/.config/opencode/` (`vibeguard.config.json` or standalone
`vibeguard` discovery directories) is not removed automatically and requires a
separate backed-up cutover.

Stream bounds and WS limitations remain those documented in the adapter and
stream source: 4096 delta streams, 1 MiB event bound; no WS connection ID;
unannotated concurrent same-kind completions can interleave, handshake drops
pending inert fragments, and hosts lacking experimental WS hooks cannot
restore WS output. Serialized tool JSON waits for parsed execute.before.
This migration does not establish production host coverage or hot toggling.
