/**
 * now-running — Hermes desktop status-bar chip that names the tool call the focused chat is
 * running, with only the detail that matters: `patch: LabPanel.yaml · 3s`,
 * `terminal: cd LabPanel && python.exe -m esphome compile LabPanel.yaml · 12s`.
 *
 * Project: HermesNowRunning (https://github.com/JPTranter/HermesNowRunning) — MIT licence.
 * Install: copy the desktop half to <hermes home>/desktop-plugins/now-running/plugin.js
 * (default ~/.hermes/desktop-plugins/now-running/); the desktop app loads it on the next scan
 * or on Cmd+K -> Reload desktop plugins. No build step. Imports only @hermes/plugin-sdk and
 * react/jsx-runtime.
 */

import { atom, cn, host, Tip, useValue } from '@hermes/plugin-sdk'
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
  session_search: 'recall',
  cronjob_manage: 'cron',
  clarify: 'ask'
}

function shortName(name) {
  return Object.hasOwn(SHORT_NAMES, name) ? SHORT_NAMES[name] : name
}

function secondsText(seconds) {
  if (seconds < 60) {
    return `${seconds}s`
  }
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m`
  }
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
const MAX_REDACT_CHARS = 8192
// Extra characters read past the cap so a token that straddles the cap is seen whole and
// masked before the text is clipped; a sentinel space after the window keeps the trailing
// `\b` of the opaque-token rule matching when a token is cut by the window.
const REDACT_LOOKAHEAD = 256

// Value of a header that is not shell-quoted (`-H Authorization: Digest username="u", …`).
// Quoted segments are consumed whole so an inner quote cannot end the match early, and the
// value stops at the next header flag (`-H`, `--header`) or the end of the line.
const BARE_HEADER_VALUE =
  '(?:(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'|(?!\\s(?:-H\\b|--header\\b))[^"\\r\\n]))+'

const REDACTIONS = [
  // Header values whose text can itself contain quotes (RFC 7616 Digest params, `Token "x y"`), in
  // three shell forms: single-quoted string, double-quoted string (escaped quotes allowed), bare
  // or JSON-keyed. Each form stops at THAT quote, so a following header or URL is not eaten.
  [/'(authorization|proxy-authorization)(\s*[:=]\s*)[^']*'/gi, "'$1$2***'"],
  [/"(authorization|proxy-authorization)(\s*[:=]\s*)(?:\\.|[^"\\])*"/gi, '"$1$2***"'],
  [
    new RegExp(
      `\\b(authorization|proxy-authorization)(["']?\\s*[:=]\\s*)(?!\\s*\\*\\*\\*)(?:"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|${BARE_HEADER_VALUE})`,
      'gi'
    ),
    '$1$2***'
  ],
  // Cookie headers: the whole cookie string, same three forms
  [/'(cookie|set-cookie)(\s*[:=]\s*)[^']*'/gi, "'$1$2***'"],
  [/"(cookie|set-cookie)(\s*[:=]\s*)(?:\\.|[^"\\])*"/gi, '"$1$2***"'],
  [
    new RegExp(
      `\\b(cookie|set-cookie)(["']?\\s*[:=]\\s*)(?!\\s*\\*\\*\\*)(?:"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|${BARE_HEADER_VALUE})`,
      'gi'
    ),
    '$1$2***'
  ],
  // Other auth headers (a single token value, quoted or bare)
  [
    new RegExp(
      `\\b(x-api-key|x-auth-token)(["']?\\s*[:=]\\s*)(?!\\s*\\*\\*\\*)(?:"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|${BARE_HEADER_VALUE})`,
      'gi'
    ),
    '$1$2***'
  ],
  // scheme-prefixed tokens anywhere: Bearer/Basic <token>
  [/\b(Bearer|Basic)\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z0-9._~+/=-]{6,})/gi, '$1 ***'],
  // known key prefixes: sk-…, sk_live_…, pk_test_…, rk_live_…, gh*, xox*, AWS, AIza, nvapi, hf_, glpat
  [/\b(sk|pk|rk)[-_](?:or-v1-|ant-|proj-|live-|test-)?[A-Za-z0-9_-]{8,}/g, '***'],
  [/\b(gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,})/g, '***'],
  [/\b(xox[abprs]-[A-Za-z0-9-]{8,})/g, '***'],
  [/\b(AKIA[0-9A-Z]{12,}|ASIA[0-9A-Z]{12,})/g, '***'],
  [/\b(AIza[0-9A-Za-z_-]{16,}|nvapi-[A-Za-z0-9_-]{10,}|hf_[A-Za-z0-9]{10,}|glpat-[A-Za-z0-9_-]{10,})/g, '***'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '***'],
  // key=value / key: value where the key names a credential; quoted values may contain spaces
  [
    /\b([A-Za-z0-9_.-]*(?:api[_-]?key|apikey|access[_-]?key|token|secret|password|passwd|pwd|credential|private[_-]?key)[A-Za-z0-9_.-]*)(\s*[:=]\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"'&;|)]+)/gi,
    '$1$2***'
  ],
  // credential flags with a space or `=`: `--password x`, `--password="x y"`, `--token x`
  // (the lookbehind, not \b, because \b cannot match before a leading `-`)
  [
    /(?<![A-Za-z0-9_])(--?(?:password|passwd|token|secret|api[_-]?key|apikey)(?:\s+|=))(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"'&;|)]+)/gi,
    '$1***'
  ],
  // sshpass -p value (quoted or bare)
  [/\b(sshpass\s+-p\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)/gi, '$1***'],
  // curl / wget basic auth: -u user:pass, -uuser:pass, --user user:pass
  [
    /(\b(?:curl|wget)\b[^\n]*?\s(?:-u|--user)(?:\s+|=)?)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"']+)/gi,
    '$1***'
  ],
  // --user for any other client
  [/(?<![A-Za-z0-9_])--user(?:\s+|=)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"']+)/gi, '--user ***'],
  // mysql / mysqldump inline password (-psecret, -p secret) and redis-cli -a secret
  [/(\b(?:mysql|mysqldump)\b[^\n]*?\s-p\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"']+)/gi, '$1***'],
  [/(\bredis-cli\b[^\n]*?\s-a\s+)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"']+)/gi, '$1***'],
  // credentials in a URL: https://user:pass@host
  [/(\/\/[^/\s:@]+):([^/\s@]+)@/g, '$1:***@'],
  // user:password@host without a scheme (ssh / scp style)
  [/([A-Za-z0-9_.-]+):([^\s:@/'\"]+)@([A-Za-z0-9._-]+)/g, '$1:***@$3'],
  // long opaque tokens: any 32+ run of the token alphabet (keys, hashes, and 40-char git SHAs —
  // deliberate over-redaction, see README)
  [/\b[A-Za-z0-9+/=_-]{32,}\b/g, '***']
]

/** Mask credential-shaped text. Only a bounded window is scanned so a huge heredoc cannot stall
 *  the renderer; the window runs REDACT_LOOKAHEAD past the cap and ends with a sentinel space, so
 *  a token cut by the cap is still matched (including the trailing `\b`) and masked rather than
 *  shown as its own prefix. Nothing past the cap is ever returned. */
function redactSecrets(value) {
  const raw = String(value ?? '')
  const capped = raw.length > MAX_REDACT_CHARS
  let text = capped ? `${raw.slice(0, MAX_REDACT_CHARS + REDACT_LOOKAHEAD)} ` : raw
  for (const [pattern, replacement] of REDACTIONS) {
    text = text.replace(pattern, replacement)
  }
  return capped ? `${text.slice(0, MAX_REDACT_CHARS)}…` : text
}

/** Redact every string in an argument value (objects and arrays recursed) BEFORE any rule
 *  parses, extracts, shortens or clips it: clipping a raw value first cuts a token at the clip
 *  boundary, and the cut runs fail the redaction patterns, so the fragment would be shown. */
function redactArgs(value) {
  if (typeof value === 'string') {
    return redactSecrets(value)
  }
  if (Array.isArray(value)) {
    return value.map(redactArgs)
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      out[key] = redactArgs(item)
    }
    return out
  }
  return value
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

/** A token is shortened only when it looks like a filesystem path: absolute / home / relative
 *  marker, a drive letter, or a slash-bearing name with a file extension. `application/json`
 *  and `origin/main` stay as they are. */
function looksLikePath(token) {
  const t = String(token ?? '')
  if (!t || t.includes('://')) {
    return false
  }
  if (/^([/~.]|[A-Za-z]:[\\/])/.test(t)) {
    return true
  }
  const parts = t.split(/[\\/]+/)
  return parts.length > 1 && /\.[A-Za-z0-9]{1,8}$/.test(parts[parts.length - 1])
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
        return looksLikePath(value.replace(/^["']|["']$/g, '')) ? `${token.slice(0, eq + 1)}${baseName(value)}` : token
      }
      return looksLikePath(token.replace(/^["']|["']$/g, '')) ? baseName(token) : token
    })
    .join(' ')
}

/** Split a command at `;` and `&&` outside quotes, keeping the separators as their own parts. */
function splitSegments(command) {
  const s = oneLine(command)
  const parts = []
  let buf = ''
  let quote = null
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (quote) {
      buf += ch
      if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      buf += ch
      continue
    }
    if (ch === ';') {
      parts.push(buf, ' ; ')
      buf = ''
      continue
    }
    if (ch === '&' && s[i + 1] === '&') {
      parts.push(buf, ' && ')
      buf = ''
      i += 1
      continue
    }
    buf += ch
  }
  parts.push(buf)
  return parts
}

function shortenCommand(command) {
  const parts = splitSegments(command)
  const segments = []
  for (let idx = 0; idx < parts.length; idx += 2) {
    const segment = parts[idx]
    const sep = parts[idx + 1] ?? ''
    if (!segment || /^(unset|export|echo)\b/.test(segment.trim())) {
      continue
    }
    segments.push({ segment, sep })
  }
  // A `cd <dir>` that only sets the working directory for a following command is noise in the
  // chip: drop it when something else remains, show it when it IS the command.
  const actions = segments.filter(item => !/^cd(\s|$)/.test(item.segment.trim()))
  const kept = actions.length > 0 ? actions : segments
  const joined = kept
    .map((item, idx) => (idx < kept.length - 1 ? item.segment + item.sep : item.segment))
    .join('')
    .replace(/\s*(?:&&|;)\s*$/, '')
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
    lines.find(line => !/[[{:(,]\s*$/.test(line)) || lines.find(line => !/\[\s*$/.test(line)) || lines[0] || ''
  return shortenCommand(oneLine(pick))
}

/** `execute_code` / `browser_exec`: name the Hermes call the code makes (terminal(command=…),
 *  search_files(pattern=…), web_extract(urls=…)), else fall back to its first real line. */
const CALL_RE =
  /(terminal|search_files|read_file|write_file|patch|web_extract|web_search|skill_view|skill_manage|vision_analyze)\(([\s\S]{0,400}?)\)/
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

/** First question text from `clarify`'s questions (JS array or Python-repr string), keeping
 *  apostrophes inside the string ("What's the target?"). */
function clarifyLabel(args) {
  const raw = Array.isArray(args.questions) ? JSON.stringify(args.questions) : String(args.questions ?? '')
  const m = /["']question["']\s*:\s*(["'])((?:(?!\1)[\s\S])+)\1/.exec(raw)
  return clip(oneLine(m ? m[2] : raw), 44)
}

/** Per-tool label rules, written from the argument shapes seen in the 2026-12-26 logs. */
const RULES = {
  terminal: a => shortenCommand(oneLine(a.command)),
  execute_code: a => codeLabel(a.code),
  browser_exec: a => codeLabel(a.code),
  computer_use: a => computerUseLabel(a),
  patch: a => baseName(a.path || ''),
  write_file: a => baseName(a.path || ''),
  read_file: a => readRange(a),
  search_files: a => {
    const pattern = clip(String(a.pattern ?? '').replace(/\\([().|+*?[\]{}])/g, '$1').replace(/\\b/g, ''), 26)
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
  clarify: a => clarifyLabel(a),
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
  // Mask the full argument values first; every rule below extracts, shortens and clips from the
  // redacted copies, so no rule can clip across a token and show its prefix.
  const args = redactArgs(payload.args && typeof payload.args === 'object' ? payload.args : {})
  let candidate = ''
  const rule = Object.hasOwn(RULES, name) ? RULES[name] : null
  if (rule) {
    try {
      candidate = oneLine(rule(args) || '')
    } catch {
      candidate = ''
    }
  }
  if (!candidate && typeof payload.context === 'string' && payload.context.trim()) {
    candidate = oneLine(redactSecrets(payload.context))
  }
  if (!candidate && typeof payload.preview === 'string' && payload.preview.trim()) {
    candidate = oneLine(redactSecrets(payload.preview))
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

  // Fixed-width chip: the detail truncates on the right (CSS truncate), the timer keeps its own
  // column on the right, so the status-bar items beside it never move as the text and seconds
  // change. aria-live sits on the tool-name/detail span only; the ticking timer is aria-hidden
  // so a screen reader announces a new tool, not every second.
  return jsx(Tip, {
    label: jsx('span', { className: 'block max-w-96 whitespace-pre-wrap break-all', children: tipLines.join('\n') }),
    children: jsxs('span', {
      'data-testid': 'now-running-chip',
      className: cn(
        'inline-flex h-full w-72 items-center justify-start gap-1 px-1.5',
        'text-[0.6875rem] text-(--ui-accent)'
      ),
      children: [
        jsx('span', {
          role: 'status',
          'aria-live': 'polite',
          className: 'min-w-0 flex-1 truncate',
          children: body
        }),
        jsx('span', {
          'aria-hidden': 'true',
          className: 'shrink-0 tabular-nums',
          children: `· ${secondsText(elapsed)}`
        })
      ]
    })
  })
}

export default {
  id: ID,
  name: 'Now Running',
  description:
    'Status-bar chip naming the tool call the focused chat is running, with the key argument and elapsed time.',
  register(ctx) {
    ctx.onEvent('tool.start', event => {
      const payload = event?.payload
      if (!payload || !payload.tool_id) {
        return
      }
      const rawCommand =
        typeof payload.args?.command === 'string' ? clip(oneLine(redactSecrets(payload.args.command)), 500) : ''
      const item = {
        tool_id: payload.tool_id,
        session_id: event.session_id ?? null,
        name: payload.name || 'tool',
        preview: previewOf(payload),
        full: rawCommand,
        startedAt: Date.now()
      }
      $now.set(Date.now())
      $running.set([
        ...$running.get().filter(x => !(x.tool_id === item.tool_id && x.session_id === item.session_id)),
        item
      ])
    })

    ctx.onEvent('tool.complete', event => {
      const toolId = event?.payload?.tool_id
      if (!toolId) {
        return
      }
      const sid = event.session_id ?? null
      $running.set($running.get().filter(x => !(x.tool_id === toolId && x.session_id === sid)))
    })

    // Turn over (or session removed): drop anything still marked running for that chat only.
    // An event without a session id identifies nothing, so it clears nothing.
    const clearSession = event => {
      const sid = event?.session_id
      if (!sid) {
        return
      }
      $running.set($running.get().filter(x => x.session_id !== sid))
    }
    ctx.onEvent('message.complete', clearSession)
    ctx.onEvent('session.updated', event => {
      if (event?.payload?.status === 'deleted' || event?.payload?.archived === true) {
        clearSession(event)
      }
    })
    // Delete receipts arrive on `sessions.changed` (payload.changes[].deleted_ids), not session.updated.
    ctx.onEvent('sessions.changed', event => {
      const changes = event?.payload?.changes
      if (!Array.isArray(changes)) {
        return
      }
      const gone = new Set()
      for (const change of changes) {
        for (const sid of change?.deleted_ids || []) {
          gone.add(sid)
        }
      }
      if (gone.size > 0) {
        $running.set($running.get().filter(x => !gone.has(x.session_id)))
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
    }, 1000)

    ctx.register({
      id: 'chip',
      area: 'statusBar.left',
      order: 130,
      render: () => jsx(NowRunningChip, {})
    })
  }
}
