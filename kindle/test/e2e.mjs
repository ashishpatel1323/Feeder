// End-to-end: the real plugin in real KOReader against Feeder's real sync server code.
//
// 1. Runs Feeder's sync server (web/server/sync2.ts, in-memory store) plus a stand-in Dropbox
//    holding fixtures/test.epub, on this machine.
// 2. A "web" device (Feeder's own encryption, as in web/src/lib/crypto.ts) creates a sync account
//    with a Dropbox sign-in, the book's title, a reading position and a highlight with a note,
//    then makes an "Add a Kindle" pair code (web/src/lib/pairCode.ts derivation).
// 3. KOReader (Linux build, headless in Docker) starts with feeder.koplugin and the driver in
//    test/e2e/feedertest.koplugin: joins with the code, lists and downloads the book, opens it,
//    then changes things and syncs.
// 4. Back here, the web device pulls and checks what the Kindle sent, resolving the Kindle's CFIs
//    with foliate-js (what Feeder's readers use).
//
// Usage: node kindle/test/e2e.mjs ~/Developer/koreader-test/lib/koreader
// Needs Docker (Rancher Desktop) and node 24 (imports the server's TypeScript directly).
import { execFileSync, spawn } from 'node:child_process'
import { createHash, webcrypto as crypto } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handlePair, handleSync2, MemoryStore } from '../../web/server/sync2.ts'

const here = fileURLToPath(new URL('.', import.meta.url))
const koDir = process.argv[2] ?? join(process.env.HOME, 'Developer/koreader-test/lib/koreader')
const epubPath = join(here, 'fixtures/test.epub')
const epub = readFileSync(epubPath)
const cfis = JSON.parse(readFileSync(join(here, 'fixtures/cfis.json'), 'utf8'))
const PORT = 8799

// ---- Feeder crypto (same as web/src/lib/crypto.ts + sync2.ts) --------------------------------
const enc = new TextEncoder()
const b64 = (u) => Buffer.from(u).toString('base64')
const b64url = (u) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const SYNC_CODE = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')
const SECRET = `${b64(crypto.getRandomValues(new Uint8Array(16)))}:${b64(crypto.getRandomValues(new Uint8Array(32)))}`
async function keysOf(aesBytes, hmacBytes) {
  return {
    aes: await crypto.subtle.importKey('raw', aesBytes, { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']),
    hmac: await crypto.subtle.importKey('raw', hmacBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
  }
}
async function encrypt(text, k) {
  const iv = crypto.getRandomValues(new Uint8Array(16))
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, k.aes, enc.encode(text)))
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k.hmac, new Uint8Array([...iv, ...c])))
  return `${b64(iv)}:${b64(mac)}:${b64(c)}`
}
async function decrypt(data, k) {
  const [iv, mac, c] = data.split(':').map((x) => Buffer.from(x, 'base64'))
  if (!(await crypto.subtle.verify('HMAC', k.hmac, mac, new Uint8Array([...iv, ...c])))) throw new Error('bad mac')
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, k.aes, c))
}
const [aesB, hmacB] = SECRET.split(':').map((x) => Buffer.from(x, 'base64'))
const K = await keysOf(aesB, hmacB)
const sign = async (key, t) => new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(t)))
const account = b64url(await sign(K.hmac, `feeder-sync2 account\n${SYNC_CODE}`))
const auth = b64url(await sign(K.hmac, `feeder-sync2 auth\n${SYNC_CODE}`))
const idKey = await crypto.subtle.importKey('raw', await sign(K.hmac, 'feeder-sync2 id'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
const recordId = async (kind, key) => b64url(await sign(idKey, `${kind}\n${key}`))

// ---- Dropbox content hash = the ebook id -----------------------------------------------------
const blocks = []
for (let i = 0; i < epub.length; i += 4 << 20) blocks.push(createHash('sha256').update(epub.subarray(i, i + (4 << 20))).digest())
const BOOK_ID = createHash('sha256').update(Buffer.concat(blocks)).digest('hex')

// ---- Server ------------------------------------------------------------------------------------
const store = new MemoryStore()
let downloads = 0
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)
  const url = new URL(req.url, 'http://x')
  const send = (status, obj, type = 'application/json') => {
    res.writeHead(status, { 'content-type': type })
    res.end(typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj))
  }
  if (url.pathname === '/api/v2/sync' || url.pathname === '/api/v2/pair') {
    const r = new Request(`http://x${url.pathname}`, { method: req.method, body: req.method === 'POST' ? body : undefined })
    const out = url.pathname === '/api/v2/sync' ? await handleSync2(r, {}, store) : await handlePair(r, {}, store)
    return send(out.status, await out.text())
  }
  if (url.pathname === '/oauth2/token') {
    const p = new URLSearchParams(body.toString())
    if (p.get('refresh_token') !== 'test-refresh' || p.get('client_id') !== 'test-app') return send(400, { error: 'invalid_grant' })
    return send(200, { access_token: 'test-access', expires_in: 14400 })
  }
  if (req.headers.authorization !== 'Bearer test-access') return send(401, { error: 'no token' })
  if (url.pathname === '/2/files/list_folder') {
    const args = JSON.parse(body.toString())
    if (args.path !== '/Ebooks') return send(409, { error_summary: 'path/not_found/' })
    return send(200, {
      has_more: false,
      cursor: 'c',
      entries: [
        { '.tag': 'folder', name: 'sub', path_display: '/Ebooks/sub' },
        { '.tag': 'file', name: 'test.epub', path_display: '/Ebooks/test.epub', size: epub.length, content_hash: BOOK_ID, server_modified: '2026-12-01T00:00:00Z' },
      ],
    })
  }
  if (url.pathname === '/2/files/download') {
    const arg = JSON.parse(req.headers['dropbox-api-arg'])
    if (arg.path !== '/Ebooks/test.epub') return send(409, { error_summary: 'path/not_found/' })
    downloads++
    return send(200, epub, 'application/octet-stream')
  }
  send(404, { error: 'unknown ' + url.pathname })
})
await new Promise((r) => server.listen(PORT, '0.0.0.0', r))

async function syncCall(records, cursor = 0) {
  const r = await handleSync2(new Request('http://x/api/v2/sync', { method: 'POST', body: JSON.stringify({ account, auth, since: cursor, push: records }) }), {}, store)
  if (r.status !== 200) throw new Error(`sync ${r.status} ${await r.text()}`)
  return r.json()
}
async function rec(kind, key, v, ts = Date.now()) {
  return { id: await recordId(kind, key), ts, data: await encrypt(JSON.stringify({ k: kind, key, v }), K) }
}

// ---- The web device seeds the account ----------------------------------------------------------
const posPoint = cfis.find((c) => c.kind === 'point' && c.spine === 3 && c.expect.length > 10)
const hlRange = cfis.filter((c) => c.kind === 'range' && c.spine === 2)[1]
const HL_ID = crypto.randomUUID()
const HL_NOTE = 'from web'
const seedTs = Date.now() - 60_000
await syncCall([
  await rec('dropbox', 'main', { appKey: 'test-app', refreshToken: 'test-refresh', name: 'Tester', email: 'tester@example.invalid' }, seedTs),
  await rec('bookmeta', `ebook:${BOOK_ID}`, { t: 'The Test Book', a: 'A. Writer' }, seedTs),
  await rec('bookpos', BOOK_ID, { cfi: posPoint.cfi, f: 0.4, dv: 'web-device', dn: 'Mac' }, seedTs),
  await rec(
    'highlight',
    HL_ID,
    {
      item: `ebook:\n${BOOK_ID}`, title: 'The Test Book', link: '', feed: '', image: '', text: hlRange.text, start: 0, prefix: '',
      color: 'green', note: HL_NOTE, createdAt: seedTs, cfi: hlRange.cfi, sketch: 'keep-me',
    },
    seedTs,
  ),
])
// "Add a Kindle"
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const code = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => ALPHABET[b % 32]).join('')
const sha = (t) => createHash('sha256').update(t).digest()
const pairK = await keysOf(sha(`feeder-pair aes\n${code}`).subarray(0, 16), sha(`feeder-pair mac\n${code}`))
const link = `https://feederapp.nononsenseapps.com/sync/join?sync_code=${SYNC_CODE}&key=${encodeURIComponent(SECRET)}`
const put = await handlePair(
  new Request('http://x/api/v2/pair', { method: 'POST', body: JSON.stringify({ op: 'put', account, auth, id: b64url(sha(`feeder-pair id\n${code}`)), data: await encrypt(link, pairK) }) }),
  {},
  store,
)
if (put.status !== 200) throw new Error('pair put ' + put.status)

// ---- KOReader ----------------------------------------------------------------------------------
// A new folder each run: Docker's file sharing can show a deleted and re-made folder as stale
const work = mkdtempSync(join(tmpdir(), 'feeder-e2e-'))
mkdirSync(join(work, 'e2e'), { recursive: true })
mkdirSync(join(work, 'home'), { recursive: true })
const host = 'http://host.docker.internal:' + PORT
const formatted = code.replace(/(.{4})(?=.)/g, '$1-').toLowerCase() // typed loosely, as a person might
writeFileSync(join(work, 'e2e/code.txt'), JSON.stringify({ code: formatted, server: host, pos_cfi: posPoint.cfi, hl_note: HL_NOTE }))
const kindleDir = join(here, '..')
async function runKOReader() {
  rmSync(join(work, 'e2e/result.json'), { force: true })
const dockerExit = await new Promise((resolve) => spawn(
  'docker',
  [
    'run', '--rm', '-e', 'SDL_VIDEO_DRIVER=dummy', '-e', 'HOME=/home/ko', '-e', 'KO_MULTIUSER=1', '-e', `FEEDER_TEST_DROPBOX=${host}`, '-e', `FEEDER_CRYPTO_FALLBACK=${process.env.FEEDER_CRYPTO_FALLBACK ?? ''}`,
    '-v', `${koDir}:/ko`, '-v', `${join(work, 'e2e')}:/e2e`, '-v', `${join(work, 'home')}:/home/ko`,
    '-v', `${join(kindleDir, 'feeder.koplugin')}:/ko/plugins/feeder.koplugin:ro`,
    '-v', `${join(kindleDir, 'test/e2e/feedertest.koplugin')}:/ko/plugins/feedertest.koplugin:ro`,
    '-w', '/ko', 'debian:bookworm-slim', 'sh', '-c', 'mkdir -p /home/ko/books /home/ko/.config/koreader/cache; timeout 180 ./reader.lua /home/ko/books >/e2e/koreader.log 2>&1; true',
  ],
  { stdio: 'inherit', env: { ...process.env, PATH: `${process.env.HOME}/.rd/bin:${process.env.PATH}` } },
).on('exit', resolve))
if (dockerExit !== 0) throw new Error('docker failed')
  let result
try {
  result = JSON.parse(readFileSync(join(work, 'e2e/result.json'), 'utf8'))
} catch {
  console.log(readFileSync(join(work, 'e2e/koreader.log'), 'utf8').split('\n').slice(-60).join('\n'))
  throw new Error('KOReader wrote no result')
}
for (const l of result.log) console.log('  kindle:', l)
  return result
}
const result = await runKOReader()
const R = result.report

// ---- Checks ------------------------------------------------------------------------------------
const { JSDOM } = createRequire(new URL('../../web/package.json', import.meta.url))('jsdom')
const { window } = new JSDOM('')
globalThis.NodeFilter = window.NodeFilter
const CFI = await import('../../web/src/vendor/foliate-js/epubcfi.js')
const unzip = (p) => execFileSync('unzip', ['-p', epubPath, p], { encoding: 'utf8' })
const parseX = (s) => new window.DOMParser().parseFromString(s, 'application/xhtml+xml')
const opfPath = parseX(unzip('META-INF/container.xml')).getElementsByTagName('rootfile')[0].getAttribute('full-path')
const opf = parseX(unzip(opfPath))
const manifest = new Map([...opf.getElementsByTagName('item')].map((i) => [i.getAttribute('id'), decodeURIComponent(i.getAttribute('href'))]))
const spine = [...opf.getElementsByTagName('itemref')].map((r) => opfPath.replace(/[^/]*$/, '') + manifest.get(r.getAttribute('idref')))
/** The text foliate-js finds at a CFI (what Feeder's readers would show there). */
function textAt(cfi, len = 40) {
  const parts = CFI.parse(cfi)
  const index = CFI.fake.toIndex((parts.parent ?? parts).shift())
  const doc = parseX(unzip(spine[index]))
  const range = CFI.toRange(doc, parts)
  if (!range.collapsed) return range.toString()
  const r = doc.createRange()
  r.setStart(range.startContainer, range.startOffset)
  r.setEndAfter(doc.body.lastChild)
  return r.toString().slice(0, len)
}
const squash = (s) => (s ?? '').replace(/\s+/g, '')

const pulled = await syncCall([])
const records = new Map()
for (const r of pulled.changes) {
  const p = JSON.parse(await decrypt(r.data, K))
  records.set(`${p.k}\n${p.key}`, { ts: r.ts, v: p.v })
}
const checks = []
const check = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail })

check('KOReader driver finished', result.ok, result.why)
check('book list shows the title from Feeder', R.book_list?.includes('The Test Book') && R.book_list.includes('A. Writer'), R.book_list)
check('book list shows the percent read', R.book_pct === '40%', R.book_pct)
check('downloaded from Dropbox once', downloads === 1, `downloads=${downloads}`)
check('book id is the Dropbox content hash', R.book_id === BOOK_ID, R.book_id)
check('jumped to the web position', R.jump_page === R.target_page, `page ${R.jump_page} vs ${R.target_page}`)
check('web highlight shown with its note', R.web_hl && squash(R.web_hl.text) === squash(hlRange.text) && R.web_hl.color === 'green', JSON.stringify(R.web_hl))
const pos = records.get(`bookpos\n${BOOK_ID}`)
check('Kindle sent its position', pos && pos.v.dv === R.device_id && pos.ts > seedTs, JSON.stringify(pos?.v))
check('position CFI is the one KOReader computed', pos?.v.cfi === R.page20_cfi, `${pos?.v.cfi} vs ${R.page20_cfi}`)
if (pos?.v.cfi) {
  const t = textAt(pos.v.cfi)
  check('position CFI points at the same text in foliate-js', squash(t).startsWith(squash(R.page20_text).slice(0, 12)), `foliate "${t.slice(0, 30)}" kindle "${R.page20_text}"`)
}
check('position has a fraction and device name', pos && pos.v.f > 0 && pos.v.f < 1 && typeof pos.v.dn === 'string', `f=${pos?.v.f} dn=${pos?.v.dn}`)
const webHl = records.get(`highlight\n${HL_ID}`)
check('color change on Kindle reached Feeder (cyan → blue)', webHl?.v.color === 'blue' && webHl.ts > seedTs, JSON.stringify(webHl?.v.color))
check('Kindle edit kept Feeder-only fields and note', webHl?.v.sketch === 'keep-me' && webHl.v.note === HL_NOTE && webHl.v.cfi === hlRange.cfi, JSON.stringify(webHl?.v))
const kindleHls = [...records].filter(([k, r]) => k.startsWith('highlight\n') && r.v.note === 'from kindle')
check('new Kindle highlight reached Feeder', kindleHls.length === 1, `${kindleHls.length}`)
if (kindleHls.length === 1) {
  const v = kindleHls[0][1].v
  check('new highlight: item, text, color', v.item === `ebook:\n${BOOK_ID}` && squash(v.text) === squash(R.kindle_hl.text) && v.color === 'pink', JSON.stringify({ item: v.item, text: v.text, color: v.color }))
  check('new highlight CFI covers the same text in foliate-js', v.cfi && squash(textAt(v.cfi)) === squash(v.text), `${v.cfi} → "${v.cfi && textAt(v.cfi)}"`)
}
const shelf = records.get(`shelf\nebook:${BOOK_ID}@${R.device_id}`)
check('Kindle says the book is on its shelf', shelf && shelf.v.t === 'The Test Book' && shelf.v.d === 1, JSON.stringify(shelf?.v))
const pairAgain = await handlePair(new Request('http://x/api/v2/pair', { method: 'POST', body: JSON.stringify({ op: 'take', id: b64url(sha(`feeder-pair id\n${code}`)) }) }), {}, store)
check('pair code was used up', pairAgain.status === 404)

// ---- Round two: the web moves on, edits the Kindle's note and deletes its own highlight ---------
const pos2 = cfis.filter((c) => c.kind === 'point' && c.expect.length > 10).at(-30)
const kindleHl = kindleHls[0]
const kindleKey = kindleHl?.[0].split('\n')[1]
await syncCall([
  await rec('bookpos', BOOK_ID, { cfi: pos2.cfi, f: 0.7, dv: 'web-device', dn: 'Mac' }),
  await rec('highlight', HL_ID, { deleted: true }),
  ...(kindleHl ? [await rec('highlight', kindleKey, { ...kindleHl[1].v, note: 'edited on web', color: 'yellow' })] : []),
])
writeFileSync(join(work, 'e2e/code.txt'), JSON.stringify({ phase: 2, server: host, pos_cfi: pos2.cfi }))
const result2 = await runKOReader()
const R2 = result2.report
R2.notes = Array.isArray(R2.notes) ? R2.notes : Object.values(R2.notes ?? {}) // empty Lua tables come as {}
check('round 2: KOReader driver finished', result2.ok, result2.why)
check('round 2: jumped to the newer web position', R2.jump_page === R2.target_page && R2.jump_page !== R.jump_page, `page ${R2.jump_page} vs ${R2.target_page}`)
check('round 2 (Kindle lost its sidecar, like a crash before saving): web deletion removed the highlight on Kindle', R2.notes && !R2.notes.includes(HL_NOTE), JSON.stringify(R2.notes))
check('round 2: web note edit shown on Kindle', R2.notes && R2.notes.includes('edited on web') && R2.notes.length === 1, JSON.stringify(R2.notes))
const after2 = new Map()
for (const r of (await syncCall([])).changes) {
  const p = JSON.parse(await decrypt(r.data, K))
  after2.set(`${p.k}\n${p.key}`, p.v)
}
check('round 2: Kindle did not resurrect the deleted highlight', after2.get(`highlight\n${HL_ID}`)?.deleted === true, JSON.stringify(after2.get(`highlight\n${HL_ID}`)))
check('round 2: web edit kept (not overwritten by Kindle)', after2.get(`highlight\n${kindleKey}`)?.note === 'edited on web', JSON.stringify(after2.get(`highlight\n${kindleKey}`)?.note))

server.close()
let failed = 0
for (const c of checks) {
  console.log(`${c.ok ? '✓' : '✗'} ${c.name}${c.ok ? '' : `  (${c.detail})`}`)
  if (!c.ok) failed++
}
console.log(failed ? `${failed} of ${checks.length} checks failed` : `all ${checks.length} checks passed`)
process.exit(failed ? 1 : 0)
