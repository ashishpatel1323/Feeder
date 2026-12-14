/**
 * Create ZIM from URL (Mac app): crawls a website with zimit in Docker on this Mac and turns it
 * into a .zim, the same way ~/Zimit/crawl-site.sh does, so no separate script is needed.
 * The page (ZimPage.tsx) starts a job, follows its progress, then imports the finished file
 * from /api/zimit/file/<id>/<name>.zim into its ZIM library. A copy stays in ~/Zimit/library.
 */
import { spawn, execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { access, mkdir, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

export const ZIMIT_IMAGE = 'ghcr.io/openzim/zimit:3.1.3'
const LIBRARY = join(homedir(), 'Zimit', 'library')
const LOGS = join(homedir(), 'Zimit', 'feeder-logs')
/** The saved browser sign-in that crawl-site.sh uses for sites behind a login. */
const PROFILE_DIR = join(homedir(), 'Zimit', 'hubworkbenchplugins', 'profiles')

export type ZimitState = 'starting' | 'crawling' | 'building' | 'saving' | 'done' | 'failed' | 'cancelled'

export interface ZimitJob {
  id: string
  url: string
  title: string
  state: ZimitState
  crawled: number
  total: number
  failed: number
  message: string
  /** The finished file's name and size. */
  file?: string
  size?: number
  startedAt: number
  /** The page has taken the file into its library. */
  taken?: boolean
}

interface Running extends ZimitJob {
  signIn?: boolean
  container: string
  volume: string
  path?: string
  log: string[]
}

const jobs = new Map<string, Running>()

const DOCKERS = [join(homedir(), '.rd', 'bin', 'docker'), '/usr/local/bin/docker', '/opt/homebrew/bin/docker', '/Applications/Docker.app/Contents/Resources/bin/docker']

let dockerBin: string | null | undefined
async function findDocker(): Promise<string | null> {
  if (dockerBin) return dockerBin
  for (const d of DOCKERS) {
    if (await access(d).then(() => true, () => false)) return (dockerBin = d)
  }
  return null
}

/** Rancher Desktop and Docker Desktop put their helpers next to docker; the Mac app's PATH is short. */
function dockerEnv(bin: string) {
  const dir = bin.slice(0, bin.lastIndexOf('/'))
  return { ...process.env, PATH: [dir, '/usr/local/bin', '/opt/homebrew/bin', process.env.PATH ?? '/usr/bin:/bin'].join(':') }
}

function docker(bin: string, args: string[], timeout = 60_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { env: dockerEnv(bin), timeout, maxBuffer: 4 << 20 }, (err, out, errOut) => {
      if (err) reject(new Error((errOut || err.message).trim().split('\n').slice(-2).join(' ')))
      else resolve(out)
    })
  })
}

const running = (bin: string) => docker(bin, ['info', '--format', '{{.ServerVersion}}'], 15_000).then(() => true, () => false)

/** Starts Rancher Desktop (or Docker Desktop) when Docker isn't running, and waits for it. */
async function ensureDocker(bin: string, onWait: (m: string) => void): Promise<void> {
  if (await running(bin)) return
  const app = bin.includes('/.rd/') ? 'Rancher Desktop' : 'Docker'
  onWait(`Starting ${app}…`)
  await new Promise<void>((resolve) => execFile('open', ['-a', app], () => resolve()))
  const until = Date.now() + 180_000
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 3000))
    if (await running(bin)) return
  }
  throw new Error(`${app} did not start. Open it, then try again.`)
}

export async function zimitStatus() {
  const bin = await findDocker()
  const hasProfile = await access(join(PROFILE_DIR, 'profile.tar.gz')).then(() => true, () => false)
  return { available: !!bin, docker: bin, running: bin ? await running(bin) : false, hasProfile, library: LIBRARY }
}

/** A short file-safe name from the address, like docs_example_com. */
export function zimName(url: URL): string {
  const path = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean).slice(0, 2).join('_')
  return [url.hostname.replace(/^www\./, ''), path]
    .filter(Boolean)
    .join('_')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60) || 'site'
}

export interface ZimitRequest {
  url: string
  title?: string
  /** host: the whole site; prefix: only pages under this address. */
  scope?: 'host' | 'prefix'
  pageLimit?: number
  /** Use the saved browser sign-in (for sites behind a login). */
  signIn?: boolean
}

function publicJob(j: Running): ZimitJob {
  const { container: _c, volume: _v, path: _p, log: _l, signIn: _s, ...rest } = j
  return rest
}

export async function startZimit(req: ZimitRequest): Promise<ZimitJob> {
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(req.url.trim()) ? req.url.trim() : `https://${req.url.trim()}`)
  } catch {
    throw new Error('That is not a web address')
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Use an http or https address')
  const bin = await findDocker()
  if (!bin) throw new Error('Docker is not installed on this Mac. Install Rancher Desktop or Docker Desktop.')
  const name = zimName(url)
  const id = `${name}-${Date.now().toString(36)}`
  const title = (req.title?.trim() || url.hostname.replace(/^www\./, '')).slice(0, 30)
  const job: Running = {
    id,
    url: url.href,
    title,
    state: 'starting',
    crawled: 0,
    total: 0,
    failed: 0,
    message: 'Starting…',
    startedAt: Date.now(),
    signIn: !!req.signIn,
    container: `feeder-zimit-${id}`,
    volume: `feeder-zimit-${id}`,
    log: [],
  }
  jobs.set(id, job)
  void run(bin, job, name, req).catch((e) => {
    if (job.state === 'cancelled') return
    job.state = 'failed'
    job.message = (e as Error).message ?? String(e)
  })
  return publicJob(job)
}

async function run(bin: string, job: Running, name: string, req: ZimitRequest) {
  await ensureDocker(bin, (m) => (job.message = m))
  if (job.state === 'cancelled') return
  const images = await docker(bin, ['images', '-q', ZIMIT_IMAGE])
  job.message = images.trim() ? 'Opening the site…' : 'Downloading zimit (2.7 GB, only the first time)…'
  await docker(bin, ['volume', 'create', job.volume])
  const profile = req.signIn && (await access(join(PROFILE_DIR, 'profile.tar.gz')).then(() => true, () => false))
  const limit = Math.max(0, Math.floor(Number(req.pageLimit) || 0))
  const args = [
    'run',
    '--name',
    job.container,
    '--shm-size=1gb',
    '-v',
    `${job.volume}:/output`,
    ...(profile ? ['-v', `${PROFILE_DIR}:/profiles:ro`] : []),
    ZIMIT_IMAGE,
    'zimit',
    '--seeds',
    job.url,
    '--name',
    name,
    '--title',
    job.title,
    '--scopeType',
    req.scope === 'prefix' ? 'prefix' : 'host',
    '--scopeExcludeRx',
    '.*(logout|signout|sign-out).*',
    '--workers',
    '2',
    '--diskUtilization',
    '0',
    '--pageLimit',
    String(limit),
    ...(profile ? ['--profile', '/profiles/profile.tar.gz'] : []),
  ]
  await mkdir(LOGS, { recursive: true })
  const logFile = join(LOGS, `${job.id}.log`)
  const { createWriteStream } = await import('node:fs')
  const logOut = createWriteStream(logFile)
  const code = await new Promise<number | null>((resolve) => {
    const child = spawn(bin, args, { env: dockerEnv(bin) })
    let rest = ''
    const onData = (b: Buffer) => {
      logOut.write(b)
      rest += b.toString('utf8')
      const lines = rest.split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) readLine(job, line)
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', (e) => {
      job.log.push(e.message)
      resolve(null)
    })
    child.on('close', resolve)
  })
  logOut.end()
  try {
    if ((job.state as ZimitState) === 'cancelled') return
    if (code !== 0) throw new Error(failure(job, code))
    // A site behind a login sends the crawler to its sign-in page: don't make a ZIM of that page
    const away = redirectedTo(job)
    if (away && job.crawled <= 1) throw new Error(failure(job, code))
    job.state = 'saving'
    job.message = 'Saving the ZIM file…'
    const tmp = await mkdtemp(join(tmpdir(), 'feeder-zimit-'))
    try {
      await docker(bin, ['cp', `${job.container}:/output/.`, tmp], 600_000)
      const zim = (await readdir(tmp)).find((f) => f.endsWith('.zim'))
      if (!zim) throw new Error(failure(job, code))
      await mkdir(LIBRARY, { recursive: true })
      let dest = join(LIBRARY, zim)
      // Don't overwrite an older crawl of the same site from the same month
      if (await access(dest).then(() => true, () => false)) dest = join(LIBRARY, zim.replace(/\.zim$/, `_${new Date().toISOString().slice(8, 10)}${Date.now().toString(36).slice(-3)}.zim`))
      await rename(join(tmp, zim), dest).catch(async () => {
        const { copyFile } = await import('node:fs/promises')
        await copyFile(join(tmp, zim), dest)
      })
      job.path = dest
      job.file = dest.split('/').pop()
      job.size = (await stat(dest)).size
      job.state = 'done'
      job.message = `${job.crawled.toLocaleString()} pages`
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  } finally {
    await docker(bin, ['rm', '-f', job.container]).catch(() => undefined)
    await docker(bin, ['volume', 'rm', '-f', job.volume]).catch(() => undefined)
  }
}

/** Where the first page sent the crawler, when it left the site (a sign-in page, another host). */
function redirectedTo(job: Running): string | null {
  for (const l of job.log) {
    if (!/redirected out of scope/.test(l)) continue
    const m = /"newUrl":"([^"]+)"/.exec(l)
    return m ? m[1] : 'another site'
  }
  return null
}

const looksLikeSignIn = (url: string) => /sso|login|signin|sign-in|auth|oauth|saml|microsoftonline|okta|accounts\./i.test(url)

function failure(job: Running, code: number | null): string {
  const away = redirectedTo(job)
  if (job.crawled <= 1 && away) {
    if (looksLikeSignIn(away))
      return job.signIn
        ? 'The site still asked for sign-in, so your saved sign-in has expired. Create it again with "Sign in first".'
        : 'This site needs you to sign in. Create it again with "Sign in first".'
    let host = away
    try {
      host = new URL(away).host
    } catch {
      // keep it as it is
    }
    return `The site sent the crawler to ${host}. Try that address instead.`
  }
  if (job.crawled === 0) return `Nothing could be crawled from ${job.url}. ${lastError(job)}`.trim()
  return `zimit stopped (${code ?? 'error'}). ${lastError(job)}`.trim()
}

const lastError = (job: Running) => job.log.filter((l) => /error|fatal|exception/i.test(l)).slice(-1)[0]?.slice(0, 300) ?? ''

function readLine(job: Running, line: string) {
  if (!line.trim()) return
  job.log.push(line)
  if (job.log.length > 200) job.log.splice(0, job.log.length - 200)
  if (job.state === 'cancelled') return
  if (line.startsWith('{')) {
    try {
      const j = JSON.parse(line) as { context?: string; message?: string; details?: { crawled?: number; total?: number; failed?: number } }
      if (j.context === 'crawlStatus' && j.details) {
        job.state = 'crawling'
        job.crawled = j.details.crawled ?? job.crawled
        job.total = j.details.total ?? job.total
        job.failed = j.details.failed ?? job.failed
        job.message = `${job.crawled.toLocaleString()} of ${job.total.toLocaleString()} pages`
      } else if (job.state === 'starting' && j.message) {
        job.message = 'Opening the site…'
      }
    } catch {
      // Not JSON after all
    }
    return
  }
  if (/warc2zim/.test(line) && job.state !== 'building') {
    job.state = 'building'
    job.message = `Building the ZIM from ${job.crawled.toLocaleString()} pages…`
  }
}

export async function cancelZimit(id: string) {
  const job = jobs.get(id)
  if (!job) return
  if (job.state === 'done' || job.state === 'failed') {
    jobs.delete(id)
    return
  }
  job.state = 'cancelled'
  job.message = 'Cancelled'
  const bin = await findDocker()
  if (bin) await docker(bin, ['rm', '-f', job.container]).catch(() => undefined)
  jobs.delete(id)
}

/** /api/zimit/status|jobs|start|cancel/<id>|taken/<id>|file/<id>/<name>. Only this app's own page may call it. */
export async function zimitApi(req: IncomingMessage, res: ServerResponse, origin: string) {
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const sameOrigin = req.headers.origin === origin || (!req.headers.origin && req.headers['sec-fetch-site'] === 'same-origin')
  const path = new URL(req.url ?? '/', 'http://x').pathname
  const [, , , action, id] = path.split('/')
  // The finished file is fetched like any download (no custom header), but still only by this page
  if (!sameOrigin || (req.headers['x-feeder-app'] !== '1' && action !== 'file')) return send(403, { error: 'Forbidden' })
  try {
    if (action === 'status' && req.method === 'GET') return send(200, await zimitStatus())
    if (action === 'jobs' && req.method === 'GET') return send(200, [...jobs.values()].map(publicJob))
    if (action === 'login' && req.method === 'GET') return send(200, loginStatus())
    if (action === 'file' && req.method === 'GET') {
      const job = jobs.get(id ?? '')
      if (!job?.path) return send(404, { error: 'Not found' })
      const info = await stat(job.path)
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(info.size), 'cache-control': 'no-store' })
      return void createReadStream(job.path).pipe(res)
    }
    if (req.method !== 'POST') return send(405, { error: 'Use POST' })
    if (action === 'cancel') {
      await cancelZimit(id ?? '')
      return send(200, { ok: true })
    }
    if (action === 'login') {
      if (id === 'save') return send(200, await saveLogin())
      if (id === 'cancel') {
        await cancelLogin()
        return send(200, { ok: true })
      }
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { url?: string }
      if (!body.url) return send(400, { error: 'No address' })
      return send(200, await startLogin(body.url))
    }
    if (action === 'taken') {
      jobs.delete(id ?? '')
      return send(200, { ok: true })
    }
    if (action === 'start' && String(req.headers['content-type']).startsWith('application/json')) {
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as ZimitRequest
      if (typeof body.url !== 'string' || !body.url.trim()) return send(400, { error: 'No address' })
      return send(200, await startZimit(body))
    }
    return send(404, { error: 'Not found' })
  } catch (e) {
    return send(400, { error: (e as Error).message ?? String(e) })
  }
}

// ---------------------------------------------------------------------------------------------
// Sign in first: zimit's create-login-profile runs a browser in Docker that you sign in to (at
// http://localhost:9223, which shows it over VNC on port 6080: both ports are fixed by the image).
// Saving the sign-in keeps its cookies as PROFILE_DIR/profile.tar.gz for the crawls.

const LOGIN = 'feeder-zimit-login'
let login: { url: string; state: 'starting' | 'open' | 'saving' | 'saved' | 'failed'; message: string } | null = null

export function loginStatus() {
  return login
}

export async function startLogin(rawUrl: string) {
  const url = new URL(/^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`)
  const bin = await findDocker()
  if (!bin) throw new Error('Docker is not installed on this Mac')
  login = { url: url.href, state: 'starting', message: 'Starting a browser to sign in…' }
  const me = login
  void (async () => {
    await ensureDocker(bin, (m) => (me.message = m))
    await docker(bin, ['rm', '-f', LOGIN]).catch(() => undefined)
    // Only one sign-in browser can use these ports: stop older ones (crawl-site.sh's login.sh too)
    await docker(bin, ['rm', '-f', 'zimit-login']).catch(() => undefined)
    await docker(bin, ['run', '-d', '--name', LOGIN, '-p', '6080:6080', '-p', '9223:9223', ZIMIT_IMAGE, 'create-login-profile', '--url', url.href, '--filename', '/crawls/profiles/profile.tar.gz'])
    const until = Date.now() + 120_000
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 1500))
      const ok = await fetch('http://localhost:9223/').then((r) => r.ok, () => false)
      if (ok) {
        await new Promise((r) => setTimeout(r, 1500))
        execFile('open', ['http://localhost:9223/'])
        me.state = 'open'
        me.message = 'Sign in in the browser window that opened, then come back and click Done.'
        return
      }
    }
    throw new Error('The sign-in browser did not start')
  })().catch((e) => {
    me.state = 'failed'
    me.message = (e as Error).message ?? String(e)
  })
  return login
}

/** Done signing in: save the browser's sign-in as the profile the crawls use. */
export async function saveLogin() {
  const bin = await findDocker()
  if (!bin || !login) throw new Error('No sign-in is open')
  login.state = 'saving'
  login.message = 'Saving your sign-in…'
  // The page's own "Create Profile" button does the same; it's fine if it was already used
  await fetch('http://localhost:9223/createProfileJS', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => undefined)
  const until = Date.now() + 120_000
  while (Date.now() < until) {
    const state = await docker(bin, ['inspect', '-f', '{{.State.Running}}', LOGIN]).catch(() => 'false')
    if (state.trim() !== 'true') break
    await new Promise((r) => setTimeout(r, 1500))
  }
  const tmp = await mkdtemp(join(tmpdir(), 'feeder-zimit-login-'))
  try {
    await docker(bin, ['cp', `${LOGIN}:/crawls/profiles/profile.tar.gz`, join(tmp, 'profile.tar.gz')], 120_000)
    const size = (await stat(join(tmp, 'profile.tar.gz'))).size
    if (size < 1000) throw new Error('The sign-in was not saved')
    await mkdir(PROFILE_DIR, { recursive: true })
    const dest = join(PROFILE_DIR, 'profile.tar.gz')
    // Keep the previous sign-in, just in case
    if (await access(dest).then(() => true, () => false)) await rename(dest, join(PROFILE_DIR, 'profile.previous.tar.gz')).catch(() => undefined)
    const { copyFile } = await import('node:fs/promises')
    await copyFile(join(tmp, 'profile.tar.gz'), dest)
    login.state = 'saved'
    login.message = 'Signed in'
  } catch (e) {
    login.state = 'failed'
    login.message = `Could not save the sign-in: ${(e as Error).message}`
    throw new Error(login.message)
  } finally {
    await rm(tmp, { recursive: true, force: true })
    await docker(bin, ['rm', '-f', LOGIN]).catch(() => undefined)
  }
  return login
}

export async function cancelLogin() {
  login = null
  const bin = await findDocker()
  if (bin) await docker(bin, ['rm', '-f', LOGIN]).catch(() => undefined)
}

/** On quit: stop crawls that are still running, so no container is left behind. */
export function stopZimit() {
  if (!dockerBin) return
  if (login) spawn(dockerBin, ['rm', '-f', LOGIN], { env: dockerEnv(dockerBin), detached: true, stdio: 'ignore' }).unref()
  for (const job of jobs.values()) {
    if (job.state === 'done' || job.state === 'failed') continue
    spawn(dockerBin, ['rm', '-f', job.container], { env: dockerEnv(dockerBin), detached: true, stdio: 'ignore' }).unref()
  }
}
