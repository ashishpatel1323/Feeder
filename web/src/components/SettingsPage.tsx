/**
 * Settings as a full-screen page split into sections (Material 3 list–detail): on wide windows a
 * section list on the left and the chosen section on the right; on phones and narrow windows the
 * list first, and a section opens on its own page with a back arrow. Every setting lives in one
 * section; the Mac-only section shows only in the Mac app. The green rail stays visible beside it
 * (≥600px), and picking a rail destination closes Settings.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { getSyncState } from '../lib/sync2'
import { macBookAudio } from '../lib/macBookAudio'
import type { Settings } from '../lib/settings'
import { CrashLogSection } from './CrashLog'
import {
  AppearanceSettings,
  BackendAccessSection,
  BottomBarTabsSection,
  FeedsSettings,
  ReadAloudSettings,
  ReadingSettings,
  SummariesSettings,
  SyncSection,
} from './Dialogs'
import { Icon, IconButton, type IconName } from './Icon'
import { McpSection } from './McpSection'
import { MacAudioSection } from './MacAudioSection'
import { OfflineSection } from './Offline'
import { VersionSection } from './VersionSection'

export type SettingsSectionId = 'appearance' | 'reading' | 'feeds' | 'readaloud' | 'summaries' | 'offline' | 'sync' | 'mac' | 'about'

const LAST_KEY = 'feeder.settings.section'
/** Two panes from here up; below it the list and a section take turns. */
const WIDE = '(min-width: 900px)'

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const f = () => setOn(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [query])
  return on
}

const THEMES: Record<Settings['theme'], string> = { system: 'System theme', light: 'Light theme', dark: 'Dark theme', paper: 'Paper theme' }

function ago(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  return h < 24 ? `${h} h ago` : new Date(ts).toLocaleDateString()
}

export function SettingsPage({
  settings: s,
  onClose,
  toast,
  onManageFeeds,
  initial,
}: {
  settings: Settings
  onClose: () => void
  toast: (m: string) => void
  onManageFeeds?: () => void
  initial?: SettingsSectionId
}) {
  const wide = useMedia(WIDE)
  const sync = useLiveQuery(() => getSyncState(), [])
  const [macApp, setMacApp] = useState(macBookAudio.state.available)
  useEffect(() => macBookAudio.subscribe((st) => setMacApp(st.available)), [])
  const remembered = (sessionStorage.getItem(LAST_KEY) as SettingsSectionId | null) ?? 'appearance'
  // Phones start on the list; wide windows always show a section
  const [open, setOpen] = useState<SettingsSectionId | null>(initial ?? null)
  const [last, setLast] = useState<SettingsSectionId>(initial ?? remembered)
  const detailRef = useRef<HTMLDivElement>(null)

  const syncLine = sync === undefined ? '' : !sync ? 'Off' : sync.lastError ? 'Last sync failed' : sync.lastSyncAt ? `On · synced ${ago(sync.lastSyncAt)}` : 'On'

  const sections: { id: SettingsSectionId; title: string; icon: IconName; line: string; body: ReactNode }[] = [
    {
      id: 'appearance',
      title: 'Appearance',
      icon: 'darkMode',
      line: `${THEMES[s.theme]} · ${s.samePage ? 'same page everywhere' : `${s.textSize}px text`} · tab bar`,
      body: (
        <>
          <AppearanceSettings s={s} />
          <BottomBarTabsSection />
        </>
      ),
    },
    { id: 'reading', title: 'Reading', icon: 'article', line: 'Mark read on open, fast reading, thumbnails, snippets', body: <ReadingSettings s={s} /> },
    {
      id: 'feeds',
      title: 'Feeds',
      icon: 'rss',
      line: `${s.refreshMinutes ? `Refresh every ${s.refreshMinutes} min` : 'Refresh by hand'} · manage, OPML`,
      body: <FeedsSettings s={s} toast={toast} onManageFeeds={onManageFeeds} />,
    },
    { id: 'readaloud', title: 'Read aloud', icon: 'volumeUp', line: `Voice, ${s.readAloudRate.toFixed(1)}× speed, continue to next`, body: <ReadAloudSettings s={s} /> },
    {
      id: 'summaries',
      title: 'Summaries',
      icon: 'summarize',
      line: s.summaryProvider === 'openai' ? `On · ${s.summaryModel || 'OpenAI-compatible'}` : 'Off',
      body: <SummariesSettings s={s} />,
    },
    { id: 'offline', title: 'Offline', icon: 'offline', line: s.offlineMode ? 'Offline mode is on' : 'Download unread articles for a trip', body: <OfflineSection toast={toast} /> },
    { id: 'sync', title: 'Sync', icon: 'sync', line: syncLine || 'Feeds, read marks, Saved and progress', body: <SyncSection toast={toast} /> },
    ...(macApp
      ? [
          {
            id: 'mac' as const,
            title: 'This Mac',
            icon: 'laptop' as const,
            line: 'Ebook audio and transcripts prepared here, AI agents (MCP)',
            body: (
              <>
                <MacAudioSection />
                <McpSection toast={toast} />
              </>
            ),
          },
        ]
      : []),
    {
      id: 'about',
      title: 'About',
      icon: 'info',
      line: 'Version, crash log, backend access',
      body: (
        <>
          <VersionSection />
          <CrashLogSection />
          <BackendAccessSection />
        </>
      ),
    },
  ]

  const knownLast = sections.some((x) => x.id === last) ? last : 'appearance'
  const shownId = wide ? (open ?? knownLast) : open
  const shown = sections.find((x) => x.id === shownId) ?? null

  const pick = (id: SettingsSectionId) => {
    setOpen(id)
    setLast(id)
    sessionStorage.setItem(LAST_KEY, id)
  }
  const back = () => setOpen(null)

  // A new section starts at its top, with focus on its heading for keyboards and screen readers
  useEffect(() => {
    if (!shownId) return
    detailRef.current?.scrollTo(0, 0)
    if (!wide) detailRef.current?.querySelector<HTMLElement>('h2')?.focus()
  }, [shownId, wide])

  // Escape: a section back to the list on phones, otherwise close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.confirm-delete-backdrop, .modal-backdrop')) return
      if (!wide && open) back()
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wide, open, onClose])

  // Going somewhere from the rail leaves Settings
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.('.nav-rail .rail-item')) onClose()
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [onClose])

  const listView = !wide && !shown
  return (
    <div className={`settings-page${wide ? ' two-pane' : listView ? ' show-list' : ' show-detail'}`} role="dialog" aria-label="Settings">
      {wide || listView ? (
        <nav className="settings-nav" aria-label="Settings sections">
          <header className="settings-bar">
            <IconButton icon="close" label="Close settings" onClick={onClose} />
            <h1>Settings</h1>
          </header>
          <ul>
            {sections.map((x) => (
              <li key={x.id}>
                <button type="button" className={`settings-nav-item${shownId === x.id ? ' selected' : ''}`} aria-current={shownId === x.id ? 'page' : undefined} onClick={() => pick(x.id)}>
                  <Icon name={x.icon} size={22} />
                  <span className="settings-nav-text">
                    <span className="settings-nav-title">{x.title}</span>
                    <span className="settings-nav-line">{x.line}</span>
                  </span>
                  {wide ? null : <Icon name="next" size={20} />}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {shown ? (
        <div className="settings-detail" ref={detailRef}>
          <header className="settings-bar">
            {wide ? null : <IconButton icon="back" label="All settings" onClick={back} />}
            <h2 tabIndex={-1}>{shown.title}</h2>
          </header>
          <div className="settings-detail-body" key={shown.id}>
            {shown.body}
          </div>
        </div>
      ) : null}
    </div>
  )
}
