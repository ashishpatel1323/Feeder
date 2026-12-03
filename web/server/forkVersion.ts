import { execFileSync } from 'node:child_process'

/** One merge to master: the same shape the Android app writes into its APK (app/build.gradle.kts). */
export interface ReleaseNote {
  sha: string
  time: number
  version: string
  title: string
}

const IST_OFFSET_S = 5.5 * 3600

/** yy.mm.dd of a Unix time, in India time (same day boundary as the Android build). */
export function versionDay(time: number): string {
  const d = new Date((time + IST_OFFSET_S) * 1000)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getUTCFullYear() % 100)}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}`
}

/** A merge commit ("Merge pull request #205 from …") names its PR in the body, so use that. */
export function releaseTitle(subject: string, body: string): string {
  const pr = /^Merge pull request #(\d+)/.exec(subject)
  const title = body
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  return pr && title ? `${title} (#${pr[1]})` : subject
}

/**
 * Fork versions: the India date of each first-parent commit, yy.mm.dd, then .2, .3… for later
 * merges the same day. `log` is `git log --first-parent --format=%H%x1f%ct%x1f%s%x1f%b%x1e`, newest first.
 */
export function forkReleases(log: string): ReleaseNote[] {
  const commits = log
    .split('\x1e')
    .map((record) => record.trim().split('\x1f'))
    .filter((p) => p.length >= 3 && /^\d+$/.test(p[1]))
    .map(([sha, time, subject, body = '']) => ({ sha, time: Number(time), title: releaseTitle(subject, body) }))
    .reverse()
  const perDay = new Map<string, number>()
  return commits
    .map((c) => {
      const day = versionDay(c.time)
      const n = (perDay.get(day) ?? 0) + 1
      perDay.set(day, n)
      return { ...c, version: n === 1 ? day : `${day}.${n}` }
    })
    .reverse()
}

/** The build's version and notes from git; falls back to Vercel's commit SHA without history. */
export function readForkHistory(cwd = process.cwd()): { head: ReleaseNote; notes: ReleaseNote[] } {
  let notes: ReleaseNote[] = []
  try {
    // Vercel and CI clone shallowly; versions (.2, .3) and notes need the history
    const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    if (shallow === 'true') execFileSync('git', ['fetch', '--quiet', '--deepen=400'], { cwd, stdio: 'ignore', timeout: 30_000 })
  } catch {
    // Offline or no remote: use what's there
  }
  try {
    const log = execFileSync('git', ['log', '--first-parent', '-n', '400', '--format=%H%x1f%ct%x1f%s%x1f%b%x1e'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    notes = forkReleases(log)
  } catch {
    // Not a git checkout
  }
  const now = Math.floor(Date.now() / 1000)
  const head = notes[0] ?? {
    sha: process.env.VERCEL_GIT_COMMIT_SHA ?? 'dev',
    time: now,
    version: versionDay(now),
    title: process.env.VERCEL_GIT_COMMIT_MESSAGE?.split('\n')[0] ?? '',
  }
  return { head, notes: notes.length ? notes.slice(0, 200) : [head] }
}
