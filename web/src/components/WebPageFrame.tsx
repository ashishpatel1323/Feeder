import { useEffect, useState } from 'react'
import { Icon } from './Icon'

/** The Feeder page helper, a small Chrome extension (web/extension, zipped at build time). */
export const PAGE_HELPER_ZIP = '/feeder-page-helper.zip'

/**
 * True when the article's own page can show inside Feeder: in the Mac app (it lets pages be framed)
 * or with the Feeder page helper extension installed (it marks the page with data-feeder-frames).
 * Without either, most sites refuse to be shown in a frame and the pane stays blank.
 */
export function canFramePages(): boolean {
  if (typeof document === 'undefined') return false
  return /Electron\//.test(navigator.userAgent) || document.documentElement.dataset.feederFrames === '1'
}

/**
 * The article's own web page, shown in the reader pane (Reader's "Web page"), as on Android.
 * Scripts run so pages work, but the page can't take over Feeder (no top navigation).
 */
export function WebPageFrame({ url, title }: { url: string; title: string }) {
  const [loading, setLoading] = useState(true)
  // The extension marks the page as it loads; look again shortly after, and when the tab comes back
  // (after installing it in another tab)
  const [framesOk, setFramesOk] = useState(canFramePages)
  const [tryAnyway, setTryAnyway] = useState(false)
  useEffect(() => {
    setLoading(true)
    const check = () => setFramesOk(canFramePages())
    const t = window.setTimeout(check, 300)
    window.addEventListener('focus', check)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('focus', check)
    }
  }, [url])
  let host = url
  try {
    host = new URL(url).hostname.replace(/^www\./, '')
  } catch {
    // Shown as is
  }
  const showFrame = framesOk || tryAnyway
  return (
    <div className="web-page">
      <div className="web-page-bar">
        <Icon name="public" size={16} />
        <span className="web-page-host" title={url}>
          {host}
        </span>
        <span className="spacer" />
        <a className="web-page-open" href={url} target="_blank" rel="noopener noreferrer" title="Open in a new tab (O)">
          <Icon name="open" size={16} /> New tab
        </a>
      </div>
      {showFrame ? (
        <>
          {loading ? <div className="web-page-loading" role="progressbar" aria-label="Loading page" /> : null}
          <iframe
            key={url}
            className="web-page-frame"
            src={url}
            title={title || host}
            sandbox="allow-forms allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-scripts allow-same-origin"
            onLoad={() => setLoading(false)}
          />
        </>
      ) : (
        <div className="web-page-ask">
          <Icon name="extension" size={40} />
          <h2>Install the Feeder page helper</h2>
          <p>Most sites block being shown inside other apps. This small Chrome extension lets Feeder show them here. It only acts on Feeder's own tabs.</p>
          <ol className="web-page-steps">
            <li>Download the extension and unzip it.</li>
            <li>
              Open <code>chrome://extensions</code> and turn on Developer mode.
            </li>
            <li>Click Load unpacked, pick the unzipped folder, then come back here.</li>
          </ol>
          <div className="web-page-ask-actions">
            <a className="mf-btn primary" href={PAGE_HELPER_ZIP} download>
              Download extension
            </a>
            <a className="mf-btn" href={url} target="_blank" rel="noopener noreferrer">
              Open in new tab
            </a>
          </div>
          <button type="button" className="link-btn" onClick={() => setTryAnyway(true)}>
            Try here anyway
          </button>
        </div>
      )}
    </div>
  )
}
