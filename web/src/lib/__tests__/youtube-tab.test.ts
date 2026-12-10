import { describe, expect, it } from 'vitest'
import { newFeed, type Item, type VideoPos, type YouTubeMeta } from '../db'
import { ageText, buildTab, channelFeedUrl, channelInputToUrl, channelsShown, channelsOf, durationText, filterRows, isYouTubeFeed, listing, loadPrefs, statusOf, parseTakeoutCsv } from '../youtubeTab'
import { addBarTab, moreTabs, normalizeBarTabs, removeBarTab, shownBarTabs, shownTab, sidebarTabs } from '../../components/Tabs'

const A = channelFeedUrl('UCaaaaaaaaaaaaaaaaaaaaaa')
const B = channelFeedUrl('UCbbbbbbbbbbbbbbbbbbbbbb')
const item = (feedUrl: string, id: string, t: number, extra: Partial<Item> = {}): Item => ({
  id: `${feedUrl}\n${id}`,
  feedUrl,
  guid: id,
  title: `Video ${id}`,
  link: `https://www.youtube.com/watch?v=${id}`,
  contentHtml: '',
  snippet: '',
  imageUrl: null,
  author: null,
  sortTime: t,
  firstSeen: t,
  wordCount: 0,
  read: 0,
  readTime: null,
  readSynced: 0,
  saved: 0,
  ...extra,
})

describe('YouTube tab (youtubeTab.ts)', () => {
  const feeds = [newFeed(A, { title: 'Alpha', tag: 'Science' }), newFeed(B, { title: 'Beta', youtubeMusic: true }), newFeed('https://example.com/feed', { title: 'Blog', tag: 'News' })]
  const now = Date.now()
  const items = [item(A, 'aaaaaaaaaa1', now - 1000), item(B, 'bbbbbbbbbb1', now - 500), item(A, 'aaaaaaaaaa2', now - 2000), item('https://example.com/feed', 'x', now)]

  it('several groups at once: videos and Shorts of channels in any picked group', () => {
    const C = channelFeedUrl('UCcccccccccccccccccccccc')
    const fs = [newFeed(A, { title: 'Alpha', tag: 'Science' }), newFeed(B, { title: 'Beta', tag: 'Health' }), newFeed(C, { title: 'Gamma', tag: 'Music' })]
    const it2 = [item(A, 'aaaaaaaaaa1', now - 1000), item(B, 'bbbbbbbbbb1', now - 500), item(C, 'cccccccccc1', now - 100), item(C, 'cccccccccc2', now - 50, { link: 'https://www.youtube.com/shorts/cccccccccc2' })]
    const two = buildTab(fs, it2, new Map(), new Map(), ['Science', 'Music'])
    expect(two.picked).toEqual(['Music', 'Science'])
    expect(two.videos.map((r) => r.videoId)).toEqual(['cccccccccc1', 'aaaaaaaaaa1'])
    expect(two.shorts.map((r) => r.videoId)).toEqual(['cccccccccc2'])
    expect(buildTab(fs, it2, new Map(), new Map(), ['Health']).shorts).toEqual([])
  })

  it('only takes YouTube feeds, groups are their folders, videos newest first', () => {
    expect(isYouTubeFeed(A)).toBe(true)
    expect(isYouTubeFeed('https://example.com/feed')).toBe(false)
    const meta = new Map<string, YouTubeMeta>([['aaaaaaaaaa2', { id: 'aaaaaaaaaa2', duration: 61, views: 1200, isLive: false, isShort: true, at: now }]])
    const pos = new Map<string, VideoPos>([[`${A}\naaaaaaaaaa1`, { id: `${A}\naaaaaaaaaa1`, t: 30, d: 120, ts: now }]])
    const s = buildTab(feeds, items, meta, pos, [])
    expect(s.channels.map((c) => c.title).sort()).toEqual(['Alpha', 'Beta'])
    expect(s.groups).toEqual(['Science'])
    expect(s.videos.map((r) => r.videoId)).toEqual(['bbbbbbbbbb1', 'aaaaaaaaaa1'])
    expect(s.shorts.map((r) => r.videoId)).toEqual(['aaaaaaaaaa2'])
    expect(s.videos[1].duration).toBe(120)
    expect(s.videos[1].progress).toBeCloseTo(0.25)
    expect(buildTab(feeds, items, meta, pos, ['Science']).videos.map((r) => r.videoId)).toEqual(['aaaaaaaaaa1'])
    // A group that no longer exists is dropped from the pick; none left = All
    expect(buildTab(feeds, items, meta, pos, ['Gone']).picked).toEqual([])
    expect(buildTab(feeds, items, meta, pos, ['Gone', 'Science']).picked).toEqual(['Science'])
    expect(filterRows(s.videos, 'beta').map((r) => r.videoId)).toEqual(['bbbbbbbbbb1'])
  })

  it('filters by type, status and folders, and counts each choice', () => {
    const C = channelFeedUrl('UCcccccccccccccccccccccc')
    const fs = [newFeed(A, { title: 'Alpha', tag: 'Science' }), newFeed(B, { title: 'Beta', tag: 'Health' }), newFeed(C, { title: 'Gamma' })]
    const its = [
      item(A, 'aaaaaaaaaa1', now - 1000), // in progress
      item(A, 'aaaaaaaaaa2', now - 900, { read: 1 }), // watched (marked)
      item(B, 'bbbbbbbbbb1', now - 800), // unwatched
      item(B, 'bbbbbbbbbb2', now - 700, { link: 'https://www.youtube.com/shorts/bbbbbbbbbb2' }), // unwatched Short
      item(C, 'cccccccccc1', now - 600), // played to the end, channel in no folder
    ]
    const pos = new Map<string, VideoPos>([
      [`${A}\naaaaaaaaaa1`, { id: `${A}\naaaaaaaaaa1`, t: 30, d: 120, ts: now }],
      [`${C}\ncccccccccc1`, { id: `${C}\ncccccccccc1`, t: 119, d: 120, ts: now }],
    ])
    const tab = buildTab(fs, its, new Map(), pos, ['Science'])
    // `all` ignores the folder pick, `videos` keeps it
    expect(tab.all).toHaveLength(5)
    expect(tab.videos.map((r) => r.videoId)).toEqual(['aaaaaaaaaa2', 'aaaaaaaaaa1'])
    const by = (id: string) => tab.all.find((r) => r.videoId === id)!
    expect(statusOf(by('aaaaaaaaaa1'))).toBe('progress')
    expect(statusOf(by('aaaaaaaaaa2'))).toBe('watched')
    expect(statusOf(by('cccccccccc1'))).toBe('watched')
    expect(statusOf(by('bbbbbbbbbb1'))).toBe('unwatched')

    const everything = listing(tab.all, { folders: [], status: 'all', kind: 'all' })
    expect(everything.videos).toHaveLength(4)
    expect(everything.shorts.map((r) => r.videoId)).toEqual(['bbbbbbbbbb2'])
    expect(everything.statusCounts).toEqual({ all: 5, unwatched: 2, progress: 1, watched: 2 })
    expect(everything.kindCounts).toEqual({ all: 5, videos: 4, shorts: 1 })
    expect(everything.folderCounts.get('')).toBe(5)
    expect(everything.folderCounts.get('Science')).toBe(2)

    const progress = listing(tab.all, { folders: [], status: 'progress', kind: 'all' })
    expect(progress.videos.map((r) => r.videoId)).toEqual(['aaaaaaaaaa1'])
    // Folder counts follow the status filter; status counts don't follow themselves
    expect(progress.folderCounts.get('Health')).toBeUndefined()
    expect(progress.statusCounts.unwatched).toBe(2)

    const shorts = listing(tab.all, { folders: ['Health'], status: 'unwatched', kind: 'shorts' })
    expect(shorts.videos).toEqual([])
    expect(shorts.shorts.map((r) => r.videoId)).toEqual(['bbbbbbbbbb2'])
    expect(shorts.kindCounts).toEqual({ all: 2, videos: 1, shorts: 1 })

    // Picking folders leaves out channels in none
    expect(listing(tab.all, { folders: ['Science', 'Health'], status: 'all', kind: 'videos' }).videos).toHaveLength(3)
  })

  it('splits video and music channels and sorts them', () => {
    const chans = channelsOf(feeds, items, now)
    expect(channelsShown(chans, '', false, 'name').map((c) => c.title)).toEqual(['Alpha'])
    expect(channelsShown(chans, '', true, 'name').map((c) => c.title)).toEqual(['Beta'])
    expect(chans.find((c) => c.title === 'Alpha')!.recentCount).toBe(2)
  })

  it('reads Takeout subscriptions.csv', () => {
    const csv = 'Channel Id,Channel Url,Channel Title\nUCaaaaaaaaaaaaaaaaaaaaaa,http://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa,"Alpha, the channel"\n\nUCaaaaaaaaaaaaaaaaaaaaaa,x,dup\n'
    expect(parseTakeoutCsv(csv)).toEqual([{ id: 'UCaaaaaaaaaaaaaaaaaaaaaa', title: 'Alpha, the channel' }])
  })

  it('turns links, handles and ids into something to subscribe to', () => {
    expect(channelInputToUrl('@veritasium')).toBe('https://www.youtube.com/@veritasium')
    expect(channelInputToUrl('veritasium')).toBe('https://www.youtube.com/@veritasium')
    expect(channelInputToUrl('https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa')).toBe(A)
    expect(channelInputToUrl('https://www.youtube.com/playlist?list=PL123')).toBe('https://www.youtube.com/feeds/videos.xml?playlist_id=PL123')
    expect(channelInputToUrl(A)).toBe(A)
    expect(channelInputToUrl('')).toBeNull()
  })

  it('words lengths and ages as YouTube does', () => {
    expect(durationText(213)).toBe('3:33')
    expect(durationText(6383)).toBe('1:46:23')
    expect(ageText(now - 3 * 86_400_000, now)).toBe('3 days ago')
    expect(ageText(now - 3_600_000, now)).toBe('1 hour ago')
  })
})

describe('Sidebar tabs (Tabs.tsx)', () => {
  it('shows every tab but Search and Settings, the bottom bar pick first', () => {
    expect(sidebarTabs(['history', 'feeds', 'search']).map((t) => t.tab)).toEqual(['history', 'feeds', 'home', 'youtube', 'playlists', 'books', 'highlights', 'downloads'])
    expect(sidebarTabs(['home', 'feeds', 'playlists', 'settings']).some((t) => t.label === 'More' || t.tab === 'settings')).toBe(false)
  })
})

describe('Bottom bar tabs (Tabs.tsx)', () => {
  it('forces no tab, drops unknown names and caps at four (More comes after them)', () => {
    expect(normalizeBarTabs(['youtube', 'nope'])).toEqual(['youtube'])
    expect(normalizeBarTabs(['nope'])).toEqual(['home', 'feeds', 'playlists', 'search'])
    expect(normalizeBarTabs(['feeds', 'youtube', 'playlists', 'history', 'books', 'highlights'])).toEqual(['feeds', 'youtube', 'playlists', 'history'])
  })
  it('shows the picked tabs, and More holds the rest in the usual order', () => {
    expect(shownBarTabs(['home', 'books']).map((t) => t.label)).toEqual(['Home', 'Books'])
    expect(moreTabs(['home', 'feeds', 'playlists', 'search']).map((t) => t.tab)).toEqual(['youtube', 'books', 'highlights', 'downloads', 'history', 'settings'])
  })
  it('adding to a full bar moves its last tab to More; the last tab cannot be removed', () => {
    expect(addBarTab(['home', 'feeds', 'playlists', 'search'], 'books')).toEqual(['home', 'feeds', 'playlists', 'books'])
    expect(addBarTab(['home'], 'books')).toEqual(['home', 'books'])
    expect(removeBarTab(['home', 'feeds'], 'feeds')).toEqual(['home'])
    expect(removeBarTab(['home'], 'home')).toEqual(['home'])
  })
  it('turns old Audiobooks and ZIM tabs into one Books tab in the first one’s place', () => {
    expect(normalizeBarTabs(['feeds', 'zim', 'playlists', 'audiobooks', 'history'])).toEqual(['feeds', 'books', 'playlists', 'history'])
  })
  it('turns the old Library and Saved tabs into Feeds (Saved is inside Feeds now)', () => {
    expect(normalizeBarTabs(['home', 'saved', 'books', 'search'])).toEqual(['home', 'feeds', 'books', 'search'])
    expect(normalizeBarTabs(['home', 'feeds', 'saved', 'search'])).toEqual(['home', 'feeds', 'search'])
    expect(normalizeBarTabs(['library', 'saved'])).toEqual(['feeds'])
  })
  it('maps Discover to Feeds and Books subtabs to Books', () => {
    expect(shownTab('discover')).toBe('feeds')
    expect(shownTab('saved')).toBe('feeds')
    expect(shownTab('zim')).toBe('books')
    expect(shownTab('ebooks')).toBe('books')
    expect(shownTab('youtube')).toBe('youtube')
  })
})

describe('YouTube tab prefs', () => {
  const store = (v: unknown) => ({ getItem: () => JSON.stringify(v) })
  it('keeps several groups, and reads the single group older versions saved', () => {
    expect(loadPrefs(store({ groups: ['A', 'B'] })).groups).toEqual(['A', 'B'])
    expect(loadPrefs(store({ group: 'Science' })).groups).toEqual(['Science'])
    expect(loadPrefs(store({ group: null })).groups).toEqual([])
    expect(loadPrefs(store({})).groups).toEqual([])
    expect(loadPrefs(store({}))).toMatchObject({ status: 'all', kind: 'all', panel: true })
    expect(loadPrefs(store({ status: 'progress', kind: 'shorts', panel: false }))).toMatchObject({ status: 'progress', kind: 'shorts', panel: false })
    expect(loadPrefs(store({ status: 'bogus', kind: 7 }))).toMatchObject({ status: 'all', kind: 'all' })
  })
})
