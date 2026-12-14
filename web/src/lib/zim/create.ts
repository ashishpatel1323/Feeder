/**
 * Create ZIM from URL: asks the Mac app (mac/zimit.ts) to crawl a website with zimit in Docker.
 * Only the Mac app has /api/zimit; in a browser or on Android the menu item isn't shown.
 */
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
  file?: string
  size?: number
  startedAt: number
}

export interface ZimitStatus {
  available: boolean
  running: boolean
  hasProfile: boolean
  library: string
}

const appHeaders = { 'x-feeder-app': '1' }

let status: Promise<ZimitStatus | null> | null = null
/** null when this isn't the Mac app (or Docker isn't installed). */
export function zimitStatus(fresh = false): Promise<ZimitStatus | null> {
  if (fresh || !status) {
    status = fetch('/api/zimit/status', { headers: appHeaders })
      .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? (r.json() as Promise<ZimitStatus>) : null))
      .catch(() => null)
  }
  return status
}

async function json<T>(r: Response): Promise<T> {
  const body = (await r.json().catch(() => ({}))) as T & { error?: string }
  if (!r.ok) throw new Error(body.error ?? `Failed (${r.status})`)
  return body
}

export function startZimit(req: { url: string; title?: string; scope?: 'host' | 'prefix'; pageLimit?: number; signIn?: boolean }): Promise<ZimitJob> {
  return fetch('/api/zimit/start', { method: 'POST', headers: { ...appHeaders, 'content-type': 'application/json' }, body: JSON.stringify(req) }).then((r) => json<ZimitJob>(r))
}

export const zimitJobs = (): Promise<ZimitJob[]> => fetch('/api/zimit/jobs', { headers: appHeaders }).then((r) => json<ZimitJob[]>(r))

export const cancelZimit = (id: string) => fetch(`/api/zimit/cancel/${encodeURIComponent(id)}`, { method: 'POST', headers: appHeaders }).then(() => undefined)

/** The page has the file now: the Mac forgets the job (the copy in ~/Zimit/library stays). */
export const zimitTaken = (id: string) => fetch(`/api/zimit/taken/${encodeURIComponent(id)}`, { method: 'POST', headers: appHeaders }).then(() => undefined)

/** Where the finished file is served; the last part is the file name the library keeps. */
export const zimitFileUrl = (j: ZimitJob) => `/api/zimit/file/${encodeURIComponent(j.id)}/${encodeURIComponent(j.file ?? 'site.zim')}`

/** Sign in first (sites behind a login): a browser in Docker on this Mac that you sign in to. */
export interface ZimitLogin {
  url: string
  state: 'starting' | 'open' | 'saving' | 'saved' | 'failed'
  message: string
}

export const startZimitLogin = (url: string): Promise<ZimitLogin> =>
  fetch('/api/zimit/login', { method: 'POST', headers: { ...appHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ url }) }).then((r) => json<ZimitLogin>(r))
export const zimitLogin = (): Promise<ZimitLogin | null> => fetch('/api/zimit/login', { headers: appHeaders }).then((r) => json<ZimitLogin | null>(r))
export const saveZimitLogin = (): Promise<ZimitLogin> => fetch('/api/zimit/login/save', { method: 'POST', headers: appHeaders }).then((r) => json<ZimitLogin>(r))
export const cancelZimitLogin = () => fetch('/api/zimit/login/cancel', { method: 'POST', headers: appHeaders }).then(() => undefined)
