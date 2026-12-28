# HermesNowRunning

![Now Running — terminal prompt and timer icon beside a status-bar pill](assets/banner.jpg)

A Hermes Desktop status-bar chip that names the tool call the focused chat is running, with
only the detail that matters. While a turn makes tool calls you see one line at the start of
the status bar:

```
patch: LabPanel.yaml · 3s
terminal: python.exe -m esphome compile LabPanel.yaml 2>&1 · 12s
process_manage poll proc_0b38c60d8fb4 · 1s
screen capture · 2s
```

Nothing renders when the chat is idle, and the chip never shows another chat's work: it
renders only entries whose `session_id` is the focused chat's runtime session and hides when
that session is not busy (other chats' `tool.start` events are stored but never rendered).

## Why

Hermes Desktop already shows a work log in the transcript, and its wait row names the model
being awaited. That row is a progress indicator, not the tool. This plugin adds the small
persistent readout: which tool, what it is doing (command, file name, pattern, query) and for
how long — the three things a person wants when a turn is quiet for a minute.

## Install

Copy this folder into the desktop plugin directory of your Hermes home:

```
<hermes home>/desktop-plugins/now-running/
    plugin.js        (copy of desktop/plugin.js from this repo)
```

Or install the package with Hermes: `hermes plugins install https://github.com/JPTranter/HermesNowRunning`
(add `--enable` to enable it at once). The package manifest is `plugin.yaml`; the desktop half is
`desktop/plugin.js`.

`<hermes home>` is `~/.hermes` by default (or `~/.hermes/profiles/<profile>` for a named
profile). The folder name must be `now-running`, which is the plugin id. No build step and no
dependencies: a single ESM file that imports only `@hermes/plugin-sdk` and `react/jsx-runtime`.

Desktop-only package: `hermes plugins install` also puts a copy under
`<hermes home>/plugins/now-running/` for the backend loader. Because the package has no agent
half (no `__init__.py`), the agent logs `Failed to load plugin 'now-running': No __init__.py …`
when it rescans plugins. That is harmless — the desktop app loads `desktop-plugins/now-running/plugin.js`
— and the backend copy can be deleted to silence it.

The app watches that directory. A new folder loads within about 30 seconds; after a manual
edit the file hot-reloads. To load at once use **Reload desktop plugins** from the command
palette (Ctrl/Cmd+K).

A desktop plugin lives in the app-level root: copy it into the default home's
`desktop-plugins/` even if your focused chat belongs to a named profile. A copy inside
`profiles/<name>/desktop-plugins/` is only migrated into the app root on the next app start.

## What it shows

The label comes from the gateway `tool.start` event payload (`name`, `args`, `context`), then
a per-tool rule written from a day of real tool calls:

| Tool | Chip detail |
|---|---|
| `terminal` | The command, with paths cut to file names, `unset` / `export` / `echo` plumbing dropped, and a `cd <dir>` dropped when another command follows it |
| `patch`, `write` | The file name (`patch: LabPanel.yaml`) |
| `read` | The file name plus the line range when given (`read: LabPanel.yaml 180–309`) |
| `execute_code` | The Hermes call inside the snippet (`python: openrouter.ai`) or its first real code line |
| `tool_call` | The inner tool, its action and its key argument (`process_manage poll proc_…`) |
| `search` | The pattern and the folder (`search: release()\|set_url in LabPanel`) |
| `web` | The query or the host (`web: openrouter.ai`) |
| `vision` | The image's file name |
| `skill` | Action and skill name (`skill: patch esphome-status-panel`) |
| `screen` (computer_use) | Action and short argument (`screen key ctrl+t`) |
| `process`, `recall`, `delegate`, `clarify`, `tool search`, `tool info` | Action, query or short question |

Short labels (`python`, `read`, `write`, `search`, `skill`, `web`, `vision`, `screen`, `cron`, `ask`) keep the
chip inside its fixed width so the neighbouring status-bar items never move as the text and
seconds change. The timer sits in its own right-hand column.

The tooltip lists the focused chat's running tools: the full `terminal` command up to 300
characters, and the chip label for every other tool.

## Secret safety

The chip reads tool **arguments**, and arguments can carry credentials (an `Authorization`
header, `export OPENROUTER_API_KEY=…`, `--password …`, a token pasted into a command). The
plugin never prints a raw argument:

- Every label and the tooltip pass through `redactSecrets()` before they are stored or clipped.
- Argument values are redacted in full **before** any label rule extracts, shortens or clips them,
  and the gateway `context` / `preview` strings are redacted before they are collapsed to one
  line. A rule that clips first would cut a token at the clip boundary, and a cut token no
  longer matches the 32+ character rule, so its prefix would be shown. This covers terminal
  commands, search patterns and queries, code labels (`execute_code` / `browser_exec`),
  `computer_use` code, nested `tool_call` arguments and URL fallbacks.
  It masks Bearer/Basic values; `sk-…` / `sk_live_…` / `pk_test_…` / `rk_live_…`;
  `ghp_…` / `github_pat_…` / `xox…` / `AKIA…` / `ASIA…` / `AIza…` / `nvapi-…` / `hf_…` /
  `glpat-…` / JWT; `key=value` and `key: value` pairs whose key names a credential (quoted
  values with spaces included); `Authorization` headers of any scheme; `Cookie` / `Set-Cookie`;
  `x-api-key` / `x-auth-token`; `curl -u` / `--user user:pass`; `sshpass -p`; `mysql -p…`;
  `redis-cli -a`; credential flags with a space or `=` (`--password x`, `--password="x y"`);
  `user:password@host`; and any 32+ character opaque token (letters, digits, any mix — this
  includes 40-character git SHAs). `Authorization` / `Proxy-Authorization` / `Cookie` /
  `Set-Cookie` / `x-api-key` headers are masked as a whole header in three forms: a shell single-quoted string, a shell
  double-quoted string (with `\"` escapes), and a bare or JSON-keyed header. In the bare form the
  value runs to the end of the header (the next `-H` / `--header`, or the end of the line) and
  consumes quoted segments whole, so a quoted multi-part value such as `Digest username="u",
  response="…"` or `Token "…"` cannot leak, and a following `-H 'Accept: …'` is kept. The masked
  form is `***`. Redaction runs before clipping. Only a bounded window is scanned, so a huge heredoc cannot
  stall the renderer: the window runs 256 characters past the 8 KB cap and the result is clipped
  afterwards, so a token that straddles the cap is masked rather than cut. Nothing past the cap is
  ever shown.
- `args_text` (the verbose full-argument JSON) is never used as a label, and file contents are
  never read: `write_file` shows only the file name. A tool with unknown arguments shows its name
  unless the gateway's own redacted `context` preview exists.
- Over-redaction is deliberate: a short ordinary command can lose a token that looked like a
  credential. A very unusual secret shape can still evade the patterns, so the design goal is
  that ordinary credentials never reach the chip, and `tests/plugin.test.mjs` pins 49 secret
  shapes (68 checks) plus the no-over-redaction cases.

The repository is guarded in three places so a secret never reaches git history:

| Guard | What it does |
|---|---|
| `.pre-commit-config.yaml` | gitleaks 8.30.1 on staged content (plus hygiene hooks); `pip install pre-commit && pre-commit install` |
| `.github/workflows/ci.yml` | gitleaks over all history on push/PR, `node --check desktop/plugin.js`, and the label/redaction tests (`node tests/plugin.test.mjs`) |
| `lab/software-factory` gate | `python tools/factory.py check HermesNowRunning` — secrets, generated `.gitleaks.toml`, privacy (no personal home path), docs links |

`.gitleaks.toml` is generated from the software-factory project list; do not edit it by hand.

## Settings that pair with it

`display.tool_progress: verbose` (`hermes config set display.tool_progress verbose`) makes the
transcript work log show full arguments and results; the chip complements that by staying
visible when the work log is scrolled away.

The chip sits where the app puts plugin chips: after the built-in status-bar readouts
(workspace, cache hit rate, …) and before the version pill. To move it left of them, drag it
within the status bar; the order is saved by the app.

## Limits

- Only the focused chat's session is shown. Background chats do not feed the chip.
- Text is read from the `tool.start` payload. A tool call rejected before it reaches the
  executor may leave an entry; it disappears at once when the chat stops being busy.
- The rules are heuristics for the current Hermes tool arguments. A new tool with unfamiliar
  arguments shows the gateway's own 80-character `context` preview instead.
- The chip is a `statusBar.left` contribution. In the classic shell it sits in the bottom bar
  just before the version pill; the redesign shell has no status bar, so the same contribution
  is listed in the rail's System popover (Advanced mode).
- Entries are removed on `tool.complete`, on `message.complete`, on `sessions.changed`
  `deleted_ids` / an archived or deleted `session.updated`, and by a 1 s poll that drops any
  entry whose session is no longer busy.

## Development

- `node --check desktop/plugin.js` for a syntax check.
- `node tests/plugin.test.mjs` runs the label and redaction regression tests (no dependencies).
- The `previewOf` rules are pure functions; a small Node harness can import the region between
  `const PRIMARY_ARGS` and `function NowRunningChip` and replay real argument objects.
- Lessons from building it: [docs/lessons/LESSONS_LEARNT.md](docs/lessons/LESSONS_LEARNT.md).

## Licence

MIT — see [LICENSE](LICENSE).
