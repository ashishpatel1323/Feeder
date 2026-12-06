import { useEffect, useState } from 'react'

type Note = { sha: string; time: number; version: string; title: string }

const build: typeof __FEEDER_BUILD__ =
  typeof __FEEDER_BUILD__ !== 'undefined' ? __FEEDER_BUILD__ : { version: 'dev', sha: 'dev', time: 0, notes: [] }

/** Same day boundary as the version names: India time. */
function dayOf(time: number): string {
  const d = new Date((time + 5.5 * 3600) * 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getUTCFullYear() % 100)}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}`
}

/** "fix(android): text cut off (#211)" → "Text cut off". Same rules as the phone app. */
export function cleanTitle(title: string): string {
  const t = title
    .replace(/\s*\(#\d+\)\s*$/, '')
    .replace(/^(fix|feat|chore|refactor|perf|docs|build|ci|style|test)(\([^)]*\))?!?:\s*/i, '')
    .trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Branch merges ("Merge pull request #205 from …") repeat the PR, so they aren't listed. */
export function isNoise(title: string): boolean {
  return /^Merge (pull request|branch|remote-tracking)/.test(title)
}

function groupByDay(notes: Note[]): { day: string; notes: Note[] }[] {
  const days: { day: string; notes: Note[] }[] = []
  for (const n of notes) {
    const day = dayOf(n.time)
    const last = days[days.length - 1]
    if (last?.day === day) last.notes.push(n)
    else days.push({ day, notes: [n] })
  }
  return days
}

type Status = 'checking' | 'current' | { version: string } | 'offline'

/** The Mac app's updater (web/mac/updater.cjs), served by its local server only. */
type MacUpdate = {
  mac: true
  status: 'dev' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'error'
  latest: { version: string; sha: string } | null
  progress: number
  error: string | null
}

const appHeaders = { 'x-feeder-app': '1' }

async function macUpdate(path: string, method = 'GET'): Promise<MacUpdate | null> {
  const r = await fetch(`/api/update/${path}`, { method, headers: appHeaders, cache: 'no-store' })
  if (!r.ok && r.status !== 409) return null
  const body = (await r.json().catch(() => null)) as MacUpdate | null
  return body?.mac ? body : null
}

function macLine(u: MacUpdate): string {
  switch (u.status) {
    case 'dev':
      return 'Development build: updates come from your own builds'
    case 'idle':
    case 'checking':
      return 'Checking GitHub for a newer version…'
    case 'current':
      return 'Up to date'
    case 'downloading':
      return `Downloading ${u.latest?.version ?? 'the new version'} in the background… ${Math.round(u.progress * 100)}%`
    case 'ready':
      return `Version ${u.latest?.version ?? ''} is ready. It installs when you quit Feeder.`
    case 'error':
      return `Couldn't update: ${u.error ?? 'unknown error'}`
  }
}

/**
 * Settings > Version: this build's date version (yy.mm.dd, .2 for a later merge that day), a
 * Reload when a newer deploy is live, and What's new for this and older versions. The phone app
 * shows the same notes and installs APK updates from GitHub.
 */
export function VersionSection() {
  const [status, setStatus] = useState<Status>('checking')
  const [showAll, setShowAll] = useState(false)
  // Set in the Mac app, which updates itself from GitHub Releases instead of reloading
  const [mac, setMac] = useState<MacUpdate | null>(null)

  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = (u: MacUpdate | null) => {
      if (!live || !u) return
      setMac(u)
      // Fast while busy, then slowly, so a background download that finishes shows Restart to update
      const busy = u.status === 'idle' || u.status === 'checking' || u.status === 'downloading'
      if (u.status !== 'dev') timer = setTimeout(() => void macUpdate('status').then(poll).catch(() => undefined), busy ? 1500 : 30_000)
    }
    // Opening Settings checks GitHub again (the app also checks on its own every 6 hours)
    macUpdate('check', 'POST')
      .then(poll)
      .catch(() => undefined)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    let live = true
    fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<{ version: string; sha: string }>) : Promise.reject(new Error(String(r.status)))))
      .then((v) => live && setStatus(v.sha && v.sha !== build.sha ? { version: v.version } : 'current'))
      // The dev server has no version.json: it always runs the checkout's code
      .catch(() => live && setStatus(import.meta.env.DEV ? 'current' : 'offline'))
    return () => {
      live = false
    }
  }, [])

  const days = groupByDay(build.notes.filter((n) => !isNoise(n.title) || n.sha === build.sha))
  const shown = showAll ? days : days.slice(0, 3)

  return (
    <section className="settings-section version-section" aria-labelledby="version-h">
      <h3 id="version-h">Version</h3>
      <div className="version-head">
        <div>
          <div className="version-name">
            {build.version} <span className="muted">· {build.sha.slice(0, 8)}</span>
          </div>
          <div className="muted small">
            {mac
              ? macLine(mac)
              : status === 'checking'
              ? 'Checking for a newer version…'
              : status === 'current'
                ? 'Up to date'
                : status === 'offline'
                  ? "Couldn't check for a newer version"
                  : `Version ${status.version} is out`}
          </div>
        </div>
        {mac ? (
          mac.status === 'ready' ? (
            <button className="mf-btn primary" onClick={() => void macUpdate('install', 'POST').then((u) => u && setMac(u))}>
              Restart to update
            </button>
          ) : null
        ) : typeof status === 'object' ? (
          <button className="mf-btn primary" onClick={() => location.reload()}>
            Reload to update
          </button>
        ) : null}
      </div>

      <h4 className="version-sub">What's new</h4>
      {days.length === 0 ? <p className="muted small">No release notes in this build.</p> : null}
      <ol className="release-notes">
        {shown.map((d) => (
          <li key={d.day}>
            <div className="release-day">
              {d.day}
              {d.notes.some((n) => n.sha === build.sha) ? <span className="release-badge">This version</span> : null}
            </div>
            <ul>
              {d.notes.map((n) => (
                <li key={n.sha}>
                  {cleanTitle(n.title)}
                  {d.notes.length > 1 ? <span className="muted"> · {n.version}</span> : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {days.length > shown.length ? (
        <button className="mf-btn" onClick={() => setShowAll(true)}>
          Older versions
        </button>
      ) : null}
    </section>
  )
}
