// Vercel entry point. vercel.json rewrites every /api/* request here.
import { handle } from '../server/handler'

export const config = { runtime: 'edge' }

export default function handler(request: Request): Promise<Response> {
  return handle(request, {
    ACCESS_TOKEN: process.env.ACCESS_TOKEN,
    SYNC_SERVER: process.env.SYNC_SERVER,
    DATABASE_URL: process.env.DATABASE_URL ?? process.env.POSTGRES_URL,
    SYNC_MAX_ACCOUNTS: process.env.SYNC_MAX_ACCOUNTS,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    SUMMARY_MODEL: process.env.SUMMARY_MODEL,
  })
}
