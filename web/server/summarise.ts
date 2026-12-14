/**
 * POST /api/v2/summarise: "Claude cloud" for YouTube video summaries (src/lib/videoSummary.ts).
 * Body { account, auth, system, input }: only an existing sync account may use it (the same
 * proof as /api/v2/sync), so strangers can't spend the API key. Needs ANTHROPIC_API_KEY.
 *
 * The answer can take longer than the edge runtime waits for a first byte, so the response
 * starts at once and sends a space every few seconds; the JSON ({ text } or { error }) comes
 * last. Leading spaces are fine for JSON.parse.
 */
import { provesAccount, type Sync2Env, type SyncStore } from './sync2'

export interface SummariseEnv extends Sync2Env {
  ANTHROPIC_API_KEY?: string
  /** Default claude-sonnet-5-5 */
  SUMMARY_MODEL?: string
}

export const DEFAULT_SUMMARY_MODEL = 'claude-sonnet-5-5'
export const MAX_SYSTEM = 8_000
export const MAX_INPUT = 260_000
const KEEPALIVE_MS = 5_000

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** One Messages API call; the text of the answer. */
export async function askAnthropic(env: SummariseEnv, system: string, input: string, fetcher: typeof fetch = fetch): Promise<string> {
  const res = await fetcher('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: env.SUMMARY_MODEL || DEFAULT_SUMMARY_MODEL,
      max_tokens: 4_000,
      system,
      messages: [{ role: 'user', content: input }],
    }),
  })
  const body = (await res.json().catch(() => null)) as {
    content?: { type: string; text?: string }[]
    stop_reason?: string
    error?: { message?: string }
  } | null
  if (!res.ok) throw new Error(`Claude: ${body?.error?.message ?? `HTTP ${res.status}`}`)
  if (body?.stop_reason === 'refusal') throw new Error('Claude declined to summarise this video')
  const text = (body?.content ?? []).map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join('').trim()
  if (!text) throw new Error('Claude sent back an empty answer')
  return text
}

export async function handleSummarise(request: Request, env: SummariseEnv, injected?: { store?: SyncStore; fetcher?: typeof fetch }): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Use POST' })
  let body: { account?: unknown; auth?: unknown; system?: unknown; input?: unknown }
  try {
    body = await request.json()
  } catch {
    return json(400, { error: 'Body must be JSON' })
  }
  const { system, input } = body
  if (typeof system !== 'string' || !system.trim() || system.length > MAX_SYSTEM) return json(400, { error: 'Bad instructions' })
  if (typeof input !== 'string' || !input.trim()) return json(400, { error: 'Nothing to summarise' })
  if (input.length > MAX_INPUT) return json(400, { error: 'This transcript is too long to summarise' })
  const ok = await provesAccount(env, body.account, body.auth, injected?.store)
  if (ok === 'no-store') return json(503, { error: 'Sync database is not set up (DATABASE_URL is missing)' })
  if (!ok) return json(403, { error: 'Claude cloud only answers this app’s own sync account' })
  if (!env.ANTHROPIC_API_KEY) return json(503, { error: 'Claude cloud isn’t set up yet: add ANTHROPIC_API_KEY to the feeder-web project on Vercel' })

  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const tick = setInterval(() => controller.enqueue(enc.encode(' ')), KEEPALIVE_MS)
      let out: unknown
      try {
        out = { text: await askAnthropic(env, system, input, injected?.fetcher) }
      } catch (e) {
        out = { error: e instanceof Error ? e.message : String(e) }
      }
      clearInterval(tick)
      controller.enqueue(enc.encode(JSON.stringify(out)))
      controller.close()
    },
  })
  return new Response(stream, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}
