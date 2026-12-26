# HermesNowRunning

A Hermes Desktop status-bar chip that names the tool call the focused chat is running, with
only the detail that matters. While a turn makes tool calls you see one line at the start of
the status bar:

```
patch: LabPanel.yaml · 3s
terminal: cd LabPanel && python.exe -m esphome compile LabPanel.yaml 2>&1 · 12s
process_manage poll proc_0b38c60d8fb4 · 1s
screen capture · 2s
```

Nothing renders when the chat is idle, and the chip never shows another chat's work: it
filters events to the focused session and hides when that session is not busy.

## Why

Hermes Desktop already shows a work log in the transcript, and its wait row names the model
being awaited. That row is a progress indicator, not the tool. This plugin adds the small
persistent readout: which tool, what it is doing (command, file name, pattern, query) and for
how long — the three things a person wants when a turn is quiet for a minute.

## Install

Copy this folder into the desktop plugin directory of your Hermes home:

```
<hermes home>/desktop-plugins/now-running/
    plugin.js
```

`<hermes home>` is `~/.hermes` by default (or `~/.hermes/profiles/<profile>` for a named
profile). The folder name must be `now-running`, which is the plugin id. No build step and no
dependencies: a single ESM file that imports only `@hermes/plugin-sdk` and `react/jsx-runtime`.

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
| `terminal` | The command, with paths cut to file names and `unset` / `export` / `echo` plumbing dropped |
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

Short labels (`python`, `read`, `write`, `search`, `skill`, `web`, `vision`, `screen`) keep the
chip inside its fixed width so the neighbouring status-bar items never move as the text and
seconds change. The timer sits in its own right-hand column.

The tooltip lists every running tool with the full untruncated command.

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

## Development

- `node --check plugin.js` for a syntax check.
- The `previewOf` rules are pure functions; a small Node harness can import the region between
  `const PRIMARY_ARGS` and `function NowRunningChip` and replay real argument objects.
- Lessons from building it: [docs/lessons/LESSONS_LEARNT.md](docs/lessons/LESSONS_LEARNT.md).

## Licence

MIT — see [LICENSE](LICENSE).
