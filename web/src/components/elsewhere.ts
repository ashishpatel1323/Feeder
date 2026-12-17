import { useEffect, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { elsewhere, publishShelf, readElsewhere, type CatalogBook, type CatalogKind } from '../lib/libraryCatalog'
import type { BookStatus } from '../lib/shelfMarks'
import type { IconName } from './Icon'
import type { CoverFit, ShelfItem } from './Shelf'

/**
 * The Books tabs' part of the shared library (lib/libraryCatalog.ts): says what this device has,
 * and returns shelf items for what only other devices have, so every device lists the same books.
 * [books] undefined = not read yet (nothing is said). [complete] = false while Dropbox couldn't be
 * read, so books missing from the list aren't taken off the other devices' shelves.
 */
export function useSharedShelf(
  kind: CatalogKind,
  books: CatalogBook[] | undefined,
  complete: boolean,
  opts: {
    /** When this device last read Dropbox in full, or null: older word from other devices about Dropbox is ignored */
    listedAt: number | null
    coverIcon: IconName
    coverFit?: CoverFit
    signedIn: boolean
    problem: string | null
    toast: (m: string) => void
    onRefresh?: () => void
    statusOf?: (id: string) => BookStatus | undefined
    progressOf?: (id: string) => number | undefined
  },
): ShelfItem[] {
  const sig = books ? JSON.stringify(books) : ''
  useEffect(() => {
    if (books) void publishShelf(kind, books, complete).catch((e) => console.warn('Could not note the shelf for sync', e))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, sig, complete])
  const rows = useLiveQuery(() => db.catalog.where('kind').equals(kind).toArray(), [kind]) ?? []
  if (!books) return []
  const here = new Set(books.map((b) => b.id))
  return elsewhere(rows, kind, here, undefined, undefined, opts.signedIn ? opts.listedAt : null).map((b): ShelfItem => {
    const open = () => {
      if (!b.inDropbox) opts.toast(`${b.title} is only on your other devices. There, pick Upload to Dropbox from its ⋮ menu, and it shows up here too.`)
      else if (!opts.signedIn) opts.toast(`${b.title} is in Dropbox. Sign in to Dropbox here (the cloud button above) to open it.`)
      else if (opts.problem) opts.toast(opts.problem)
      else {
        opts.toast(`Looking for ${b.title} in Dropbox…`)
        opts.onRefresh?.()
      }
    }
    const status = opts.statusOf?.(b.id)
    return {
      key: `elsewhere:${b.id}`,
      title: b.title,
      subtitle: b.author || undefined,
      detail: b.inDropbox && b.holders.length ? 'Also on other devices' : undefined,
      cover: null,
      coverFit: opts.coverFit,
      coverIcon: opts.coverIcon,
      where: b.inDropbox ? 'cloud' : 'elsewhere',
      size: b.size,
      progress: opts.progressOf?.(b.id),
      status: status ?? 'new',
      sortAt: b.ts,
      onOpen: open,
      actions: [],
    }
  })
}

/** Title and author that other devices read from the files themselves (lib/libraryCatalog.ts readElsewhere), by book id. */
export function useReadElsewhere(kind: CatalogKind): Map<string, { title: string; author: string }> {
  const rows = useLiveQuery(() => db.catalog.where('kind').equals(kind).toArray(), [kind])
  return useMemo(() => readElsewhere(rows ?? [], kind), [rows, kind])
}
