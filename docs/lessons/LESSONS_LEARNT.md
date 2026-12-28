# HermesNowRunning — Lessons Learnt

A Hermes Desktop status-bar plugin. Every reference below is relative to the repo root.
Entries marked **verified <date>** were confirmed against the running desktop app, its source
tree at `$HERMES_HOME/hermes-agent`, or the gateway logs on that date.

---

## 1. The desktop plugin root is app-level (verified 2026-12-26)

A standalone desktop plugin is loaded only from `<default hermes home>/desktop-plugins/<id>/plugin.js`
(`migrateProfileScopedDesktopPlugins` in `apps/desktop/electron/desktop-plugins-root.ts`).
A copy under `profiles/<name>/desktop-plugins/` is moved into the app root only at the next
app start — it is not scanned live. Write the plugin into the default home's
`desktop-plugins/`, whichever profile the focused chat belongs to.

## 2. The app does not put a plugin chip before its own readouts (verified 2026-12-26)

`portal-status-bar.tsx` builds the bar as `CHAT_STATUS_IDS` (workspace, cache hit rate,
timers, …), then contributed plugin chips, then the version pill. `statusBar.left` and
`statusBar.right` land in the same contributed list in this shell. "Start of the bar" for a
plugin means just before the version pill; the user drags the chip to reorder (persisted).

## 3. A chip that changes length moves its neighbours — fix the width (verified 2026-12-26)

A chip whose text updates every second (timer) or per call (command) shifts every status-bar
item beside it. Give the chip a fixed width, truncate the detail on the left, and keep the
timer in its own `shrink-0 tabular-nums` column on the right.

## 4. `tool.start` carries `context`, not `preview` (verified 2026-12-26)

`tui_gateway/tool_progress.py::_on_tool_start` sends `tool_id`, `name`, `context`
(`build_tool_preview(name, args, max_len=80)`), optional `labels`, `args`, and `args_text`
only in verbose mode. The `preview` field belongs to mirrored subagent rows. Read `context`
as the fallback, and build the label from `args` where the tool's arguments are known.

## 5. Tool arguments are the honest source for a label (verified 2026-12-26)

- `terminal` → `args.command`; `context` is a summarised shell line ("sleep 22 + 1 command").
- `patch` / `read_file` / `write_file` → `args.path`; show the file name only.
- `execute_code` → `args.code`; name the Hermes call it makes (`terminal(command=…)`), else
  the first line that is not an import, comment or block header.
- `tool_call` → `args.calls` is a Python-repr string; unwrap the inner tool, its `action` and
  one key argument.
- `skill_manage` → `args.operations`; show `<action> <skill>`.

## 6. A turn-scoped filter needs the event's session id (verified 2026-12-26)

Gateway events carry `session_id`; match it against `host.state.focusedSessionId`, which is
the same runtime id. Do not fall back to "any running tool while busy" — that shows another
chat's work on a different tab.

## 7. `busyBySession` cleans up tool calls that never complete (verified 2026-12-26)

A tool call rejected before it reaches the executor (for example a bad `program` argument to
`computer_use`) emits `tool.start` and no `tool.complete`. The chip stayed on that call at
0 s after the turn. Drop entries whose session is not busy in the interval tick, and return
nothing when `busyBySession[focused]` is false.

## 8. The "taking longer than usual" row is not the tool (verified 2026-12-26)

`LONG_WAIT_S = 45` in `components/assistant-ui/thread/turn-activity.ts` switches the label to
`waitingSlowModel`, and the timer counts from turn start. A turn of tool work reads
15:00 while each model call took 3–16 s. The chip answers the "which tool" question the wait
row leaves open.

## 9. Shrink shell noise before shrinking the font (verified 2026-12-26)

Real commands from a day of logs (813 tool calls, 245 `terminal`) were dominated by path
prefixes and `unset`/`export`/`echo ---` plumbing. Cut tokens that contain `/` or `\` to the
file name, drop `unset`/`export`/`echo` segments, keep the original `;` vs `&&` separators,
and keep URLs whole. `--flag=path` becomes `--flag=name`. A `cd <dir>` that only sets the
working directory for the next command is not the action: drop it when another segment remains
(keep it when it is the whole command), so the chip shows the operation actually being executed
(`python.exe -m esphome compile LabPanel.yaml`, not `cd LabPanel && …`).

## 10. Keep the timer accurate without re-rendering constantly (verified 2026-12-26)

Store `startedAt` per tool, tick a plugin-local `$now` atom with `ctx.setInterval(…, 1000)`
only while something runs, and let the chip read both with `useValue`. `ctx.setInterval` is
disposed with the plugin, so a hot reload cannot leak timers.

## 11. Privacy gate: no personal home path in tracked files (verified 2026-12-26)

The software-factory privacy stage rejects a tracked file that contains a real user name
after `/Users/` or `/home/`. Use `<hermes home>`, `~/.hermes` or `<user>` in README and
comments.

## 12. Tool arguments can carry credentials — redact before anything is stored (verified 2026-12-26)

The chip reads `args`, so a command like `curl -H "Authorization: Bearer …"`,
`export OPENROUTER_API_KEY=…`, `ssh user:pass@host`, `--password …`, `sshpass -p …` or a pasted
`ghp_…` token would print a secret. `redactSecrets()` runs on every candidate label and on the
tooltip's full command **before** clipping or storing. It masks Bearer/Basic values, common
token prefixes (`sk-`, `ghp_`, `github_pat_`, `xox?-`, `AKIA…`, `AIza…`, `nvapi-`, `hf_`,
`glpat-`, JWT), `key=value` / `key: value` pairs whose key names a credential, auth headers,
`user:pass@host`, `sshpass -p`, space-separated credential flags, and any 32+ char opaque token
with letters and digits. Emails and `ssh -p 2222` survive. Over-redaction is the right trade.
Also: never use `args_text` (the verbose JSON of all arguments) as a label — it can contain file
contents — and never read file contents; `write_file` shows only the file name.

## 13. The repo is guarded by the factory gate, a pre-commit hook and CI (verified 2026-12-26)

`gitleaks` scans staged content via `.pre-commit-config.yaml` (8.30.1, the same version CI
installs), `.github/workflows/ci.yml` scans all history on push, and
`python tools/factory.py check HermesNowRunning` runs the software-factory gate: secrets,
generated `.gitleaks.toml`, privacy (personal home path), docs links, lint. `.gitleaks.toml`
is generated — add no allowlist `extra` for this repo; every tracked file must be scanned.

## 14. The plugin selector reads `description` from the export, and has no icon field (verified 2026-12-26)

- Capabilities ▸ Plugins (Hermes Market → Plugins) builds a row from `HermesPlugin` fields:
  `name` and `description` of the module's default export (`plugins-store.ts` → `PluginRecord`,
  joined in `plugin-packages.ts`). `plugin.yaml` feeds the agent-side row only; a desktop-only
  plugin with no `description:` in its export shows a blank line. Add the one-liner there.
- `PluginRecord` / `PluginPackage` carry no icon or image, and no UI slot renders one, so an
  icon cannot appear in the selector itself. The graphic slots are:
  - catalog entry `image:` — an https image on a GitHub host, **2:1** (e.g. 1200x600), pinned to
    the entry's commit (`raw.githubusercontent.com/<owner>/<repo>/<sha>/...`), shown on the
    Marketplace card;
  - catalog `screenshots:` (up to 6 https images) and the README images resolved at the pin.
- NB3 (`google/gemini-nano-banana-3` via `https://openrouter.ai/api/v1/images`) accepts
  aspect ratios 1:1, 16:9, 21:9, 4:1, 8:1 … but not 2:1; a 16:9 banner is the closest wide render.
  A square 1:1 render makes a good README/app icon. Save the raw reply as the asset (no post-edit).

## 15. A regex that stops at the first quote leaves a bare header value half masked (verified 2026-12-27)

A header value the shell did not quote (`-H Authorization: Digest username="u", response="…"`,
`Authorization: Token "…"`) was matched by a fallback ending in `[^\r\n"']+`, which stopped at
the first inner quote and printed the rest of the value — while the README and the catalog entry
claimed the whole header was masked. The shell-quoted forms passed and the bare form of the same
shape did not: test every form of a claim, not just one. Fix: a `BARE_HEADER_VALUE` pattern that
consumes quoted segments whole and stops at the next `-H` / `--header` or the end of the line.
A masked value is `***`; the fallback must skip it (`(?!\s*\*\*\*)`, with the `\s*` inside the
lookahead, or `\s*` backtracks past a bare lookahead and the rule re-matches its own mask and
eats the following header).

## 16. Clip after redaction, and look past the cap (verified 2026-12-27)

Slicing the input to 8 KB before the regexes cuts a token that straddles the cap: the 32+ opaque
token rule also needs a trailing `\b`, which a cut string does not have, so the prefix was shown
unmasked. Scan `slice(0, cap + 256) + ' '` (the space supplies the `\b` at the cut), redact, then
slice to the cap and append `…`. The output stays byte-bounded and no prefix leaks.

## 17. Redact the full argument BEFORE any rule clips, shortens or extracts (review, 2026-12-28)

Rules ran on the raw argument and `previewOf` redacted the rule's output, so every clip ran first:
`search_files` clipped the pattern at 26 chars, `web_search` the query at 44, `computer_use` code
at 30, the nested `tool_call` detail at 30, and the code-label search/web labels at 30/34. A
40-character key placed past the clip boundary left its first characters on the chip
(`search_files: aaaa… Q7zp… in tmp`), because a cut token fails the trailing `\b` of the 32+
opaque-token rule; `search_files` also stripped `\b` escapes from the pattern before redaction,
which reassembled the token after the clip. Fix: `redactArgs()` recursively masks every string in
`args` at the top of `previewOf`, and the `context` / `preview` fallbacks are redacted before
`oneLine()` collapses them. Keep the final `redactSecrets(candidate)` as a second pass.
