import { useEffect } from 'react'

/**
 * Keeps the screen on while `active`, where the browser supports the Screen Wake Lock API.
 *
 * The browser drops the lock whenever the page is hidden (another tab, app switch, screen locked
 * by hand), so it is asked for again each time the page becomes visible while still active.
 */
export function useScreenWakeLock(active = true) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let done = false
    const request = () => {
      if (done || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (done) void l.release().catch(() => undefined)
          else lock = l
        })
        .catch(() => undefined)
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', request)
      lock?.release().catch(() => undefined)
    }
  }, [active])
}
