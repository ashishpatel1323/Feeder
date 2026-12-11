import { useEffect, useState } from 'react'
import { offlineDuration, offlineSinceLabel } from '../lib/offline'
import { updateSettings, useSettings } from '../lib/settings'
import { Icon } from './Icon'

/**
 * Offline mode, on every tab: a slim dark bar across the top of the window saying since when and
 * for how long, with Go online. It stays until Offline mode is switched off (here, ⋮ or Settings).
 */
export function OfflineBanner() {
  const s = useSettings()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!s.offlineMode) return
    setNow(Date.now())
    const t = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [s.offlineMode])
  useEffect(() => {
    document.documentElement.classList.toggle('offline-on', s.offlineMode)
    return () => document.documentElement.classList.remove('offline-on')
  }, [s.offlineMode])
  if (!s.offlineMode) return null
  const since = s.offlineSince > 0 ? s.offlineSince : 0
  return (
    <div className="offline-banner" role="status">
      <Icon name="offline" size={18} />
      <span className="offline-banner-text">
        <b>Offline mode</b>
        {since ? (
          <>
            {' '}
            · since {offlineSinceLabel(since, now)} · {offlineDuration(now - since)}
          </>
        ) : null}
        <span className="offline-banner-more"> · nothing syncs until you go online</span>
      </span>
      <button type="button" className="offline-banner-go" onClick={() => void updateSettings({ offlineMode: false })}>
        Go online
      </button>
    </div>
  )
}
