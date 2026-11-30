import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { confirmDelete, itemCount } from '../lib/confirmDelete'
import { clearCrashLog, crashEntries, crashKindLabel, crashShareText, onCrashLogChange, recordCrash, type CrashEntry } from '../lib/crashLog'

/** Logs a screen that failed to draw and shows a way back instead of a blank page. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    recordCrash('crash', error, info.componentStack ? `Screen:${info.componentStack}` : '')
  }

  render() {
    if (!this.state.error) return this.props.children
    // The error itself: render runs before componentDidCatch writes it to the log
    const e = this.state.error
    const details = `Feeder (web) crash: ${e.name}: ${e.message}\nPage: ${location.pathname}${location.hash}\n\n${e.stack ?? ''}`
    return (
      <div className="crash-screen" role="alert">
        <h1>Feeder hit an error</h1>
        <p className="muted">It is saved in Settings &gt; Crash log. Reload to carry on.</p>
        <pre className="crash-text">{this.state.error.message}</pre>
        <div className="form-actions wrap">
          <button className="mf-btn primary" onClick={() => location.reload()}>
            Reload
          </button>
          <CopyButton text={details} />
        </div>
      </div>
    )
  }
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="mf-btn"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }
    >
      {done ? 'Copied' : label}
    </button>
  )
}

function share(text: string) {
  if (navigator.share) void navigator.share({ title: 'Feeder crash log', text }).catch(() => undefined)
  else void navigator.clipboard?.writeText(text)
}

/** Settings > Crash log: what crashed in this browser, newest first, to read, copy or share. */
export function CrashLogSection() {
  const [entries, setEntries] = useState<CrashEntry[]>(crashEntries)
  useEffect(() => onCrashLogChange(() => setEntries(crashEntries())), [])
  const all = entries.map(crashShareText).join('\n\n----------\n\n')
  return (
    <section className="settings-section crash-log" aria-labelledby="crash-log-h">
      <h3 id="crash-log-h">Crash log</h3>
      <p className="muted small">
        {entries.length
          ? 'Errors in this browser, newest first. Open one to read it, then copy or share it (for example with Claude) to find out what went wrong. The phone app has its own, in Settings > Crash log.'
          : 'No crashes in this browser. When something fails, the details show here.'}
      </p>
      {entries.length ? (
        <>
          <ul className="crash-list">
            {entries.map((e, i) => (
              <li key={e.id}>
                <details open={i === 0}>
                  <summary>
                    <span className="crash-kind">{crashKindLabel(e.kind)}</span>
                    <span className="muted small"> · {new Date(e.at).toLocaleString()}</span>
                    <span className="crash-title">{e.title}</span>
                  </summary>
                  <pre className="crash-text">{e.text}</pre>
                  <div className="form-actions wrap">
                    <button className="mf-btn" onClick={() => share(crashShareText(e))}>
                      Share
                    </button>
                    <CopyButton text={crashShareText(e)} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
          <div className="form-actions wrap">
            <CopyButton text={all} label="Copy all" />
            <button
              className="mf-btn danger"
              onClick={async () => {
                if (await confirmDelete({ title: 'Clear the crash log?', itemName: `${itemCount(entries.length, 'entry', 'entries')} in the crash log`, scope: 'this-device', confirmLabel: 'Clear' })) clearCrashLog()
              }}
            >
              Clear crash log
            </button>
          </div>
        </>
      ) : null}
    </section>
  )
}
