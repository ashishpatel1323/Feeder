import { useEffect, useState } from 'react'
import { formatPairCode, makePairCode } from '../lib/pairCode'
import type { SyncState } from '../lib/sync2'

/** Where the Feeder plugin for KOReader is published (kindle/README.md). */
export const KOREADER_PLUGIN_URL = 'https://github.com/ashishpatel1323/feeder/releases?q=koreader'

/**
 * Settings → Sync → Add a Kindle: a 10-minute code the Feeder plugin for KOReader types to join
 * this sync (lib/pairCode.ts).
 */
export function KindlePair({ state, onClose }: { state: Pick<SyncState, 'syncCode' | 'secretKey'>; onClose: () => void }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())

  const make = () => {
    setError('')
    setCode(null)
    makePairCode(state).then(setCode, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  useEffect(make, [state.syncCode, state.secretKey])
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  const left = code ? Math.max(0, Math.round((code.expiresAt - now) / 1000)) : 0
  return (
    <div className="join-link kindle-pair">
      <p className="muted small">
        On the Kindle, in KOReader, open the menu, then Tools → Feeder → Join Feeder sync, and type this code. It works once, for 10 minutes. No Feeder plugin yet?{' '}
        <a href={KOREADER_PLUGIN_URL} target="_blank" rel="noreferrer">
          Get feeder.koplugin
        </a>{' '}
        and copy it to koreader/plugins on the Kindle.
      </p>
      {error ? <p className="error small">Couldn't make a code: {error}</p> : null}
      {code && left > 0 ? (
        <p className="pair-code" aria-label="Code for the Kindle">
          <strong>{formatPairCode(code.code)}</strong>
          <span className="muted small">
            {' '}
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left
          </span>
        </p>
      ) : code ? (
        <p className="muted small">This code ran out.</p>
      ) : !error ? (
        <p className="muted small">Making a code…</p>
      ) : null}
      <div className="form-actions wrap">
        {(code && left === 0) || error ? <button onClick={make}>New code</button> : null}
        <button onClick={onClose}>Done</button>
      </div>
    </div>
  )
}
