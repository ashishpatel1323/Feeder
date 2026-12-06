import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Feed } from '../lib/db'
import { addFeed, deleteFeed, exportOpml, importOpml, refreshFeeds } from '../lib/refresh'
import { autoDeviceName, deviceName, setDeviceName } from '../lib/device'
import { addDeviceLink, createSync, forceSync, getSyncState, joinSync, leaveSync, syncNow } from '../lib/sync2'
import { parseJoinLink } from '../lib/crypto'
import { getAccessToken, health, setAccessToken } from '../lib/api'
import { updateSettings, type Settings } from '../lib/settings'
import { isKokoroVoice, kokoro, KOKORO_PREFIX, KOKORO_VOICES, webGpuAvailable, type KokoroStatus } from '../lib/kokoro'
import { readAloud } from '../lib/readaloud'
import { Icon, IconButton } from './Icon'
import { confirmDelete } from '../lib/confirmDelete'
import { barTabLimit, MAX_BAR_TABS, saveBarTabs, TABS, useBarTabs, type BarTab } from './Tabs'

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

// -----------------------------------------------------------------------------------------------

export function AddFeedDialog({ onClose, toast }: { onClose: () => void; toast: (m: string) => void }) {
  const [url, setUrl] = useState('')
  const [tag, setTag] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tags = useLiveQuery(async () => [...new Set((await db.feeds.toArray()).map((f) => f.tag).filter(Boolean))].sort(), []) ?? []

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await addFeed(url, tag.trim())
      syncNow().catch(() => undefined)
      toast('Feed added')
      onClose()
    } catch (err) {
      setError(errText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Add feed" onClose={onClose}>
      <form onSubmit={submit} className="form">
        <label>
          Feed or website address
          <input autoFocus required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/feed.xml" />
        </label>
        <label>
          Tag (optional)
          <input value={tag} onChange={(e) => setTag(e.target.value)} list="tag-list" />
          <datalist id="tag-list">
            {tags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        {error ? <p className="error">{error}</p> : null}
        <div className="form-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// -----------------------------------------------------------------------------------------------

export function EditFeedDialog({ url, onClose, toast }: { url: string; onClose: () => void; toast: (m: string) => void }) {
  return (
    <Modal title="Edit feed" onClose={onClose}>
      <EditFeedForm url={url} onDone={onClose} onDeleted={onClose} toast={toast} />
    </Modal>
  )
}

/** Deletes a feed and its articles here, then syncs so every other device deletes it too. */
export async function deleteFeedEverywhere(url: string) {
  await deleteFeed(url)
  // Feeder's own sync sends a deletion for a feed it knew that is gone here
  syncNow().catch(() => undefined)
}

/** The shared delete confirmation for a feed, saying how many articles go with it. */
export function confirmDeleteFeed(title: string, articles: number, saved = 0): Promise<boolean> {
  const what = articles === 1 ? 'Its 1 article goes too' : `All its ${articles} articles go too`
  return confirmDelete({ title: 'Delete feed?', itemName: title, scope: 'all-devices', extra: `${what}${saved ? `, including ${saved} saved` : ''}.` })
}

/**
 * The feed's settings form. Used in the Edit feed dialog and, inline, on the feed's own page
 * (pass `inline`: no Cancel button, and the page stays open after saving).
 */
export function EditFeedForm({
  url,
  onDone,
  onDeleted,
  toast,
  inline,
}: {
  url: string
  onDone: () => void
  onDeleted: () => void
  toast: (m: string) => void
  inline?: boolean
}) {
  const feed = useLiveQuery(() => db.feeds.get(url), [url])
  const [draft, setDraft] = useState<Feed | null>(null)
  useEffect(() => {
    if (feed && !draft) setDraft(feed)
  }, [feed, draft])
  if (!draft) return null

  const set = (patch: Partial<Feed>) => setDraft({ ...draft, ...patch })
  const dirty =
    !!feed &&
    (['customTitle', 'tag', 'fullTextByDefault', 'fetchOgImages', 'alternateId', 'blockRules', 'allowRules'] as const).some((k) => draft[k] !== feed[k])
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    // Start from the stored feed so changes made elsewhere on the page (Opens in…) are kept
    const latest = (await db.feeds.get(url)) ?? draft
    const next = {
      ...latest,
      customTitle: draft.customTitle,
      tag: draft.tag,
      fullTextByDefault: draft.fullTextByDefault,
      fetchOgImages: draft.fetchOgImages,
      alternateId: draft.alternateId,
      blockRules: draft.blockRules,
      allowRules: draft.allowRules,
      whenModified: Date.now(),
    }
    await db.feeds.put(next)
    setDraft(next)
    syncNow().catch(() => undefined)
    if (draft.blockRules !== feed?.blockRules || draft.allowRules !== feed?.allowRules || draft.alternateId !== feed?.alternateId) {
      refreshFeeds([url]).catch(() => undefined)
    }
    toast('Feed saved')
    onDone()
  }
  const remove = async () => {
    const count = await db.items.where('feedUrl').equals(url).count()
    if (!(await confirmDeleteFeed(draft.customTitle || draft.title || draft.url, count))) return
    await deleteFeedEverywhere(url)
    toast('Feed deleted')
    onDeleted()
  }

  return (
    <form onSubmit={save} className="form">
      {inline ? null : <p className="muted small">{draft.url}</p>}
      {draft.lastError && !inline ? <p className="error small">Last refresh failed: {draft.lastError}</p> : null}
      <label>
        Title
        <input value={draft.customTitle} placeholder={draft.title} onChange={(e) => set({ customTitle: e.target.value })} />
      </label>
      <label>
        Tag
        <input value={draft.tag} onChange={(e) => set({ tag: e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={draft.fullTextByDefault} onChange={(e) => set({ fullTextByDefault: e.target.checked })} />
        Show full text by default
      </label>
      <label className="check">
        <input type="checkbox" checked={draft.fetchOgImages} onChange={(e) => set({ fetchOgImages: e.target.checked })} />
        Enhance thumbnails from article metadata
      </label>
      <label className="check">
        <input type="checkbox" checked={draft.alternateId} onChange={(e) => set({ alternateId: e.target.checked })} />
        Use alternative id (for feeds that reuse ids)
      </label>
      <label>
        Block rules (one Field=regex per line; Title, URL, Author, Tag, Content)
        <textarea rows={3} value={draft.blockRules} onChange={(e) => set({ blockRules: e.target.value })} />
      </label>
      <label>
        Allow rules
        <textarea rows={2} value={draft.allowRules} onChange={(e) => set({ allowRules: e.target.value })} />
      </label>
      <div className="form-actions">
        {inline ? null : (
          <button type="button" className="danger" onClick={remove}>
            Delete feed
          </button>
        )}
        <span className="spacer" />
        {inline ? null : (
          <button type="button" onClick={onDone}>
            Cancel
          </button>
        )}
        <button type="submit" className="primary" disabled={inline && !dirty}>
          {inline && !dirty ? 'Saved' : 'Save'}
        </button>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------------------------

export function SyncSection({ toast }: { toast: (m: string) => void }) {
  const state = useLiveQuery(() => getSyncState(), [])
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showLink, setShowLink] = useState(false)

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  const join = () =>
    run(async () => {
      const parsed = parseJoinLink(link)
      if (!parsed) throw new Error('Paste the whole "add device" link from Feeder on your phone (it has sync_code= and key=).')
      await joinSync(parsed.syncCode, parsed.key)
      await syncNow()
      await refreshFeeds()
      await syncNow()
      setLink('')
      toast('Sync is on')
    })

  if (state === undefined) return null

  if (!state) {
    return (
      <section className="settings-section">
        <h3>Sync with Feeder on your phone</h3>
        <p className="muted">
          Syncs feeds and their settings, read marks, Saved, deleted articles, the order of feeds and folders, playlists, highlights, and where episodes and videos were left, end-to-end encrypted. In Feeder on
          your phone, open Sync and copy the add-device link, then paste it here. No sync anywhere yet? Start one here and open its link on the
          phone.
        </p>
        <label>
          Add-device link
          <textarea rows={3} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://feederapp.nononsenseapps.com/sync/join?sync_code=…&key=…" />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <div className="form-actions">
          <button onClick={() => run(async () => (await createSync(), await syncNow(), toast('New sync started')))} disabled={busy}>
            Start a new sync here
          </button>
          <button className="primary" onClick={join} disabled={busy || !link.trim()}>
            {busy ? 'Joining…' : 'Join'}
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="settings-section">
      <h3>Sync</h3>
      <p>
        Sync is on: feeds, read marks, Saved, deleted articles, feed order, playlists, highlights and where episodes and videos were left.
        {state.lastSyncAt ? ` Last synced ${new Date(state.lastSyncAt).toLocaleString()}.` : ''}
      </p>
      <DeviceNameField />
      {state.fromChain ? <p className="muted small">Moved over from Feeder's old sync chain, with the same link and key.</p> : null}
      {state.lastError ? <p className="error small">Last sync failed: {state.lastError}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="form-actions wrap">
        <button onClick={() => run(async () => (await syncNow(), toast('Synced')))} disabled={busy}>
          Sync now
        </button>
        <button
          onClick={() =>
            run(async () => {
              const r = await forceSync()
              toast(r ? `Force sync done: ${r.sent} sent, ${r.applied} received` : 'Force sync done')
            })
          }
          disabled={busy}
          title="Send everything this browser has again and pull everything"
        >
          Force sync
        </button>
        <button onClick={() => setShowLink(!showLink)}>{showLink ? 'Hide add-device link' : 'Add another device'}</button>
        <button
          className="danger"
          onClick={() => confirm('Turn sync off in this browser? Your feeds stay here.') && run(async () => (await leaveSync(), toast('Sync is off')))}
          disabled={busy}
        >
          Turn off sync
        </button>
      </div>
      {showLink ? (
        <div className="join-link">
          <p className="muted small">Open this on the other device (or paste it into Feeder's join screen). It contains your sync key, so keep it private.</p>
          <code>{addDeviceLink(state)}</code>
          <button onClick={() => navigator.clipboard.writeText(addDeviceLink(state)).then(() => toast('Link copied'))}>Copy</button>
        </div>
      ) : null}
    </section>
  )
}

/** This device's name, shown on progress other devices see ("42% played on Chrome on Mac, 2h ago"). */
function DeviceNameField() {
  const [name, setName] = useState(() => deviceName())
  return (
    <label>
      This device's name
      <input
        value={name}
        maxLength={40}
        placeholder={autoDeviceName()}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          setDeviceName(name)
          setName(deviceName())
        }}
      />
      <span className="muted small">Other devices show it next to progress made here, such as “42% played on {deviceName()}”.</span>
    </label>
  )
}

/** Browser voices that are neural/network voices and sound natural. */
export const NATURAL_VOICE = /natural|neural|online|premium|enhanced|google|siri/i

/** Natural-voice download status and the GPU switch, under the Voice picker. */
function VoiceModelStatus({ s }: { s: Settings }) {
  const [voiceModel, setVoiceModel] = useState<KokoroStatus>(kokoro.status)
  useEffect(() => kokoro.subscribe(setVoiceModel), [])
  return (
    <div className="voice-model">
      <p className="muted small">
        {voiceModel.state === 'ready'
          ? `Natural voice ready (${voiceModel.device === 'webgpu' ? 'GPU' : 'CPU'}).`
          : voiceModel.state === 'loading'
            ? `Downloading the voice model… ${Math.round(voiceModel.progress * 100)}% (once; the browser keeps it)`
            : voiceModel.state === 'error'
              ? `The voice model failed to load: ${voiceModel.error}`
              : `The voice model downloads once (about ${s.readAloudKokoroUseGpu && webGpuAvailable() ? '310' : '90'} MB) the first time you use it.`}
      </p>
      {voiceModel.state === 'idle' || voiceModel.state === 'error' ? (
        <div className="form-actions wrap">
          <button onClick={() => kokoro.load(s.readAloudKokoroUseGpu).catch(() => undefined)}>Download now</button>
        </div>
      ) : null}
      {webGpuAvailable() ? (
        <label className="check">
          <input type="checkbox" checked={s.readAloudKokoroUseGpu} onChange={(e) => updateSettings({ readAloudKokoroUseGpu: e.target.checked })} />
          Use the graphics card (faster, about 310 MB download)
        </label>
      ) : null}
    </div>
  )
}

/** Settings › Appearance: theme and how text is set. */
export function AppearanceSettings({ s }: { s: Settings }) {
  return (
    <section className="settings-section">
      <h3>Look</h3>
      <label className="row-label">
        Theme
        <select value={s.theme} onChange={(e) => updateSettings({ theme: e.target.value as Settings['theme'] })}>
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="paper">Paper (e-ink)</option>
        </select>
      </label>
      <label className="row-label">
        Text size
        <input type="range" min={14} max={26} value={s.textSize} disabled={s.samePage} onChange={(e) => updateSettings({ textSize: Number(e.target.value) })} />
        <span className="range-value">{s.samePage ? 'set by the width' : `${s.textSize}px`}</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={s.samePage} onChange={(e) => updateSettings({ samePage: e.target.checked })} />
        <span>
          Same page on every device
          <span className="hint">One font, and lines break at the same words, so handwriting lands exactly</span>
        </span>
      </label>
    </section>
  )
}

/** Settings › Reading: what opening an article does, and how lists look. */
export function ReadingSettings({ s }: { s: Settings }) {
  return (
    <>
      <section className="settings-section">
        <h3>Articles</h3>
        <label className="check">
          <input type="checkbox" checked={s.markReadOnOpen} onChange={(e) => updateSettings({ markReadOnOpen: e.target.checked })} />
          Mark articles read when opened
        </label>
        <label className="check">
          <input type="checkbox" checked={s.fastReading} onChange={(e) => updateSettings({ fastReading: e.target.checked })} />
          <span>
            Fast reading
            <span className="hint">Bold the start of every word (also the Fast read button, or B)</span>
          </span>
        </label>
      </section>
      <section className="settings-section">
        <h3>Lists</h3>
        <label className="check">
          <input type="checkbox" checked={s.showThumbnails} onChange={(e) => updateSettings({ showThumbnails: e.target.checked })} />
          Show thumbnails in the list
        </label>
        <label className="row-label">
          Snippet lines
          <select value={s.snippetLines} onChange={(e) => updateSettings({ snippetLines: Number(e.target.value) })}>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Hide' : n}
              </option>
            ))}
          </select>
        </label>
      </section>
    </>
  )
}

/** Settings › Feeds: how often they refresh, managing them, OPML. */
export function FeedsSettings({ s, toast, onManageFeeds }: { s: Settings; toast: (m: string) => void; onManageFeeds?: () => void }) {
  const onImport = async (file: File) => {
    const n = await importOpml(await file.text())
    toast(`Imported ${n} feeds`)
    refreshFeeds().then(() => syncNow().catch(() => undefined))
  }
  const onExport = async () => {
    const blob = new Blob([await exportOpml()], { type: 'text/x-opml' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'feeder.opml'
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <>
      <section className="settings-section">
        <h3>Updates</h3>
        <label className="row-label">
          Refresh every
          <select value={s.refreshMinutes} onChange={(e) => updateSettings({ refreshMinutes: Number(e.target.value) })}>
            {[15, 30, 60, 120, 0].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Only when I press refresh' : `${n} minutes (while open)`}
              </option>
            ))}
          </select>
        </label>
      </section>
      <section className="settings-section">
        <h3>Your feeds</h3>
        {onManageFeeds ? (
          <button type="button" className="settings-link" onClick={onManageFeeds}>
            <span>
              Manage feeds and folders
              <span className="hint">Rename, move, reorder and unsubscribe</span>
            </span>
            <Icon name="next" size={20} />
          </button>
        ) : null}
        <div className="form-actions wrap">
          <label className="file-btn">
            Import OPML
            <input type="file" accept=".opml,.xml,text/xml" onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
          </label>
          <button onClick={onExport}>Export OPML</button>
        </div>
      </section>
    </>
  )
}

/** Settings › Read aloud: voice, speed, continuing. */
export function ReadAloudSettings({ s }: { s: Settings }) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const natural = (v: SpeechSynthesisVoice) => NATURAL_VOICE.test(v.name)
  const sortedVoices = [...voices].sort((a, b) => Number(natural(b)) - Number(natural(a)) || a.name.localeCompare(b.name))
  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const load = () => setVoices(speechSynthesis.getVoices())
    load()
    speechSynthesis.addEventListener('voiceschanged', load)
    return () => speechSynthesis.removeEventListener('voiceschanged', load)
  }, [])
  return (
    <section className="settings-section">
      <h3>Read aloud</h3>
      {!readAloud.supported ? <p className="error">This browser has no speech synthesis. Pick a natural voice below.</p> : null}
      <label className="row-label">
        Voice
        <select
          id="read-aloud-voice"
          value={s.readAloudVoice}
          onChange={(e) => {
            updateSettings({ readAloudVoice: e.target.value })
            // Start the one-time download as soon as a natural voice is picked
            if (isKokoroVoice(e.target.value)) kokoro.load(s.readAloudKokoroUseGpu).catch(() => undefined)
          }}
        >
          <option value="">Default for the article's language</option>
          <optgroup label="Natural, runs on this device (English)">
            {KOKORO_VOICES.map((v) => (
              <option key={v.id} value={KOKORO_PREFIX + v.id}>
                {v.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Browser voices">
            {sortedVoices.map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>
                {natural(v) ? '★ ' : ''}
                {v.name} ({v.lang}){v.localService ? '' : ' · online'}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      {isKokoroVoice(s.readAloudVoice) ? <VoiceModelStatus s={s} /> : null}
      <label className="row-label">
        Speed
        <input type="range" min={0.6} max={4} step={0.1} value={s.readAloudRate} onChange={(e) => updateSettings({ readAloudRate: Number(e.target.value) })} />
        <span className="range-value">{s.readAloudRate.toFixed(1)}×</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={s.readAloudAutoContinue} onChange={(e) => updateSettings({ readAloudAutoContinue: e.target.checked })} />
        Continue with the next article when one ends
      </label>
      <p className="muted small">★ marks the more natural browser voices (Edge's "Natural" voices are the best). The natural voices above sound most human but need a reasonably fast computer; their word highlight is estimated.</p>
    </section>
  )
}

/** Settings › Summaries: an OpenAI-compatible API for article summaries. */
export function SummariesSettings({ s }: { s: Settings }) {
  return (
    <section className="settings-section">
      <h3>Summaries</h3>
      <label className="row-label">
        Provider
        <select value={s.summaryProvider} onChange={(e) => updateSettings({ summaryProvider: e.target.value as Settings['summaryProvider'] })}>
          <option value="none">Off</option>
          <option value="openai">OpenAI-compatible API (Ollama, OpenAI, LM Studio…)</option>
        </select>
      </label>
      {s.summaryProvider === 'openai' ? (
        <>
          <label>
            Base URL
            <input value={s.summaryBaseUrl} onChange={(e) => updateSettings({ summaryBaseUrl: e.target.value })} />
          </label>
          <label>
            Model
            <input value={s.summaryModel} onChange={(e) => updateSettings({ summaryModel: e.target.value })} />
          </label>
          <label>
            API key (not needed for Ollama)
            <input type="password" value={s.summaryApiKey} onChange={(e) => updateSettings({ summaryApiKey: e.target.value })} />
          </label>
          <p className="muted small">
            Ollama: use http://localhost:11434/v1 when Ollama runs on this computer, and start it with OLLAMA_ORIGINS set to this site's address.
            An Ollama on another machine needs an https address (for example through Cloudflare Tunnel), because browsers block http calls from https pages.
            The key is stored only in this browser.
          </p>
        </>
      ) : null}
    </section>
  )
}

/** Settings › About › Backend access: the deployment's access token. */
export function BackendAccessSection() {
  const [token, setToken] = useState(getAccessToken())
  const [tokenRequired, setTokenRequired] = useState(false)
  useEffect(() => {
    health()
      .then((h) => setTokenRequired(h.tokenRequired))
      .catch(() => undefined)
  }, [])
  return (
    <section className="settings-section">
      <h3>Backend access</h3>
      <p className="muted small">
        {tokenRequired
          ? 'This deployment requires an access token for fetching feeds and syncing.'
          : 'This deployment has no access token set, so anyone who finds its address can use its feed fetcher. Set ACCESS_TOKEN in Cloudflare to lock it down.'}
      </p>
      <label>
        Access token
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} onBlur={() => setAccessToken(token.trim())} />
      </label>
    </section>
  )
}

/**
 * Settings > Bottom bar tabs: pick and order the bottom bar's tabs (narrow screens), kept per
 * browser. The sidebar on wide screens always shows every tab, these first. Any tab can be left out, but one stays picked; without Library, a More tab holds the rest.
 */
export function BottomBarTabsSection() {
  const bar = useBarTabs()
  // Tabs in the bar first, in their order, then the rest
  const order: BarTab[] = [...bar, ...TABS.map((t) => t.tab).filter((t) => !bar.includes(t))]
  const full = bar.length >= barTabLimit(bar)
  const toggle = (t: BarTab) => saveBarTabs(bar.includes(t) ? bar.filter((x) => x !== t) : [...bar, t])
  const move = (t: BarTab, by: -1 | 1) => {
    const i = bar.indexOf(t)
    const j = i + by
    if (i < 0 || j < 0 || j >= bar.length) return
    const next = [...bar]
    ;[next[i], next[j]] = [next[j], next[i]]
    saveBarTabs(next)
  }
  return (
    <section className="settings-section bar-tabs" aria-labelledby="bar-tabs-h">
      <h3 id="bar-tabs-h">Bottom bar tabs</h3>
      <p className="muted small">
        Up to {MAX_BAR_TABS} tabs, in this order, in the bottom bar on phones and narrow windows. Without Library, a More tab holds the tabs left out and Settings. The
        sidebar on wide screens always shows every tab, these first.
      </p>
      <ul className="bar-tabs-list">
        {order.map((tab) => {
          const t = TABS.find((x) => x.tab === tab)!
          const on = bar.includes(tab)
          // One tab stays picked; Library takes More's place, so it can always be added
          const locked = on ? bar.length <= 1 : full && tab !== 'library'
          const i = bar.indexOf(tab)
          return (
            <li key={tab} className={on ? 'on' : ''}>
              <label className="check">
                <input type="checkbox" checked={on} disabled={locked} onChange={() => toggle(tab)} />
                <Icon name={t.icon} size={20} />
                <span className="bar-tab-name">{t.label}</span>
              </label>
              {on ? (
                <span className="bar-tab-move">
                  <IconButton icon="arrowUp" label={`Move ${t.label} up`} disabled={i === 0} onClick={() => move(tab, -1)} />
                  <IconButton icon="arrowDown" label={`Move ${t.label} down`} disabled={i === bar.length - 1} onClick={() => move(tab, 1)} />
                </span>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
