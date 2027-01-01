/**
 * The page helper on every web page: highlights and comments, shown exactly as Feeder shows them
 * on ZIM pages (lib/zim/marks.ts paints them: CSS Custom Highlights, numbered dots after the
 * words, comment cards under their paragraph or in the right margin), and the highlight toolbar
 * Feeder uses (components/HighlightPopup.tsx): four colours, Comment, and ⋯.
 *
 * Highlights are kept and synced by the background (sync.ts); this only asks for the page's and
 * tells it what changed. Built into web/extension/page.js (npm run build:extension).
 */
import { commentAt, ringOnHover } from '../lib/comments'
import { besidePlace, popupPlace } from '../lib/rightClick'
import { rangeBox } from '../lib/selectionBox'
import { isDarkPage } from '../lib/sketch'
import { highlightAt, injectMarkStyles, paintHighlights, readableRoot, scrollToRange, selectionAnchor, sketchAt, type PageMark } from '../lib/zim/marks'
import { CHANGED, HIDDEN_SITES, isPageNote, pageKeyOf, siteOf, webItemId, WEB_ITEM_PREFIX, type HighlightColor, type HighlightValue, type Message, type PageData, type PageMessage } from './shared'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any

type W = Window & { __feederPage?: boolean }

const COLORS: { id: HighlightColor; label: string; swatch: string }[] = [
  { id: 'yellow', label: 'Yellow', swatch: '#ffe066' },
  { id: 'green', label: 'Green', swatch: '#b7ebc8' },
  { id: 'blue', label: 'Blue', swatch: '#bcdcff' },
  { id: 'pink', label: 'Pink', swatch: '#f6c3e0' },
]

// Feeder's own icons (components/Icon.tsx)
const ICONS = {
  comment: 'M9 22a1 1 0 0 1-1-1v-3H4a2 2 0 0 1-2-2V4c0-1.11.9-2 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6.1l-3.7 3.71c-.2.19-.45.29-.7.29H9m1-6v3.08L13.08 16H20V4H4v12h6Z',
  moreHoriz:
    'M16 12a2 2 0 0 1 2-2 2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2m-6 0a2 2 0 0 1 2-2 2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2m-6 0a2 2 0 0 1 2-2 2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2Z',
  delete: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12M19 4h-3.5l-1-1h-5l-1 1H5v2h14V4Z',
  link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7a5 5 0 0 0-5 5 5 5 0 0 0 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1M8 13h8v-2H8v2m9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1 0 1.71-1.39 3.1-3.1 3.1h-4V17h4a5 5 0 0 0 5-5 5 5 0 0 0-5-5Z',
  listen: 'M3 9v6h4l5 5V4L7 9H3m13.5 3A4.5 4.5 0 0 0 14 8v8a4.47 4.47 0 0 0 2.5-4M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4-.91 7-4.49 7-8.77 0-4.28-3-7.86-7-8.77Z',
  summarize:
    'M7.5 5.6 10 7 8.6 4.5 10 2 7.5 3.4 5 2l1.4 2.5L5 7l2.5-1.4m12 9.8L17 14l1.4 2.5L17 19l2.5-1.4L22 19l-1.4-2.5L22 14l-2.5 1.4M22 2l-2.5 1.4L17 2l1.4 2.5L17 7l2.5-1.4L22 7l-1.4-2.5L22 2m-7.63 5.29a.996.996 0 0 0-1.41 0L1.29 18.96a.996.996 0 0 0 0 1.41l2.34 2.34c.39.39 1.02.39 1.41 0L16.7 11.05a.996.996 0 0 0 0-1.41l-2.33-2.35m-1.03 5.49-2.12-2.12 2.44-2.44 2.12 2.12-2.44 2.44Z',
} as const

const icon = (name: keyof typeof ICONS, size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${ICONS[name]}"/></svg>`

/** The toolbar's look: Feeder's tokens (top of styles.css, copied: pages don't load it) and its .hl-pop rules. */
const TOOLBAR_CSS = `
  :host { all: initial; }
  .pop, .toast { --font-ui: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; --fs-md: 14px; --fs-base: 15px; --r-sm: 8px; --r-md: 12px; --r-xl: 24px; --r-pill: 999px;
    --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-5: 24px; --control-h: 36px; --swatch: 28px; --swatch-sm: 22px;
    --surface: #fff; --surface-2: #eef4ee; --text: #191c1a; --text-2: #4f5a52; --border: #d6ddd7; --accent: #1f7a4d; --accent-ink: #fff; --accent-soft: #cdeedb; --danger: #b3261e; --bg: #fbfdf9;
    --toast-bg: #1f2a24; --toast-ink: #fff; --shadow-pop: 0 4px 24px rgba(0,0,0,.28); --shadow-lg: 0 12px 32px rgba(0,0,0,.18); }
  .pop.dark { --surface: #151a17; --surface-2: #1d231f; --text: #f0f4f1; --text-2: #b6c0ba; --border: #2f3832; --accent: #5bd08f; --accent-ink: #0b2416; --accent-soft: #1f4a33; --danger: #f2b8b5; --bg: #0f1311; }
  .pop { position: fixed; z-index: 2147483647; max-width: calc(100vw - 16px); border: 1px solid var(--border); border-radius: var(--r-xl); background: var(--surface); color: var(--text);
    box-shadow: var(--shadow-pop); outline: none; font: 400 var(--fs-md) / 1.4 var(--font-ui); box-sizing: border-box; }
  .pop *, .pop *::before { box-sizing: border-box; }
  .row { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); }
  .swatch { width: var(--swatch); height: var(--swatch); flex-shrink: 0; border-radius: var(--r-pill); border: 2px solid var(--border); padding: 0; cursor: pointer; }
  .swatch.on { outline: 2px solid var(--accent); outline-offset: 1px; }
  .swatch.small { width: var(--swatch-sm); height: var(--swatch-sm); }
  .sep { width: 1px; height: 24px; margin: 0 var(--sp-1); background: var(--border); }
  .comment { display: inline-flex; align-items: center; gap: 6px; height: var(--control-h); padding: 0 var(--sp-3); border: 0; border-radius: var(--r-pill); background: var(--accent-soft); color: var(--text);
    font: 600 var(--fs-md) var(--font-ui); cursor: pointer; }
  .comment.on { outline: 2px solid var(--accent); }
  .btn { display: grid; place-items: center; width: var(--control-h); height: var(--control-h); padding: 0; border: 0; border-radius: var(--r-pill); background: none; color: var(--text-2); cursor: pointer; }
  .btn:hover, .btn.on { background: var(--accent-soft); }
  .more { display: flex; flex-direction: column; padding: var(--sp-1) 0; border-top: 1px solid var(--border); margin-top: var(--sp-1); }
  .more button { display: flex; align-items: center; gap: var(--sp-2); height: var(--control-h); padding: 0 var(--sp-3); border: 0; background: transparent; color: var(--text); font: 500 var(--fs-md) var(--font-ui);
    text-align: left; cursor: pointer; border-radius: var(--r-sm); }
  .more button:hover { background: var(--surface-2); }
  .more button.danger { color: var(--danger); }
  .note { display: flex; flex-direction: column; align-items: stretch; gap: var(--sp-2); padding: var(--sp-1) var(--sp-3) var(--sp-3); width: min(360px, calc(100vw - 32px)); }
  textarea { width: 100%; min-height: 72px; resize: vertical; border: 1px solid var(--border); border-radius: var(--r-md); padding: var(--sp-2) 10px; background: var(--bg); color: var(--text);
    font: 400 var(--fs-base) / 1.45 var(--font-ui); outline: none; }
  textarea:focus { border-color: var(--accent); }
  .actions { display: flex; align-items: center; gap: var(--sp-2); }
  .actions .spacer { flex: 1; }
  .colors { display: flex; gap: 6px; }
  .mf { display: inline-flex; align-items: center; gap: 6px; height: var(--control-h); padding: 0 var(--sp-3); border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface); color: var(--text);
    font: 500 var(--fs-md) var(--font-ui); cursor: pointer; white-space: nowrap; }
  .mf.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .mf:disabled { opacity: .5; cursor: default; }
  .toast { position: fixed; z-index: 2147483647; left: 50%; bottom: var(--sp-5); transform: translateX(-50%); max-width: min(480px, calc(100vw - 32px)); padding: 10px var(--sp-3); border-radius: var(--r-md);
    background: var(--toast-bg); color: var(--toast-ink); font: 500 var(--fs-md) / 1.4 var(--font-ui); box-shadow: var(--shadow-lg); }
`

const w = window as W
if (!w.__feederPage && document.body && window.top === window) {
  w.__feederPage = true
  start()
}

function send<T>(msg: Message): Promise<T> {
  return chrome.runtime.sendMessage(msg).then((r: { ok: boolean; r?: T; error?: string } | undefined) => {
    if (!r?.ok) throw new Error(r?.error ?? 'Feeder page helper did not answer')
    return r.r as T
  })
}

function start() {
  let current = pageKeyOf(location.href)
  let data: PageData | null = null
  let painted = new Map<string, Range>()
  let everPainted = false

  // Our own nodes stay out of the page's text: the toolbar lives on <html>, outside <body>
  const host = document.createElement('feeder-page-helper')
  host.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483647;'
  const root = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = TOOLBAR_CSS
  root.append(style)
  document.documentElement.append(host)
  // Keys typed in the toolbar don't reach the page's own shortcuts
  for (const t of ['keydown', 'keyup', 'keypress']) host.addEventListener(t, (e) => e.stopPropagation())

  // ---- Painting

  // Hidden on this site (the side panel's eye button): nothing painted, no toolbar
  let hidden = false
  const readHidden = (list: unknown) => Array.isArray(list) && list.includes(siteOf(location.href))
  chrome.storage.local.get(HIDDEN_SITES).then((r: Record<string, unknown>) => {
    hidden = readHidden(r[HIDDEN_SITES])
    paint()
  })
  chrome.storage.onChanged.addListener((changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'local' || !(HIDDEN_SITES in changes)) return
    const was = hidden
    hidden = readHidden(changes[HIDDEN_SITES].newValue)
    if (hidden === was) return
    if (hidden) closeToolbar()
    paint()
  })

  // A note on the whole page has no place in the text
  const marksOf = (d: PageData): PageMark[] =>
    (hidden ? [] : d.highlights.filter((h) => !isPageNote(h.v))).map(({ id, v, ts }) => ({ id, text: v.text, start: v.start, prefix: v.prefix, color: v.color, note: v.note, createdAt: v.createdAt, modifiedAt: ts, ...(v.sketch ? { sketch: v.sketch } : {}) }))

  let observer: MutationObserver | null = null
  const paint = () => {
    if (!data) return
    const marks = marksOf(data)
    if (!marks.length && !everPainted) return
    everPainted = true
    observer?.disconnect()
    injectMarkStyles(document)
    painted = paintHighlights(document, marks)
    observer?.takeRecords()
    observe()
  }

  // Pages that build their text late (or rebuild it) are painted again once they settle
  let repaintTimer = 0
  let lastRepaint = 0
  const ours = (n: Node) => n instanceof Element && (n.matches('.feeder-comments, .feeder-cn-layer, .feeder-cm-layer, .feeder-sketch, feeder-page-helper') || !!n.closest('.feeder-comments, .feeder-cm-layer'))
  const observe = () => {
    if (!data?.highlights.length) return
    observer ??= new MutationObserver((records) => {
      if (records.every((r) => r.target instanceof Element && ours(r.target)) || records.every((r) => [...r.addedNodes, ...r.removedNodes].every(ours))) return
      window.clearTimeout(repaintTimer)
      repaintTimer = window.setTimeout(() => {
        // Not while text is being selected, and not more than every couple of seconds
        if (document.getSelection()?.isCollapsed === false || Date.now() - lastRepaint < 2000) return
        lastRepaint = Date.now()
        paint()
      }, 900)
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  }

  const load = async () => {
    try {
      data = await send<PageData>({ type: 'page-data', url: current })
      paint()
    } catch {
      // the extension was reloaded: this page keeps what it shows
    }
  }
  void load()

  // Single-page sites change address without loading a page
  window.setInterval(() => {
    const now = pageKeyOf(location.href)
    if (now === current) return
    current = now
    closeToolbar()
    data = null
    void load().then(() => {
      // The new page's text may come a moment later
      window.setTimeout(paint, 1500)
    })
  }, 1000)

  ringOnHover(document)

  // ---- The toolbar

  let pop: HTMLDivElement | null = null
  let follow = 0
  let toastTimer = 0

  const toast = (text: string) => {
    root.querySelector('.toast')?.remove()
    const t = document.createElement('div')
    t.className = 'toast'
    t.setAttribute('role', 'status')
    t.textContent = text
    root.append(t)
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => t.remove(), 4000)
  }

  function closeToolbar() {
    window.clearInterval(follow)
    pop?.remove()
    pop = null
    keepComment = null
  }
  /** Saves a comment typed into the open toolbar, if any; set by openToolbar. */
  let keepComment: (() => boolean) | null = null
  /** A click elsewhere, Esc or hiding: a typed comment is saved, never thrown away (Cancel discards). */
  function dismissToolbar() {
    if (!keepComment?.()) closeToolbar()
  }

  const siteName = () =>
    document.querySelector<HTMLMetaElement>('meta[property="og:site_name"]')?.content?.trim() || location.hostname.replace(/^www\./, '')
  const pageImage = () => {
    const src = document.querySelector<HTMLMetaElement>('meta[property="og:image"], meta[name="twitter:image"]')?.content?.trim()
    try {
      return src ? new URL(src, location.href).toString() : null
    } catch {
      return null
    }
  }

  /**
   * A new highlight goes with the page it was made on (`key`); on a page Feeder has as an article,
   * with that article (only while what's loaded is that page's).
   */
  const itemFields = (key: string): Pick<HighlightValue, 'item' | 'title' | 'link' | 'feed' | 'image'> => {
    const article = key === current ? data?.highlights.find((h) => !h.v.item.startsWith(WEB_ITEM_PREFIX))?.v : undefined
    if (article) return { item: article.item, title: article.title, link: article.link, feed: article.feed, image: article.image }
    return { item: webItemId(key), title: document.title.trim() || location.hostname, link: key, feed: siteName(), image: pageImage() }
  }

  const changed = () => {
    paint()
    // The side panel lists this page's highlights
    chrome.runtime.sendMessage({ type: CHANGED }).catch(() => undefined)
  }

  const saveNew = async (anchor: { start: number; text: string; prefix: string; page: string }, color: HighlightColor, note: string) => {
    // A single-page site moved on since the text was selected: the selection was of another page
    if (anchor.page !== pageKeyOf(location.href)) {
      toast('The page changed: select the text again')
      return
    }
    const id = crypto.randomUUID()
    const v: HighlightValue = { ...itemFields(anchor.page), text: anchor.text, start: anchor.start, prefix: anchor.prefix, color, note: note.trim(), createdAt: Date.now() }
    data?.highlights.push({ id, v, ts: Date.now() })
    document.getSelection()?.removeAllRanges()
    changed()
    try {
      await send({ type: 'save-highlight', id, v })
      const info = data?.sync
      if (info && !info.connected) toast('Saved in Chrome. Click the Feeder button in the toolbar to connect it to your Feeder.')
    } catch (e) {
      toast(`Couldn’t save the highlight: ${e instanceof Error ? e.message : e}`)
    }
  }

  const saveExisting = async (id: string, patch: Partial<HighlightValue>) => {
    const h = data?.highlights.find((x) => x.id === id)
    if (!h) return
    h.v = { ...h.v, ...patch }
    h.ts = Date.now()
    changed()
    await send({ type: 'save-highlight', id, v: h.v }).catch((e) => toast(`Couldn’t save: ${e instanceof Error ? e.message : e}`))
  }

  const remove = async (id: string) => {
    if (data) data.highlights = data.highlights.filter((x) => x.id !== id)
    changed()
    await send({ type: 'delete-highlight', id }).catch((e) => toast(`Couldn’t delete: ${e instanceof Error ? e.message : e}`))
  }

  const copy = async (text: string, note: string) => {
    const lines = [`“${text}”`, note ? `\n${note}` : '', `\n— ${document.title.trim()}`, current].filter(Boolean)
    await navigator.clipboard.writeText(lines.join('\n')).then(
      () => toast('Copied'),
      () => toast('Couldn’t copy'),
    )
  }

  const LAST_COLOR = 'feeder.pageHelper.lastColor'
  const lastColor = (): HighlightColor => {
    const c = localStorage.getItem(LAST_COLOR)
    return COLORS.some((x) => x.id === c) ? (c as HighlightColor) : 'yellow'
  }

  /**
   * Opens the toolbar: for selected text (`range`, follows the text) or a saved highlight (at the
   * pointer). Same parts as Feeder's: colours highlight at once, Comment opens a comment box.
   */
  function openToolbar(o: { anchor?: { start: number; text: string; prefix: string; page: string }; range?: Range; id?: string; at?: { x: number; y: number }; commenting?: boolean }) {
    closeToolbar()
    const existing = o.id ? data?.highlights.find((h) => h.id === o.id) : undefined
    if (o.id && !existing) return
    let color: HighlightColor = existing?.v.color ?? lastColor()
    let noteOpen = !!existing?.v.note || !!o.commenting
    let moreOpen = false

    const el = document.createElement('div')
    el.className = `pop${isDarkPage(document) ? ' dark' : ''}`
    el.setAttribute('role', 'toolbar')
    el.setAttribute('aria-label', existing ? 'Highlight' : 'New highlight')
    el.tabIndex = -1
    // Pressing a button keeps the text selected
    el.addEventListener('mousedown', (e) => {
      if (!existing && !noteOpen && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault()
    })
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') dismissToolbar()
    })
    root.append(el)
    pop = el
    keepComment = () => {
      const field = el.querySelector('textarea')
      const text = field?.value.trim() ?? ''
      if (!field || (existing ? text === (existing.v.note ?? '') : !text)) return false
      void pick(existing ? existing.v.color : color, text)
      return true
    }

    const pick = async (c: HighlightColor, note: string) => {
      localStorage.setItem(LAST_COLOR, c)
      closeToolbar()
      if (existing) await saveExisting(existing.id, { color: c, note: note.trim() })
      else if (o.anchor) await saveNew(o.anchor, c, note)
    }

    const render = () => {
      const note = (el.querySelector('textarea') as HTMLTextAreaElement | null)?.value ?? existing?.v.note ?? ''
      el.innerHTML = ''
      const row = document.createElement('div')
      row.className = 'row'
      for (const c of COLORS) {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = `swatch${existing?.v.color === c.id ? ' on' : ''}`
        b.style.background = c.swatch
        b.title = c.label
        b.setAttribute('aria-label', c.label)
        b.onclick = () => void pick(c.id, note)
        row.append(b)
      }
      const sep = document.createElement('span')
      sep.className = 'sep'
      const comment = document.createElement('button')
      comment.type = 'button'
      comment.className = `comment${noteOpen ? ' on' : ''}`
      comment.setAttribute('aria-expanded', String(noteOpen))
      comment.innerHTML = `${icon('comment', 18)}Comment`
      comment.onclick = () => {
        noteOpen = !noteOpen
        render()
      }
      // Read aloud from the start of this text through the rest of the page
      const listen = document.createElement('button')
      listen.type = 'button'
      listen.className = 'comment'
      listen.title = 'Listen from here'
      listen.innerHTML = `${icon('listen', 18)}Listen`
      listen.onclick = () => {
        const r = o.range?.getClientRects()[0] ?? (existing ? painted.get(existing.id)?.getClientRects()[0] : undefined)
        const at = r ? { x: r.left + Math.min(4, r.width / 2), y: r.top + r.height / 2 } : o.at
        closeToolbar()
        window.getSelection()?.removeAllRanges()
        chrome.runtime.sendMessage({ target: 'speech-start', mode: 'from-here', at }).catch(() => toast('Couldn’t start reading on this page.'))
      }
      const more = document.createElement('button')
      more.type = 'button'
      more.className = `btn${moreOpen ? ' on' : ''}`
      more.title = 'More'
      more.setAttribute('aria-label', 'More')
      more.innerHTML = icon('moreHoriz', 20)
      more.onclick = () => {
        moreOpen = !moreOpen
        render()
      }
      row.append(sep, comment, listen, more)
      el.append(row)

      if (moreOpen) {
        const menu = document.createElement('div')
        menu.className = 'more'
        menu.setAttribute('role', 'menu')
        const item = (label: string, ic: keyof typeof ICONS, fn: () => void, danger = false) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.setAttribute('role', 'menuitem')
          if (danger) b.className = 'danger'
          b.innerHTML = `${icon(ic, 18)}<span></span>`
          b.querySelector('span')!.textContent = label
          b.onclick = fn
          menu.append(b)
        }
        item('Copy text + link', 'link', () => {
          closeToolbar()
          void copy(existing?.v.text ?? o.anchor?.text ?? '', existing?.v.note ?? '')
        })
        item('Summarise this page', 'summarize', () => {
          closeToolbar()
          chrome.runtime.sendMessage({ type: 'open-panel', summarise: true }).then(
            (r: { ok?: boolean } | undefined) => !r?.ok && toast('Click the Feeder button in Chrome’s toolbar to see the summary.'),
            () => toast('Click the Feeder button in Chrome’s toolbar to see the summary.'),
          )
        })
        if (existing)
          item(
            'Delete',
            'delete',
            () => {
              closeToolbar()
              void remove(existing.id)
            },
            true,
          )
        el.append(menu)
      }

      if (noteOpen) {
        const box = document.createElement('div')
        box.className = 'note'
        const field = document.createElement('textarea')
        field.placeholder = 'Add a comment…'
        field.setAttribute('aria-label', 'Comment')
        field.rows = 3
        field.value = note
        const actions = document.createElement('div')
        actions.className = 'actions'
        if (!existing) {
          const colors = document.createElement('span')
          colors.className = 'colors'
          colors.setAttribute('role', 'radiogroup')
          colors.setAttribute('aria-label', 'Colour')
          for (const c of COLORS) {
            const b = document.createElement('button')
            b.type = 'button'
            b.setAttribute('role', 'radio')
            b.setAttribute('aria-checked', String(color === c.id))
            b.className = `swatch small${color === c.id ? ' on' : ''}`
            b.style.background = c.swatch
            b.title = c.label
            b.setAttribute('aria-label', c.label)
            b.onclick = () => {
              color = c.id
              colors.querySelectorAll('.swatch').forEach((s, i) => {
                s.classList.toggle('on', COLORS[i].id === color)
                s.setAttribute('aria-checked', String(COLORS[i].id === color))
              })
            }
            colors.append(b)
          }
          actions.append(colors)
        }
        const spacer = document.createElement('span')
        spacer.className = 'spacer'
        const cancel = document.createElement('button')
        cancel.type = 'button'
        cancel.className = 'mf'
        cancel.textContent = 'Cancel'
        cancel.onclick = () => {
          if (existing) {
            noteOpen = false
            render()
          } else closeToolbar()
        }
        const ok = document.createElement('button')
        ok.type = 'button'
        ok.className = 'mf primary'
        ok.textContent = existing?.v.note ? 'Save' : 'Comment'
        const okEnabled = () => (ok.disabled = !existing ? !field.value.trim() : field.value.trim() === (existing.v.note ?? ''))
        okEnabled()
        field.oninput = okEnabled
        ok.onclick = () => void pick(existing ? existing.v.color : color, field.value)
        field.onkeydown = (e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !ok.disabled) void pick(existing ? existing.v.color : color, field.value)
        }
        actions.append(spacer, cancel, ok)
        box.append(field, actions)
        el.append(box)
      }
      place()
      ;(noteOpen ? el.querySelector('textarea') : existing ? el : null)?.focus()
    }

    const place = () => {
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      const win = { width: window.innerWidth, height: window.innerHeight }
      const target = o.range ?? (existing ? painted.get(existing.id) : undefined)
      const box = target ? rangeBox(target) : null
      const at = o.at ? popupPlace(o.at, size, win) : box ? besidePlace(box, size, win) : null
      if (!at) {
        el.style.visibility = 'hidden'
        return
      }
      el.style.visibility = ''
      el.style.left = `${at.left}px`
      el.style.top = `${at.top}px`
    }
    render()
    // Selected text: the toolbar follows it as the page scrolls
    if (o.range) follow = window.setInterval(place, 120)
  }

  // Selecting text opens the toolbar beside it
  let selTimer = 0
  const editable = (n: Node | null) => {
    const e = n instanceof Element ? n : n?.parentElement
    return !!e?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
  }
  const onSelect = () => {
    window.clearTimeout(selTimer)
    selTimer = window.setTimeout(() => {
      const sel = document.getSelection()
      if (hidden || !sel || sel.isCollapsed || !sel.rangeCount) return
      if (pop && (pop.querySelector('textarea') || pop.getAttribute('aria-label') === 'Highlight')) return
      const range = sel.getRangeAt(0)
      if (editable(range.commonAncestorContainer) || !document.body.contains(range.commonAncestorContainer)) return
      const anchor = selectionAnchor(document)
      if (!anchor) return
      openToolbar({ anchor: { ...anchor, page: pageKeyOf(location.href) }, range: range.cloneRange() })
    }, 10)
  }
  document.addEventListener('mouseup', (e) => {
    if (e.composedPath().includes(host)) return
    onSelect()
  })
  document.addEventListener('keyup', (e) => e.shiftKey && onSelect())
  // The selection went away (a click elsewhere): close, unless a comment is being written
  document.addEventListener('selectionchange', () => {
    if (!pop || pop.getAttribute('aria-label') !== 'New highlight' || pop.querySelector('textarea')) return
    if (document.getSelection()?.isCollapsed !== false) closeToolbar()
  })
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (pop && !e.composedPath().includes(host) && (pop.getAttribute('aria-label') === 'Highlight' || pop.querySelector('textarea'))) dismissToolbar()
    },
    true,
  )

  // A click on a highlight, its number or its comment opens it
  document.addEventListener(
    'click',
    (e) => {
      if (hidden || e.composedPath().includes(host)) return
      if (document.getSelection()?.isCollapsed === false) return
      const target = e.target as Element | null
      if (target?.closest?.('a[href]')) return
      const card = commentAt(target)
      if (card?.dataset.hl) {
        e.preventDefault()
        e.stopPropagation()
        openToolbar({ id: card.dataset.hl, at: { x: e.clientX, y: e.clientY }, commenting: true })
        return
      }
      const id = sketchAt(target) ?? highlightAt(document, e.clientX, e.clientY, painted)
      if (id) openToolbar({ id, at: { x: e.clientX, y: e.clientY } })
    },
    true,
  )

  // ---- From the background and the side panel

  chrome.runtime.onMessage.addListener((msg: PageMessage, _sender: unknown, reply: (r: unknown) => void) => {
    if (msg?.type === CHANGED) {
      // Not while a comment is being written: it would close the box
      if (!pop?.querySelector('textarea')) void load()
      return false
    }
    if (msg?.type === 'scroll-to') {
      const r = painted.get(msg.id)
      if (r) {
        scrollToRange(document, r)
        const card = document.querySelector<HTMLElement>(`.feeder-comment[data-hl="${CSS.escape(msg.id)}"]`)
        card?.classList.add('active')
        window.setTimeout(() => card?.classList.remove('active'), 1600)
      }
      reply({ ok: !!r })
      return false
    }
    if (msg?.type === 'page-text') {
      const main = readableRoot(document) ?? document.body
      // The side panel finds the article in the page's HTML (Readability); the text is the fallback
      reply({ url: pageKeyOf(location.href), title: document.title.trim() || location.hostname, text: main.innerText || main.textContent || '', html: document.documentElement.outerHTML })
      return false
    }
    return false
  })
}
