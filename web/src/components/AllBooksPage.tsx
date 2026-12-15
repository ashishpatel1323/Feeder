import { useCallback, useEffect } from 'react'
import { isAudioName } from '../lib/audiobooks/library'
import { useAudiobooksListing } from './AudiobooksPage'
import { useEbooksListing } from './EbooksPage'
import { useMediaLibrary, useMediaItems } from './PlayerPage'
import { LibraryListing, useShelfPrefs, type ListingProps } from './Shelf'
import { rememberBookCount, type BookTab } from './Tabs'
import { useZimListing } from './ZimPage'

/**
 * Books > All (#/allbooks): ebooks, audiobooks, ZIM sites and the Player's files on one shelf, so
 * one pair of circles says where everything is. Each item keeps its own tab's actions. Same as
 * Android's All tab.
 */
export function AllBooksPage(p: {
  onEbook: (id: string) => void
  onAudiobook: (id: string) => void
  onZim: (id: string) => void
  onPlayer: (page: string) => void
  onMenu?: () => void
  toast: (m: string) => void
}) {
  const prefs = useShelfPrefs('allbooks')
  const ebooks = useEbooksListing({ onOpen: p.onEbook, toast: p.toast })
  const audiobooks = useAudiobooksListing({ onOpen: p.onAudiobook, toast: p.toast })
  const zim = useZimListing({ onOpen: p.onZim, toast: p.toast })
  const media = useMediaLibrary(p.toast)
  const files = useMediaItems(media, media.all ?? [], p.onPlayer, true)

  const parts: [BookTab, string, ListingProps][] = [
    ['ebooks', 'Ebook', ebooks],
    ['audiobooks', 'Audiobook', audiobooks],
    ['zim', 'ZIM', zim],
  ]
  const counts = { ebooks: ebooks.items.length, audiobooks: audiobooks.items.length, zim: zim.items.length, player: files.length }
  const loading = !!ebooks.loading || !!audiobooks.loading || !!zim.loading || media.all === undefined
  useEffect(() => {
    if (loading) return
    for (const [tab, n] of Object.entries(counts)) rememberBookCount(tab as BookTab, n)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, counts.ebooks, counts.audiobooks, counts.zim, counts.player])

  const refreshEach = [ebooks.onRefresh, audiobooks.onRefresh, zim.onRefresh, media.refresh]
  const onDropFiles = useCallback(
    (list: File[]) => {
      const zims = list.filter((f) => /\.zim$/i.test(f.name))
      const audio = list.filter((f) => isAudioName(f.name))
      const books = list.filter((f) => !zims.includes(f) && !audio.includes(f))
      if (zims.length) zim.onDropFiles?.(zims)
      if (audio.length) audiobooks.onDropFiles?.(audio)
      if (books.length) ebooks.onDropFiles?.(books)
    },
    [zim, audiobooks, ebooks],
  )

  return (
    <LibraryListing
      bookTab="allbooks"
      title="All books"
      prefs={prefs}
      items={[
        ...parts.flatMap(([tab, kind, l]) => l.items.map((i) => ({ ...i, key: `${tab}:${i.key}`, kindLabel: kind }))),
        ...files.map((i) => ({ ...i, key: `player:${i.key}` })),
      ]}
      problem={ebooks.problem ?? audiobooks.problem ?? zim.problem}
      emptyIcon="book"
      emptyText="No books yet. Add ebooks, audiobooks or whole websites (ZIM files) from this device, or sign in to Dropbox to see what is there."
      addLabel="Add"
      addActions={[
        ...ebooks.addActions.map((a) => ({ ...a, label: 'Add ebooks…' })),
        ...audiobooks.addActions.map((a) => ({ ...a, label: a.icon === 'folder' ? 'Add an audiobook folder…' : 'Add audiobook files…' })),
        ...zim.addActions,
      ]}
      dropboxFolder=""
      signedIn={ebooks.signedIn}
      toast={p.toast}
      onMenu={p.onMenu}
      onRefresh={() => refreshEach.forEach((r) => r?.())}
      refreshLabel="Check Dropbox for new books"
      refreshing={ebooks.refreshing || audiobooks.refreshing || media.busy}
      loading={loading}
      jobs={parts.flatMap(([tab, , l]) => (l.jobs ?? []).map((j) => ({ ...j, key: `${tab}:${j.key}` })))}
      extra={zim.extra}
      footer={zim.footer}
      onDropFiles={onDropFiles}
    >
      {ebooks.children}
      {audiobooks.children}
      {zim.children}
    </LibraryListing>
  )
}
