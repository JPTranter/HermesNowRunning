/**
 * Regression tests for the pure helpers in desktop/plugin.js (label rules and secret redaction).
 * Run: node tests/plugin.test.mjs
 *
 * The desktop plugin imports @hermes/plugin-sdk and react/jsx-runtime, which do not resolve in
 * plain Node, so this pulls the pure-function region out of the file (everything between
 * `const PRIMARY_ARGS` and `function NowRunningChip`) and evaluates it. No dependencies.
 *
 * Test secrets are assembled from fragments so the repository's own gitleaks scan never sees a
 * credential-shaped literal in this file.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'desktop', 'plugin.js'), 'utf8')
const from = source.indexOf('const PRIMARY_ARGS')
const to = source.indexOf('function NowRunningChip')
assert.ok(from > 0 && to > from, 'could not locate the pure-function region in desktop/plugin.js')
const region = source.slice(from, to)
const api = new Function(`${region}; return { previewOf, redactSecrets, shortName, shortenCommand, shortenTokens, secondsText }`)()

let passed = 0
let failed = 0
function check(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`ok   ${name}`)
  } catch (error) {
    failed += 1
    console.log(`FAIL ${name}\n     ${String(error.message).split('\n')[0]}`)
  }
}

const label = (name, args) => api.previewOf({ name, args })
const terminal = command => label('terminal', { command })

// Fake credentials for the tests, built from parts so no credential-shaped literal is committed.
const T = {
  pass: 'hunter' + '2secret',
  passSpace: 'hunter' + ' two',
  token: 'abcd1234' + 'efgh5678',
  assignSpace: 'my secret' + ' phrase',
  apiVal: 'mysecret' + 'value123',
  tokScheme: 'tok_abcd' + 'ef123456',
  bearer: 'abc123de' + 'f456ghi789',
  cookie: 'sessionid=abc1' + '23def456; other=zzz9' + '99',
  apiKey: '9f8e7d6c' + '5b4a3210',
  curlUser: 'admin:super' + 'secret99',
  mysqlPw: 'mysecret' + 'pass',
  redisPw: 'redissecret' + '123',
  sshpass: 's3cr3t' + 'pw',
  sshUser: 'user:super' + 'secret@host.example.com',
  urlPass: 'tokuser:' + 'ghp_ABCDEF' + 'GHIJKLMN123456@github.com/x/y.git',
  stripe: 'sk_live_' + '51Habcdef' + '1234567890',
  gh: 'ghp_ABCD' + 'EFGHIJKLMNOPQRSTUVWX' + '1234567890',
  aws: 'AKIA' + 'IOSFODNN7' + 'EXAMPLE',
  ai: 'AIzaSyA' + '1234567890' + 'abcdefghijklmnop',
  jwt: 'eyJhbGci' + 'OiJIUzI1NiJ9' + '.eyJzdWIiOiIxMjM0NTY3ODkwIn0' + '.dozjgNryP4J3jVmNHl0w5NXgL0n3I9PlFUP0THsR8U',
  orKey: 'sk-or-v1-' + '1234567890abcdef' + '1234567890abcdef',
  alpha: 'a'.repeat(32),
  digits: '9'.repeat(40)
}

// [name, command, secret] — every secret must be absent from both the chip label and redactSecrets.
const leaks = [
  ['flag with space', `curl --password ${T.pass} https://api.example.com`, T.pass],
  ['flag with equals', `curl --password=${T.pass} https://api.example.com`, T.pass],
  ['flag quoted double', `curl --password "${T.passSpace}" https://api.example.com`, T.passSpace],
  ['flag quoted single', `curl --password '${T.passSpace}' https://api.example.com`, T.passSpace],
  ['token flag', `mytool --token ${T.token}`, T.token],
  ['quoted assignment with spaces', `PASSWORD="${T.assignSpace}" ./run.sh`, T.assignSpace],
  ['quoted assignment single', `DB_PASSWORD='${T.assignSpace}' ./run.sh`, T.assignSpace],
  ['key: value', `api_key: ${T.apiVal}`, T.apiVal],
  ['Authorization Token scheme', `curl -H "Authorization: Token ${T.tokScheme}" https://x`, T.tokScheme],
  ['Authorization Bearer', `curl -H "Authorization: Bearer ${T.bearer}" https://x`, T.bearer],
  ['Cookie header', `curl -H "Cookie: ${T.cookie}" https://x`, 'abc123def456'],
  ['x-api-key header', `curl -H "x-api-key: ${T.apiKey}" https://x`, T.apiKey],
  ['curl -u user:pass', `curl -u ${T.curlUser} https://x`, 'supersecret99'],
  ['curl --user user:pass', `curl --user ${T.curlUser} https://x`, 'supersecret99'],
  ['mysql -psecret', `mysql -uroot -p${T.mysqlPw} db`, T.mysqlPw],
  ['mysql --password quoted', `mysql --password "${T.passSpace}" -u root`, T.passSpace],
  ['redis-cli -a', `redis-cli -a ${T.redisPw} ping`, T.redisPw],
  ['sshpass quoted', `sshpass -p "${T.passSpace}" ssh host uptime`, T.passSpace],
  ['sshpass bare', `sshpass -p ${T.sshpass} ssh host uptime`, T.sshpass],
  ['ssh user:pass@host', `ssh ${T.sshUser} uptime`, 'supersecret'],
  ['url credentials', `git clone https://${T.urlPass}.git`, T.gh],
  ['stripe live key', `mycli --key ${T.stripe}`, T.stripe],
  ['github token', `gh auth login --with-token ${T.gh}`, T.gh],
  ['aws access key', `export AWS_ACCESS_KEY_ID=${T.aws} && aws s3 ls`, T.aws],
  ['google api key', `echo api_key="${T.ai}" > .env`, T.ai],
  ['jwt', `curl -H "Authentication: ${T.jwt}" https://x`, T.jwt],
  ['key=value in export', `export OPENROUTER_API_KEY=${T.orKey} && python run.py`, T.orKey],
  ['Authorization Digest header', `curl -H "Authorization: Digest username=u, response=${T.apiVal}" https://x`, T.apiVal],
  ['Authorization Bearer short value', 'curl -H "Authorization: Bearer abc" https://x', 'abc'],
  ['32-char all-letter token', `mytool --param ${T.alpha}`, T.alpha],
  ['40-digit token', `mytool --id ${T.digits}`, T.digits],
  ['Authorization quoted Digest params', `curl -H 'Authorization: Digest username="u", response="${T.apiVal}"' https://x`, T.apiVal],
  ['Authorization quoted Token', `curl -H 'Authorization: Token "${T.assignSpace}"' https://x`, T.assignSpace],
  ['Authorization quoted Basic', `curl -H 'Authorization: Basic "${T.apiVal}"' https://x`, T.apiVal],
  ['Authorization quoted Bearer', `curl -H 'Authorization: Bearer "${T.assignSpace}"' https://x`, T.assignSpace],
  ['Authorization escaped quotes in double-quoted shell', `curl -H "Authorization: Digest username=\\"u\\", response=\\"${T.apiVal}\\"" https://x`, T.apiVal],
  ['Cookie quoted value', `curl -H 'Cookie: "${T.apiVal}"' https://x`, T.apiVal],
  ['Cookie in JSON', `{"Cookie": "session=${T.apiVal}"}`, T.apiVal],
  ['sshpass escaped quote', `sshpass -p "my \\"${T.apiVal}\\" pass" ssh host`, T.apiVal],
  ['curl -u without a space', `curl -uadmin:${T.curlUser.split(':')[1]} https://x`, 'supersecret99'],
  ['bare Authorization Digest params', `curl -H Authorization: Digest username="u", response="${T.apiVal}" https://x`, T.apiVal],
  ['bare Authorization Token quoted', `Authorization: Token "${T.assignSpace}"`, T.assignSpace],
  ['bare Authorization Basic quoted', `Authorization: Basic "${T.apiVal}"`, T.apiVal],
  ['bare Authorization Bearer quoted', `Authorization: Bearer "${T.assignSpace}"`, T.assignSpace],
  ['bare Proxy-Authorization Digest params', `Proxy-Authorization: Digest username="u", response="${T.apiVal}"`, T.apiVal],
  ['bare Cookie quoted value', `Cookie: session="${T.apiVal}"; other=xyz`, T.apiVal],
  ['bare Set-Cookie quoted value', `Set-Cookie: session="${T.apiVal}"; HttpOnly`, T.apiVal],
  ['bare x-api-key quoted value', `x-api-key: "${T.assignSpace}"`, T.assignSpace],
  ['bare x-auth-token quoted value', `x-auth-token: "${T.apiVal}"`, T.apiVal]
]

for (const [name, command, secret] of leaks) {
  check(`redact: ${name}`, () => {
    const out = terminal(command)
    assert.ok(!out.includes(secret), `SECRET LEAKED in label: ${out}`)
    assert.ok(!api.redactSecrets(command).includes(secret), 'SECRET LEAKED in redactSecrets')
  })
}

check('masking stops at the header closing quote', () => {
  const single = terminal(`curl -H 'Authorization: Bearer ${T.bearer}' -H 'Accept: application/json' https://x`)
  assert.ok(single.includes('Accept: application/json'), single)
  assert.ok(!single.includes(T.bearer), single)
  const double = terminal(`curl -H "Authorization: Bearer ${T.bearer}" -H "Accept: application/json" https://x`)
  assert.ok(double.includes('Accept: application/json'), double)
  assert.ok(!double.includes(T.bearer), double)
})

// A bare (unquoted) header value may hold quoted segments (Digest params, Token "…"). The mask
// must run to the end of the header — the next -H / --header or the end of the line — not stop
// at the first inner quote, and must leave the following header alone.
check('bare header masks quoted segments to the header boundary', () => {
  const next = api.redactSecrets(`curl -H Authorization: Digest username="u", response="${T.apiVal}" -H Accept: application/json https://x`)
  assert.ok(!next.includes(T.apiVal), next)
  assert.ok(next.includes('-H Accept: application/json'), next)
  const eol = api.redactSecrets(`curl -H Authorization: Token "${T.assignSpace}" https://x`)
  assert.ok(!eol.includes(T.assignSpace), eol)
  assert.ok(eol.startsWith('curl -H Authorization: ***'), eol)
  const cookie = api.redactSecrets(`curl -H Cookie: session="${T.apiVal}"; other=xyz -H Accept: application/json https://x`)
  assert.ok(!cookie.includes(T.apiVal), cookie)
  assert.ok(cookie.includes('-H Accept: application/json'), cookie)
})

// A secret that straddles the 8 KB redaction cap must still be masked: the window runs past the
// cap and the output is clipped afterwards, so no prefix of the token is shown.
check('secret straddling the redaction cap is masked, not cut', () => {
  const token = 'zq8'.repeat(11) // 33 opaque characters, no known key prefix
  const big = `echo ${'x'.repeat(8183)} ${token} tail`
  assert.ok(big.indexOf(token) < 8192 && big.indexOf(token) + token.length > 8192, 'token does not straddle the cap')
  const out = api.redactSecrets(big)
  assert.ok(!out.includes('zq8'), `token prefix leaked at the cap: ${out.slice(-40)}`)
  assert.ok(out.length <= 8194, `length ${out.length}`)
})

check('timer formats seconds, minutes and hours', () => {
  assert.equal(api.secondsText(0), '0s')
  assert.equal(api.secondsText(59), '59s')
  assert.equal(api.secondsText(60), '1m 00s')
  assert.equal(api.secondsText(3599), '59m 59s')
  assert.equal(api.secondsText(3600), '1h 00m')
  assert.equal(api.secondsText(3900), '1h 05m')
})

// Redaction must run on the full argument BEFORE a rule clips, extracts or shortens it: clipping
// first cuts a token at the clip boundary and the cut fragment escapes the patterns.
check('preview rules never clip a raw argument before redaction', () => {
  const s = 'Q7zp2w9xk4mn6vt8Rb3yU5i1O0aS2dF4' // 33 unique opaque characters
  const auth = `curl -H Authorization: Bearer ${s} https://x`
  const leaks = [
    ['search_files clip', { name: 'search_files', args: { pattern: 'a'.repeat(20) + ' ' + s, path: '/tmp' } }],
    ['search_files escaped', { name: 'search_files', args: { pattern: '\\b' + s + '\\b' } }],
    ['web_search clip', { name: 'web_search', args: { query: 'b'.repeat(40) + ' ' + s } }],
    ['delegate_task clip', { name: 'delegate_task', args: { goal: 'c'.repeat(36) + ' ' + s } }],
    ['session_search clip', { name: 'session_search', args: { query: 'd'.repeat(36) + ' ' + s } }],
    ['clarify clip', { name: 'clarify', args: { questions: [{ question: 'e'.repeat(40) + ' ' + s }] } }],
    ['clarify string questions', { name: 'clarify', args: { questions: `[{'question': '${'k'.repeat(40)} ${s}'}]` } }],
    ['computer_use clip', { name: 'computer_use', args: { action: 'program', code: 'f'.repeat(26) + ' ' + s } }],
    ['nested tool_call array', { name: 'tool_call', args: { calls: [{ name: 'terminal', arguments: { command: auth } }] } }],
    ['nested tool_call search', { name: 'tool_call', args: { calls: [{ name: 'search_files', arguments: { pattern: 'g'.repeat(24) + ' ' + s } }] } }],
    ['nested tool_call repr', { name: 'tool_call', args: { calls: `[{'name': 'terminal', 'arguments': {'command': '${auth}'}}]` } }],
    ['nested tool_call goal', { name: 'tool_call', args: { calls: `[{'name': 'delegate_task', 'arguments': {'goal': '${'m'.repeat(24)} ${s}'}}]` } }],
    ['execute_code web_search', { name: 'execute_code', args: { code: `web_search(query="${'h'.repeat(30)} ${s}")\n` } }],
    ['execute_code search_files', { name: 'browser_exec', args: { code: `search_files(pattern="${'i'.repeat(20)} ${s}")\n` } }],
    ['execute_code terminal', { name: 'execute_code', args: { code: `terminal(command='${auth}')\n` } }],
    ['web_extract bad url', { name: 'web_extract', args: { urls: ['not a url ' + 'j'.repeat(22) + s] } }],
    ['context preview', { name: 'unknown_tool', args: {}, context: 'API key: ' + s }]
  ]
  for (const [name, payload] of leaks) {
    const out = api.previewOf(payload)
    // No 2-character piece of the secret may survive: a clip that cuts the token leaves its head
    // or tail behind, and a 3-character fragment is already a leak.
    for (let i = 0; i + 2 <= s.length; i += 1) {
      assert.ok(!out.includes(s.slice(i, i + 2)), `${name} leaked "${s.slice(i, i + 2)}": ${out}`)
    }
  }
  // The nested shapes still name the inner action and keep a usable label.
  assert.equal(api.previewOf({ name: 'tool_call', args: { calls: [{ name: 'terminal', arguments: { command: auth } }] } }), 'terminal: curl -H Authorization: ***')
  assert.ok(api.previewOf({ name: 'search_files', args: { pattern: 'a'.repeat(20) + ' ' + s, path: '/tmp' } }).endsWith('*** in tmp'))
})

// ── Things that must NOT be over-redacted ──────────────────────────────────────────────────
check('keeps ordinary commands', () => {
  assert.equal(terminal('ls -la /home/<user>'), 'ls -la <user>')
  assert.equal(api.redactSecrets('ssh -p 2222 host uptime'), 'ssh -p 2222 host uptime')
})
check('keeps an email address', () => {
  assert.equal(api.redactSecrets('mail me@example.com -s "hi"'), 'mail me@example.com -s "hi"')
})
check('keeps non-path slashes', () => {
  assert.equal(api.previewOf({ name: 'terminal', args: { command: 'git push origin/main' } }), 'git push origin/main')
  const out = api.previewOf({ name: 'terminal', args: { command: 'curl -H "Accept: application/json" https://x' } })
  assert.ok(out.includes('application/json'), out)
})
check('keeps a quoted semicolon intact', () => {
  const out = terminal('python -c "import time; time.sleep(1)"')
  assert.ok(out.includes('import time; time.sleep(1)'), out)
})

// ── Label rules ────────────────────────────────────────────────────────────────────────────
check('terminal drops plumbing, cd and shortens paths', () => {
  assert.equal(
    terminal(
      'cd /c/Users/<user>/Projects/apps/LabPanel && unset MSYSTEM && export eidf && c:/Python314/python.exe -m esphome compile LabPanel.yaml'
    ),
    'python.exe -m esphome compile LabPanel.yaml'
  )
})
check('cd is dropped only when another action follows', () => {
  assert.equal(terminal('cd LabPanel && cd src && pytest -q'), 'pytest -q')
  assert.equal(terminal('cd /c/Users/<user>/Projects/apps/LabPanel'), 'cd LabPanel')
  assert.equal(terminal('cd LabPanel && git status --short'), 'git status --short')
})
check('patch shows file name only', () => {
  assert.equal(label('patch', { path: 'C:/Users/<user>/Projects/apps/LabPanel/LabPanel.yaml' }), 'LabPanel.yaml')
})
check('read_file shows file name and range', () => {
  assert.equal(label('read_file', { path: '~/brain/index.md', offset: 180, limit: 130 }), 'index.md 180–309')
})
check('computer_use gets its action and argument', () => {
  assert.equal(label('computer_use', { action: 'key', keys: 'ctrl+t' }), 'key ctrl+t')
})
check('computer_use program shows first code line', () => {
  assert.equal(
    label('computer_use', { action: 'program', code: 'bind(19404, 460674); shot();' }),
    'program bind 19404, 460674 shot'
  )
})
check('clarify keeps an apostrophe', () => {
  assert.equal(
    label('clarify', { questions: "[{'question': \"What's the target?\", 'choices': ['a']}]" }),
    "What's the target?"
  )
})
check('unknown tool gets no label for a prototype name', () => {
  assert.equal(api.shortName('constructor'), 'constructor')
  assert.equal(api.shortName('toString'), 'toString')
  assert.equal(api.previewOf({ name: 'constructor', args: {} }), '')
})
check('short names', () => {
  assert.equal(api.shortName('execute_code'), 'python')
  assert.equal(api.shortName('cronjob_manage'), 'cron')
  assert.equal(api.shortName('clarify'), 'ask')
})
check('huge command input is capped before redaction', () => {
  const big = `echo ${'a'.repeat(50000)} password=${T.pass}`
  const out = api.redactSecrets(big)
  assert.ok(out.length < 8300, `redacted length ${out.length}`)
})

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
