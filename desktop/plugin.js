/**
 * now-running — Hermes desktop status-bar chip that names the tool call the focused chat is
 * running, with only the detail that matters: `patch: LabPanel.yaml · 3s`,
 * `terminal: cd LabPanel && python.exe -m esphome compile LabPanel.yaml · 12s`.
 *
 * Project: HermesNowRunning (https://github.com/JPTranter/HermesNowRunning) — MIT licence.
 * Install: copy this folder to <hermes home>/desktop-plugins/now-running/ (default
 * ~/.hermes/desktop-plugins/now-running/); the desktop app loads it on the next scan or on
 * Cmd+K -> Reload desktop plugins. No build step. Imports only @hermes/plugin-sdk and
 * react/jsx-runtime.
 */

import { atom, cn, host, Tip, usePluginI18n, useValue } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'now-running'

// { tool_id, session_id, name, preview, full, startedAt }
const $running = atom([])
const $now = atom(Date.now())

const PRIMARY_ARGS = ['command', 'code', 'query', 'pattern', 'path', 'url', 'prompt', 'goal', 'text', 'name']
const PATH_ONLY_TOOLS = new Set(['patch', 'read_file', 'write_file'])

// Short labels for the chip: space is tight, and `patch`/`terminal` already read as verbs.
const SHORT_NAMES = {
  execute_code: 'python',
  browser_exec: 'browser',
  computer_use: 'screen',
  search_files: 'search',
  read_file: 'read',
  write_file: 'write',
  vision_analyze: 'vision',
  web_search: 'web',
  web_extract: 'web',
  skill_manage: 'skill',
  skill_view: 'skill',
  tool_call: '',
  tool_search: 'tool search',
  tool_describe: 'tool info',
  delegate_task: 'delegate',
  process_manage: 'process',
  session_search: 'recall'
}

function shortName(name) {
  return name in SHORT_NAMES ? SHORT_NAMES[name] : name
}

function secondsText(seconds) {
  if (seconds < 60) {
    return `${seconds}s`
  }
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}m ${String(s).padStart(2, '0')}s`
}

function oneLine(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}


// ── Secret redaction ────────────────────────────────────────────────────────────────────────
// The chip shows tool ARGUMENTS (a command, a query), and arguments can carry credentials:
// `curl -H "Authorization: Bearer …"`, `export OPENROUTER_API_KEY=…`, `--password …`, a token
// pasted into a command. Redact BEFORE anything is stored or clipped, so neither the chip nor
// its tooltip can print a secret. Over-redaction is acceptable here; a leak is not.
const REDACTIONS = [
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 ***'],
  [/\b(sk|pk|rk)-(?:or-v1-|ant-|proj-|live-|test-)?[A-Za-z0-9_-]{8,}/g, '***'],
  [/\b(gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,})/g, '***'],
  [/\b(xox[abprs]-[A-Za-z0-9-]{8,})/g, '***'],
  [/\b(AKIA[0-9A-Z]{12,}|ASIA[0-9A-Z]{12,})/g, '***'],
  [/\b(AIza[0-9A-Za-z_-]{16,}|nvapi-[A-Za-z0-9_-]{10,}|hf_[A-Za-z0-9]{10,}|glpat-[A-Za-z0-9_-]{10,})/g, '***'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '***'],
  // key=value / key: value where the key names a credential (api_key, token, secret, password …)
  [
    /\b([A-Za-z0-9_.-]*(?:api[_-]?key|apikey|access[_-]?key|token|secret|password|passwd|pwd|credential|private[_-]?key)[A-Za-z0-9_.-]*)(\s*[:=]\s*)(["']?)([^\s"'&;|)]{3,})\3/gi,
    '$1$2$3***$3'
  ],
  // Authorization / API-key headers whatever their scheme
  [/\b(authorization|proxy-authorization|x-api-key|x-auth-token)(["']?\s*[:=]\s*["']?)([^\s"']{3,})/gi, '$1$2***'],
  // credentials in a URL: https://user:pass@host
  [/(\/\/[^/\s:@]+):([^/\s@]+)@/g, '$1:***@'],
  // user:password@host without a scheme (ssh / scp style) and sshpass -p
  [/([A-Za-z0-9_.-]+):([^\s:@/'"]+)@([A-Za-z0-9._-]+)/g, '$1:***@$3'],
  [/\b(sshpass\s+-p\s*)(\S+)/g, '$1***'],
  // space-separated credential flags: `--password hunter2`, `--token abc`
  [/\b(--?(?:password|passwd|token|secret|api[_-]?key|apikey)(?:\s+|=))([^\s"']+)/gi, '$1***'],
  // long opaque tokens (>= 32 chars of token alphabet, letters + digits): hashes, base64 keys
  [/\b(?=[A-Za-z0-9+/=_-]*\d)(?=[A-Za-z0-9+/=_-]*[A-Za-z])[A-Za-z0-9+/=_-]{32,}\b/g, '***']
]

function redactSecrets(value) {
  let text = String(value ?? '')
  for (const [pattern, replacement] of REDACTIONS) {
    text = text.replace(pattern, replacement)
  }
  return text
}

function clip(text, limit) {
  const s = String(text ?? '')
  return s.length > limit ? `${s.slice(0, limit - 1)}…` : s
}

function baseName(text) {
  const stripped = String(text ?? '')
    .replace(/^["']|["']$/g, '')
    .replace(/[),;]+$/, '')
  const parts = stripped.split(/[\\/]+/).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : stripped
}

function hostOf(url) {
  try {
    return new URL(String(url)).host.replace(/^www\./, '')
  } catch {
    return clip(String(url), 30)
  }
}

/** Replace every path-like token in a shell command with its file name, and drop the shell
 *  plumbing that hides the real action (`unset …`, `export …`, `echo ---`). So a long
 *  `cd /c/…/LabPanel && unset MSYSTEM… && export eidf && python.exe -m esphome compile …`
 *  fits the chip as `cd LabPanel && python.exe -m esphome compile …`. URLs stay intact. */
function shortenTokens(command) {
  return String(command)
    .split(/\s+/)
    .map(token => {
      if (!token || token.includes('://')) {
        return token
      }
      const eq = token.indexOf('=')
      if (eq > 0 && token.startsWith('-')) {
        const value = token.slice(eq + 1)
        return value.includes('/') || value.includes('\\') ? `${token.slice(0, eq + 1)}${baseName(value)}` : token
      }
      return token.includes('/') || token.includes('\\') ? baseName(token) : token
    })
    .join(' ')
}

function shortenCommand(command) {
  const parts = oneLine(command).split(/(\s*(?:&&|;)\s*)/)
  const out = []
  for (let idx = 0; idx < parts.length; idx += 2) {
    const segment = parts[idx]
    const sep = parts[idx + 1] ?? ''
    if (!segment) {
      continue
    }
    if (/^(unset|export|echo)\b/.test(segment)) {
      continue
    }
    out.push(segment + sep)
  }
  const joined = out.join('').replace(/\s*(?:&&|;)\s*$/, '')
  return shortenTokens(joined || command)
}

/** First line of code that actually does something: skips imports, comments, blanks and
 *  bare block/list headers (`qs = [`, `for x in y:`). */
function firstCodeLine(code) {
  const lines = String(code ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => !/^(#|from\s|import\s)/.test(line))
  const pick =
    lines.find(line => !/[\[{:(,]\s*$/.test(line)) || lines.find(line => !/\[\s*$/.test(line)) || lines[0] || ''
  return shortenCommand(oneLine(pick))
}

/** `execute_code` / `browser_exec`: name the Hermes call the code makes (terminal(command=…),
 *  search_files(pattern=…), web_extract(urls=…)), else fall back to its first real line. */
const CALL_RE = /(terminal|search_files|read_file|write_file|patch|web_extract|web_search|skill_view|skill_manage|vision_analyze)\(([\s\S]{0,400}?)\)/
function codeLabel(code) {
  const src = String(code ?? '')
  const call = CALL_RE.exec(src)
  if (call) {
    const fn = call[1]
    const body = call[2]
    const quoted = /(?:command|query|pattern|path|urls|name|image_url)\s*=\s*f?(["'])([\s\S]*?)\1/.exec(body)
    const value = quoted ? quoted[2] : ''
    if (fn === 'terminal' && value) {
      return shortenCommand(oneLine(value))
    }
    if (fn === 'search_files') {
      return value ? `search ${clip(oneLine(value), 30)}` : 'search'
    }
    if (fn === 'web_search') {
      return value ? `web ${clip(oneLine(value), 34)}` : 'web'
    }
    if (fn === 'web_extract') {
      const url = /https?:\/\/[^\s"']+/.exec(body)
      return url ? hostOf(url[0]) : 'urls'
    }
    if (fn === 'read_file' || fn === 'write_file' || fn === 'vision_analyze') {
      return value ? baseName(value) : fn
    }
    if (value) {
      return `${fn} ${baseName(value)}`
    }
    return fn
  }
  return firstCodeLine(src)
}

/** First quoted string from a list given as a JS array or a Python-repr string. */
function firstItem(value) {
  if (Array.isArray(value)) {
    return String(value[0] ?? '')
  }
  const s = String(value ?? '')
  const m = /['"]([^'"]+)['"]/.exec(s)
  return m ? m[1] : s
}

/** `tool_call` carries [{name, arguments}] as a Python-repr string: show inner tool, its
 *  action and the key argument (`process_manage poll proc_…`, `session_search: image cache…`). */
function bridgeLabel(args) {
  const raw = Array.isArray(args.calls) ? JSON.stringify(args.calls) : String(args.calls ?? '')
  const name = /['"]name['"]\s*:\s*['"]([^'"]+)['"]/.exec(raw)?.[1] || ''
  const argBlock = /['"]arguments['"]\s*:\s*\{([\s\S]*?)\}\s*\}/.exec(raw)?.[1] || ''
  const field = key => {
    const m = new RegExp(`['"]${key}['"]\\s*:\\s*['"]((?:[^'"\\\\]|\\\\.)*)['"]`).exec(argBlock)
    return m ? m[1] : ''
  }
  const action = field('action')
  const keys = ['query', 'command', 'code', 'path', 'goal', 'prompt', 'text', 'session_id', 'name']
  let detail = ''
  for (const key of keys) {
    const value = field(key)
    if (value) {
      detail = clip(shortenCommand(oneLine(value)), 30)
      break
    }
  }
  const head = [name || 'tool', action].filter(Boolean).join(' ')
  if (!detail) {
    return head
  }
  return action ? `${head} ${detail}` : `${name}: ${detail}`
}

/** `skill_manage` carries operations [{name, action}]: show `<action> <skill>`. */
function skillManageLabel(args) {
  const raw = Array.isArray(args.operations) ? JSON.stringify(args.operations) : String(args.operations ?? '')
  const action = /['"]action['"]\s*:\s*['"]([^'"]+)['"]/.exec(raw)?.[1] || ''
  const name = /['"]name['"]\s*:\s*['"]([^'"]+)['"]/.exec(raw)?.[1] || ''
  return [action, name].filter(Boolean).join(' ')
}

function readRange(args) {
  const file = baseName(args.path || args.file || '')
  const offset = Number(args.offset)
  const limit = Number(args.limit)
  if (Number.isFinite(offset) && offset > 0 && Number.isFinite(limit) && limit > 0) {
    return `${file} ${offset}–${offset + limit - 1}`
  }
  return file
}

function computerUseLabel(args) {
  const action = String(args.action || '').trim()
  const detail =
    args.code || args.text || args.keys || (Array.isArray(args.coordinate) ? `(${args.coordinate.join(',')})` : '')
  const short = detail ? clip(shortenCommand(oneLine(String(detail)).replace(/[;(){}]/g, ' ').trim()), 30) : ''
  return [action, short].filter(Boolean).join(' ')
}

/** Per-tool label rules, written from the argument shapes seen in the 2026-12-26 logs. */
const RULES = {
  terminal: a => shortenCommand(oneLine(a.command)),
  execute_code: a => codeLabel(a.code),
  browser_exec: a => codeLabel(a.code),
  patch: a => baseName(a.path || ''),
  write_file: a => baseName(a.path || ''),
  read_file: a => readRange(a),
  search_files: a => {
    const pattern = clip(String(a.pattern ?? '').replace(/\\([().|+*?\[\]{}])/g, '$1').replace(/\\b/g, ''), 26)
    const where = a.path ? baseName(a.path) : ''
    return where ? `${pattern} in ${where}` : pattern
  },
  tool_call: a => bridgeLabel(a),
  tool_search: a => firstItem(a.queries),
  tool_describe: a => firstItem(a.names),
  web_search: a => clip(oneLine(a.query), 44),
  web_extract: a => hostOf(firstItem(a.urls)),
  vision_analyze: a => baseName(a.image_url || '') || clip(oneLine(a.question), 40),
  skill_view: a => [a.name, a.file_path ? baseName(a.file_path) : ''].filter(Boolean).join(' '),
  skill_manage: a => skillManageLabel(a),
  clarify: a => {
    const raw = Array.isArray(a.questions) ? JSON.stringify(a.questions) : String(a.questions ?? '')
    const m = /['"]question['"]\s*:\s*['"]([^'"]+)/.exec(raw)
    return clip(oneLine(m ? m[1] : raw), 44)
  },
  delegate_task: a => clip(oneLine(a.goal), 40),
  process_manage: a => [a.action, a.session_id].filter(Boolean).join(' '),
  session_search: a => clip(oneLine(a.query), 40),
  memory: a => {
    const raw = Array.isArray(a.operations) ? JSON.stringify(a.operations) : String(a.operations ?? '')
    return /['"]action['"]\s*:\s*['"]([^'"]+)['"]/.exec(raw)?.[1] || ''
  },
  cronjob_manage: a => [a.action, a.name || a.id || a.job_id].filter(Boolean).join(' ')
}

/** Choose the most informative short label from a tool.start payload. */
function previewOf(payload) {
  if (!payload) {
    return ''
  }
  const name = payload.name || ''
  const args = payload.args && typeof payload.args === 'object' ? payload.args : {}
  let candidate = ''
  const rule = RULES[name]
  if (rule) {
    try {
      candidate = oneLine(rule(args) || '')
    } catch {
      candidate = ''
    }
  }
  if (!candidate && typeof payload.context === 'string' && payload.context.trim()) {
    candidate = oneLine(payload.context)
  }
  if (!candidate && typeof payload.preview === 'string' && payload.preview.trim()) {
    candidate = oneLine(payload.preview)
  }
  if (!candidate) {
    for (const key of PRIMARY_ARGS) {
      const value = args[key]
      if (typeof value === 'string' && value.trim()) {
        candidate = oneLine(value)
        break
      }
      if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string' && value[0].trim()) {
        candidate = oneLine(value.join(' '))
        break
      }
    }
  }
  // Deliberately no `args_text` fallback: in verbose mode it is the raw JSON of every argument,
  // which can carry file contents and credentials. The gateway `context` preview is already
  // built through Hermes' own display redaction; an unknown tool without arguments shows its
  // name only.
  if (candidate && PATH_ONLY_TOOLS.has(name)) {
    candidate = baseName(candidate)
  }
  return redactSecrets(candidate)
}

function NowRunningChip() {
  const t = usePluginI18n(ID)
  const running = useValue($running)
  const now = useValue($now)
  const focused = useValue(host.state.focusedSessionId)
  const busyMap = useValue(host.state.busyBySession) || {}

  // Strictly the focused chat's own tools: never fall back to another tab's runs.
  // `busyBySession[focused]` must be true: when the chat goes idle, any entry left behind
  // (a tool call rejected before it reached the executor) is hidden at once.
  if (!focused || !busyMap[focused]) {
    return null
  }
  const shown = running.filter(item => item.session_id === focused)
  if (shown.length === 0) {
    return null
  }

  const current = shown[shown.length - 1]
  const elapsed = Math.max(0, Math.floor((now - current.startedAt) / 1000))
  const extra = shown.length > 1 ? ` +${shown.length - 1}` : ''
  const label = shortName(current.name)
  const body = current.preview
    ? label
      ? `${label}: ${current.preview}${extra}`
      : `${current.preview}${extra}`
    : `${label || current.name}${extra}`

  const tipLines = shown.map(item => {
    const p = clip(item.full || item.preview, 300)
    return p ? `${item.name}: ${p}` : item.name
  })

  // Fixed-width chip: the detail truncates on the left, the timer keeps its own column on the
  // right, so the status-bar items beside it never move as the text and seconds change.
  return jsx(Tip, {
    label: jsx('span', { className: 'block max-w-96 whitespace-pre-wrap break-all', children: tipLines.join('\n') }),
    children: jsxs('span', {
      'data-testid': 'now-running-chip',
      'data-slot': 'now-running-chip',
      role: 'status',
      'aria-live': 'polite',
      className: cn(
        'inline-flex h-full w-72 items-center justify-start gap-1 px-1.5',
        'text-[0.6875rem] text-(--ui-accent)'
      ),
      children: [
        jsx('span', { className: 'min-w-0 flex-1 truncate', children: body }),
        jsx('span', { className: 'shrink-0 tabular-nums', children: `· ${secondsText(elapsed)}` })
      ]
    })
  })
}

export default {
  id: ID,
  name: 'Now Running',
  register(ctx) {
    ctx.i18n.register({
      en: { idle: 'idle' }
    })

    ctx.onEvent('tool.start', event => {
      const payload = event?.payload
      if (!payload || !payload.tool_id) {
        return
      }
      const rawCommand = typeof payload.args?.command === 'string' ? redactSecrets(oneLine(payload.args.command)) : ''
      const item = {
        tool_id: payload.tool_id,
        session_id: event.session_id ?? null,
        name: payload.name || 'tool',
        preview: previewOf(payload),
        full: rawCommand,
        startedAt: Date.now()
      }
      $now.set(Date.now())
      $running.set([...$running.get().filter(x => x.tool_id !== item.tool_id), item])
    })

    ctx.onEvent('tool.complete', event => {
      const toolId = event?.payload?.tool_id
      if (!toolId) {
        return
      }
      $running.set($running.get().filter(x => x.tool_id !== toolId))
    })

    // Turn over (or session removed): drop anything still marked running for that chat.
    const clearSession = event => {
      const sid = event?.session_id ?? null
      $running.set(sid ? $running.get().filter(x => x.session_id !== sid) : [])
    }
    ctx.onEvent('message.complete', clearSession)
    ctx.onEvent('session.updated', event => {
      if (event?.payload?.status === 'deleted') {
        clearSession(event)
      }
    })

    ctx.setInterval(() => {
      const items = $running.get()
      if (items.length === 0) {
        return
      }
      const busyMap = host.state.busyBySession.get() || {}
      const alive = items.filter(item => item.session_id && busyMap[item.session_id])
      if (alive.length !== items.length) {
        $running.set(alive)
      }
      if (alive.length > 0) {
        $now.set(Date.now())
      }
    }, 500)

    ctx.register({
      id: 'chip',
      area: 'statusBar.left',
      order: 130,
      render: () => jsx(NowRunningChip, {})
    })
  }
}
