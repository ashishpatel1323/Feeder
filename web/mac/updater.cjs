// Mac app updates from GitHub Releases (Settings > Version).
//
// scripts/give-me-mac-app.sh publishes each build as a release tagged mac-<sha> with the asset
// Feeder-mac-arm64-<sha>.zip, titled "Feeder <yy.mm.dd[.N]> · <sha> · Mac" and never marked Latest
// (the phone app reads /releases/latest for its APK), and points latest-mac.json on the fixed
// mac-latest release at it. This file finds the newest of those, downloads
// it in the background and swaps it in when Feeder quits, or right away with "Restart to update".
//
// The app is only ad-hoc signed, so Squirrel.Mac (electron autoUpdater) can't be used: it insists
// on a Developer ID. Instead the zip is checked against GitHub's SHA-256 digest, unpacked with
// ditto, checked with codesign, and moved over the running bundle by a small shell script once the
// app has exited. Files downloaded by the app itself get no quarantine flag, so Gatekeeper doesn't stop it.
const { app } = require('electron')
const { execFile, spawn } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const REPO = 'ashishpatel1323/Feeder'
const ASSET = /^Feeder-mac-arm64-[0-9a-f]{7,40}\.zip$/
const VERSION = /\b(\d{2}\.\d{2}\.\d{2}(?:\.\d+)?)\b/
const FIRST_CHECK_MS = 30 * 1000
const CHECK_EVERY_MS = 6 * 3600 * 1000

/** "26.12.03.2" → [26, 12, 3, 2]; a day's first build counts as .1. */
function parts(version) {
  const p = version.split('.').map(Number)
  if (p.length === 3) p.push(1)
  return p
}

/** True when version a is newer than b. */
function isNewer(a, b) {
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return (x[i] || 0) > (y[i] || 0)
  return false
}

function run(cmd, args) {
  return new Promise((resolve, reject) =>
    execFile(cmd, args, { maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error(String(stderr || err.message).trim().split('\n').pop())) : resolve(stdout),
    ),
  )
}

/** The running build's version and commit, written into the bundle by vite (web/version.json). */
function currentBuild() {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'web', 'version.json'), 'utf8'))
    if (v.version && v.sha) return { version: String(v.version), sha: String(v.sha) }
  } catch {
    // Not bundled yet
  }
  return null
}

/** /Users/x/Applications/Feeder.app, from …/Feeder.app/Contents/MacOS/Feeder. */
function bundlePath() {
  const p = path.resolve(process.execPath, '..', '..', '..')
  return p.endsWith('.app') ? p : null
}

function createUpdater() {
  const current = currentBuild()
  const dir = path.join(app.getPath('userData'), 'update')
  /** status: dev | idle | checking | current | downloading | ready | error */
  const state = { status: 'idle', current, latest: null, progress: 0, error: null, checkedAt: 0 }
  let busy = null
  let readyApp = null
  let installing = false

  if (!app.isPackaged || !current || !bundlePath()) state.status = 'dev'

  /**
   * The newest Mac build, or null. First the pointer file give-me-mac-app.sh keeps on the fixed
   * mac-latest release: a plain download, so it isn't counted against GitHub's API limit (60 an
   * hour per IP, often used up by other tools on the same network). Without it, the releases API,
   * paged, since APKs and PR test builds share the repository and push Mac builds off page one.
   */
  async function latestRelease() {
    const headers = { 'user-agent': 'Feeder-Mac' }
    const pointer = await fetch(`https://github.com/${REPO}/releases/download/mac-latest/latest-mac.json`, { headers }).catch(() => null)
    if (pointer && pointer.ok) {
      const p = await pointer.json()
      if (p && VERSION.test(String(p.version)) && ASSET.test(String(p.url).split('/').pop()))
        return { version: String(p.version), sha: String(p.sha), url: String(p.url), size: Number(p.size) || 0, digest: p.sha256 ? `sha256:${p.sha256}` : null }
    }
    let best = null
    for (let page = 1; page <= 5 && !best; page++) {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, {
        headers: { ...headers, accept: 'application/vnd.github+json' },
      })
      if (res.status === 403 || res.status === 429) throw new Error('GitHub is limiting checks from this network right now; trying again later')
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
      const list = await res.json()
      for (const r of list) {
        if (r.draft || r.prerelease) continue
        const asset = (r.assets || []).find((a) => ASSET.test(a.name))
        const version = VERSION.exec(r.name || '')?.[1]
        if (!asset || !version) continue
        const sha = (asset.name.match(/([0-9a-f]{7,40})\.zip$/) || [])[1]
        if (!best || isNewer(version, best.version))
          best = { version, sha, url: asset.browser_download_url, size: asset.size, digest: asset.digest || null }
      }
      if (list.length < 100) break
    }
    return best
  }

  async function download(rel) {
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    const zip = path.join(dir, 'Feeder.zip')
    state.status = 'downloading'
    state.progress = 0
    const res = await fetch(rel.url, { headers: { 'user-agent': 'Feeder-Mac' } })
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)
    const total = Number(res.headers.get('content-length')) || rel.size || 0
    const hash = crypto.createHash('sha256')
    let got = 0
    const count = new Transform({
      transform(chunk, _enc, done) {
        got += chunk.length
        hash.update(chunk)
        if (total) state.progress = Math.min(1, got / total)
        done(null, chunk)
      },
    })
    await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(zip))
    if (rel.size && got !== rel.size) throw new Error('Download was cut off')
    if (rel.digest && rel.digest !== `sha256:${hash.digest('hex')}`) throw new Error("Download doesn't match GitHub's checksum")
    const out = path.join(dir, 'unpacked')
    await run('/usr/bin/ditto', ['-x', '-k', zip, out])
    fs.rmSync(zip, { force: true })
    const unpacked = path.join(out, 'Feeder.app')
    if (!fs.existsSync(path.join(unpacked, 'Contents', 'MacOS', 'Feeder'))) throw new Error('The download has no Feeder.app')
    await run('/usr/bin/codesign', ['--verify', '--deep', unpacked])
    readyApp = unpacked
    state.status = 'ready'
    state.progress = 1
  }

  /** Looks for a newer build and downloads it. Safe to call often; runs one at a time. */
  function check() {
    if (state.status === 'dev' || state.status === 'ready' || installing) return Promise.resolve()
    if (busy) return busy
    busy = (async () => {
      state.status = 'checking'
      state.error = null
      try {
        const rel = await latestRelease()
        state.checkedAt = Date.now()
        state.latest = rel
        if (!rel || !isNewer(rel.version, current.version) || current.sha.startsWith(rel.sha)) {
          state.status = 'current'
          return
        }
        await download(rel)
      } catch (e) {
        state.status = 'error'
        state.error = (e && e.message) || String(e)
      } finally {
        busy = null
      }
    })()
    return busy
  }

  /**
   * Swaps the downloaded Feeder.app in once this process has exited, then opens it if asked.
   * The old bundle is kept until the new one is in place, and put back if the move fails.
   */
  function swap(relaunch) {
    const target = bundlePath()
    if (!readyApp || !target || installing) return false
    try {
      fs.accessSync(path.dirname(target), fs.constants.W_OK)
    } catch {
      state.status = 'error'
      state.error = `Can't replace ${target}: the folder isn't writable`
      return false
    }
    try {
      const script = path.join(dir, 'install.sh')
      fs.writeFileSync(
        script,
        [
          '#!/bin/sh',
          'pid="$1"; new="$2"; old="$3"; relaunch="$4"',
          'while kill -0 "$pid" 2>/dev/null; do sleep 0.3; done',
          'rm -rf "$old.previous"',
          'if mv "$old" "$old.previous"; then',
          '  if mv "$new" "$old"; then rm -rf "$old.previous"; else rm -rf "$old"; mv "$old.previous" "$old"; fi',
          'fi',
          'xattr -dr com.apple.quarantine "$old" 2>/dev/null',
          '[ "$relaunch" = 1 ] && open "$old"',
          'exit 0',
        ].join('\n'),
        { mode: 0o755 },
      )
      const child = spawn('/bin/sh', [script, String(process.pid), readyApp, target, relaunch ? '1' : '0'], { detached: true, stdio: 'ignore' })
      // A shell that can't start reports it here (an unhandled error event would crash the app)
      child.on('error', (e) => {
        installing = false
        state.status = 'error'
        state.error = `Couldn't start the update: ${(e && e.message) || e}`
      })
      child.unref()
      installing = true
      return child
    } catch (e) {
      state.status = 'error'
      state.error = `Couldn't start the update: ${(e && e.message) || e}`
      return false
    }
  }

  function start() {
    if (state.status === 'dev') return
    setTimeout(() => void check(), FIRST_CHECK_MS)
    setInterval(() => void check(), CHECK_EVERY_MS).unref()
    // A downloaded update goes in whenever Feeder quits, so it's current next time it opens
    app.on('will-quit', () => swap(false))
  }

  return {
    start,
    check,
    status: () => ({ mac: true, ...state, latest: state.latest && { version: state.latest.version, sha: state.latest.sha } }),
    /** "Restart to update": quit now and open the new version. */
    install() {
      const child = swap(true)
      if (!child) return false
      // Quit only once the helper is running, so a failed start leaves this copy open and retryable
      child.once('spawn', () => app.quit())
      return true
    },
  }
}

module.exports = { createUpdater, isNewer }
