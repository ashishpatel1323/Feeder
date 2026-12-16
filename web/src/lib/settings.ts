import type { HomeGroup, HomeLayout, HomeSize, HomeSort } from './home'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, setKv } from './db'
import { isListLayout, type ListLayout } from './listLayout'

export type Grouping = 'none' | 'date' | 'feed' | 'tag' | 'length' | 'site'
export type Sorting = 'newest' | 'oldest' | 'shortest' | 'longest'
/** The Show tabs above the list: a single choice. */
export type ShowFilter = 'unread' | 'all' | 'saved' | 'downloaded'

export interface Settings {
  grouping: Grouping
  sorting: Sorting
  show: ShowFilter
  /** How the item list draws its rows (View chip, keys 1 to 5), everywhere the shared list is used. */
  layout: ListLayout
  /** Today chip: only items from today. */
  today: boolean
  collapsedGroups: string[]
  snippetLines: number
  showThumbnails: boolean
  markReadOnOpen: boolean
  refreshMinutes: number
  theme: 'system' | 'light' | 'dark' | 'paper'
  /**
   * Reading text size (px) for articles, ebooks and ZIM pages on this device; null = the
   * device's default (see readerTextSize). Kept on this device only: a size right for a tablet
   * is wrong for a phone.
   */
  readerTextSize: number | null
  /** Bold the start of every word in the reader ("fast reading"). */
  fastReading: boolean
  /** Comments on highlights show on the page without a tap (articles, ZIM pages); off = small bubbles. */
  showComments: boolean
  readAloudRate: number
  readAloudVoice: string
  readAloudAutoContinue: boolean
  /** Speed reading in the player: show the current word big, with a focus letter. */
  readAloudShowWord: boolean
  /** Run the natural (Kokoro) voice on the GPU where WebGPU exists: faster, bigger download. */
  /** Replaces readAloudKokoroGpu (off by default), so saved settings pick up the new default. */
  readAloudKokoroUseGpu: boolean
  /** Ebook chapters after the one being read aloud to speak ahead with the natural voice. */
  bookAudioAhead: number
  /** Delete a chapter's prepared audio once reading moves past it. */
  bookAudioDeletePlayed: boolean
  /** Mac app: speak the phone's next ebook chapters with the natural voice into Dropbox (macBookAudio.ts). */
  macBookAudio: boolean
  /** Audiobook transcripts: chapters to transcribe ahead of where the book plays (WHOLE_BOOK = 1000: all) */
  transcribeAhead: number
  summaryProvider: 'none' | 'openai'
  /** OpenAI-compatible base URL, e.g. https://api.openai.com/v1 or http://localhost:11434/v1 for Ollama. */
  summaryBaseUrl: string
  summaryApiKey: string
  summaryModel: string
  /** YouTube transcript summaries: Claude Code on the Mac ('local', the default) or Claude cloud (videoSummary.ts). */
  videoSummaryClaude: 'local' | 'cloud'
  /** Offline mode: use only what is saved here, no network (offline.ts), even with internet. */
  offlineMode: boolean
  /** When Offline mode was switched on (epoch ms), for the banner's "since"; 0 when unknown or off. */
  offlineSince: number
  /** Home page (feed tiles): how tiles are grouped, sorted and sized. */
  homeGroup: HomeGroup
  homeSort: HomeSort
  homeSize: HomeSize
  homeLayout: HomeLayout
  /** Folders folded in the Home list view. */
  homeFolded: string[]
}

export const DEFAULT_SETTINGS: Settings = {
  grouping: 'none',
  sorting: 'newest',
  show: 'unread',
  // The classic thumbnail list with the reader beside it, as before layouts existed
  layout: 'column',
  today: false,
  collapsedGroups: [],
  snippetLines: 2,
  showThumbnails: true,
  markReadOnOpen: true,
  refreshMinutes: 30,
  theme: 'system',
  readerTextSize: null,
  fastReading: false,
  showComments: true,
  readAloudRate: 1,
  readAloudVoice: '',
  readAloudAutoContinue: true,
  readAloudShowWord: false,
  // On by default; Kokoro falls back to the processor where WebGPU is missing
  readAloudKokoroUseGpu: true,
  bookAudioAhead: 3,
  bookAudioDeletePlayed: true,
  macBookAudio: true,
  transcribeAhead: 1,
  summaryProvider: 'none',
  summaryBaseUrl: 'http://localhost:11434/v1',
  summaryApiKey: '',
  summaryModel: 'llama3.2',
  videoSummaryClaude: 'local',
  offlineMode: false,
  offlineSince: 0,
  homeGroup: 'folders',
  homeSort: 'latest',
  homeSize: 'm',
  homeLayout: 'tiles',
  homeFolded: [],
}

const KEY = 'settings'

const GROUPINGS: Grouping[] = ['none', 'date', 'feed', 'tag', 'length', 'site']
const SHOWS: ShowFilter[] = ['unread', 'all', 'saved', 'downloaded']

/**
 * Merges stored settings over the defaults and migrates the old list filters:
 * the chips Unread only / Saved / Today / Short reads / Read became Show (Unread, All, Saved)
 * plus a Today chip, and Group by Status went away.
 */
export function normalizeSettings(stored: Record<string, unknown> | undefined): Settings {
  // textSize / samePage: the old text size (stored by every settings change, so not a real choice) and Same page
  const { filters, readAloudKokoroGpu: _oldGpu, textSize: _oldSize, samePage: _oldSame, ...rest } = (stored ?? {}) as Partial<Settings> & { filters?: unknown; readAloudKokoroGpu?: unknown; textSize?: unknown; samePage?: unknown }
  const s: Settings = { ...DEFAULT_SETTINGS, ...rest }
  if (Array.isArray(filters) && !(stored && 'show' in stored)) {
    const old = filters as string[]
    s.show = old.includes('saved') ? 'saved' : old.includes('unread') && !old.includes('read') ? 'unread' : 'all'
    s.today = old.includes('today')
  }
  if (s.videoSummaryClaude !== 'cloud') s.videoSummaryClaude = 'local'
  if (!SHOWS.includes(s.show)) s.show = DEFAULT_SETTINGS.show
  if (!GROUPINGS.includes(s.grouping)) s.grouping = 'date'
  if (!isListLayout(s.layout)) s.layout = DEFAULT_SETTINGS.layout
  s.today = Boolean(s.today)
  if (typeof s.readerTextSize !== 'number' || !Number.isFinite(s.readerTextSize)) s.readerTextSize = null
  else s.readerTextSize = clampTextSize(s.readerTextSize)
  return s
}

export const TEXT_SIZE_MIN = 12
export const TEXT_SIZE_MAX = 32
export const clampTextSize = (n: number) => Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, Math.round(n)))

/**
 * The default reading size for this device (px). Phones 18 (about 60 letters a line on a 400 px
 * screen), tablets 20 (held further away, lines capped anyway), desktop and laptop 18.
 */
export function deviceTextSize(): number {
  if (typeof window === 'undefined') return 18
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
  const short = Math.min(window.screen?.width ?? window.innerWidth, window.screen?.height ?? window.innerHeight)
  return coarse && short >= 600 ? 20 : 18
}

/** The reading size in use on this device (px). */
export function readerTextSize(s: Pick<Settings, 'readerTextSize'>): number {
  return s.readerTextSize ?? deviceTextSize()
}

export function useSettings(): Settings {
  const stored = useLiveQuery(() => db.kv.get(KEY), [])
  return normalizeSettings(stored?.value as Record<string, unknown> | undefined)
}

export async function getSettings(): Promise<Settings> {
  const stored = await db.kv.get(KEY)
  return normalizeSettings(stored?.value as Record<string, unknown> | undefined)
}

/** No connection, or Offline mode switched on: nothing should go to the network. */
export async function offlineNow(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  return (await getSettings()).offlineMode
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const current = await getSettings()
  // Offline mode remembers when it was switched on, for the banner's "Offline since"
  if (patch.offlineMode === true && !current.offlineMode) patch = { offlineSince: Date.now(), ...patch }
  if (patch.offlineMode === false) patch = { ...patch, offlineSince: 0 }
  await setKv(KEY, { ...current, ...patch })
}
