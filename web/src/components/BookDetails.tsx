import { useLiveQuery } from 'dexie-react-hooks'
import { Fragment, useEffect, useState } from 'react'
import { DETAIL_FIELDS, GENRES, lookUpDetails, setDetails, type BookDetails, type FoundDetails } from '../lib/bookMeta'
import { db } from '../lib/db'
import { Modal } from './Dialogs'
import { Icon } from './Icon'
import type { ShelfItem } from './Shelf'

export type DetailsKind = 'ebook' | 'audiobook' | 'zim' | 'media'

/** Which fields each kind of book has, in order. Same as Android's BookDetailsSheet. */
const FIELDS: Record<DetailsKind, (keyof BookDetails)[]> = {
  ebook: ['t', 'a', 'g', 'se', 'sn'],
  audiobook: ['t', 'a', 'nr', 'g', 'se', 'sn'],
  zim: ['t', 'g', 'src'],
  media: ['t', 'a', 'g'],
}
const LABEL: Record<keyof BookDetails, string> = {
  t: 'Title',
  a: 'Author',
  g: 'Genre',
  se: 'Series',
  sn: 'Number',
  nr: 'Narrator',
  src: 'Source',
}

/**
 * "Edit details": title, author, genre, series, narrator or source for one book, on every device.
 * What you type wins over what the file says; an empty field shows the file's again. The file in
 * Dropbox is never changed. "Look up online" offers what Open Library and Google Books know.
 */
export function BookDetailsSheet({ item, onClose, toast }: { item: ShelfItem; onClose: () => void; toast: (m: string) => void }) {
  const d = item.details!
  const saved = useLiveQuery(async () => (await db.bookMeta.get(d.key)) ?? null, [d.key])
  const zim = d.kind === 'zim'
  // A ZIM's genre is its category: your own words, offered again from the other ZIMs
  const usedGenres =
    useLiveQuery(async () => [...new Set((await db.bookMeta.toArray()).filter((r) => r.key.startsWith('zim:') === zim).map((r) => r.g).filter((g): g is string => !!g))], [zim]) ?? []
  const [form, setForm] = useState<BookDetails | null>(null)
  const [found, setFound] = useState<FoundDetails[] | null>(null)
  const [looking, setLooking] = useState(false)
  useEffect(() => {
    if (form === null && saved !== undefined) setForm(saved ? { ...saved } : {})
  }, [saved, form])
  const fields = FIELDS[d.kind]
  const placeholder = (f: keyof BookDetails) => (f === 't' ? d.fileTitle : f === 'a' ? d.fileAuthor || '' : f === 'g' ? (zim ? 'Work docs, Reference…' : 'Self-help, Fiction…') : f === 'sn' ? '1' : '')
  const set = (f: keyof BookDetails, v: string) => setForm((x) => ({ ...(x ?? {}), [f]: v }))
  const genres = zim ? usedGenres : [...new Set([...GENRES, ...usedGenres])]

  const lookUp = async () => {
    setLooking(true)
    const q = [form?.t || d.fileTitle, form?.a || d.fileAuthor].filter(Boolean).join(' ')
    const r = await lookUpDetails(q).catch(() => [])
    setFound(r)
    setLooking(false)
  }
  const use = (f: FoundDetails) => {
    setForm((x) => ({
      ...(x ?? {}),
      ...(f.title ? { t: f.title } : {}),
      ...(f.author && fields.includes('a') ? { a: f.author } : {}),
      ...(f.genre && fields.includes('g') ? { g: f.genre } : {}),
    }))
    setFound(null)
  }
  const save = async (next: BookDetails) => {
    const picked: BookDetails = {}
    for (const f of DETAIL_FIELDS) if (fields.includes(f) && next[f]?.trim()) picked[f] = next[f]
    // Typing the file's own title back isn't a change
    if (picked.t === d.fileTitle) delete picked.t
    if (picked.a && picked.a === d.fileAuthor) delete picked.a
    await setDetails(d.key, picked)
    toast(Object.keys(picked).length ? 'Details saved' : 'Back to what the file says')
    onClose()
  }

  return (
    <Modal title="Edit details" onClose={onClose}>
      {form === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <form
          className="details-form"
          onSubmit={(e) => {
            e.preventDefault()
            void save(form)
          }}
        >
          {fields.map((f) =>
            f === 'sn' ? null : (
              <Fragment key={f}>
                <label className={`details-field${f === 'se' ? ' details-series' : ''}`}>
                  <span>{zim && f === 'g' ? 'Category' : LABEL[f]}</span>
                  {f === 'se' ? (
                    <span className="details-row">
                      <input value={form.se ?? ''} placeholder="Not in a series" onChange={(e) => set('se', e.target.value)} />
                      <input className="details-no" value={form.sn ?? ''} placeholder="#" inputMode="decimal" aria-label="Number in the series" onChange={(e) => set('sn', e.target.value)} />
                    </span>
                  ) : (
                    <input value={form[f] ?? ''} placeholder={placeholder(f)} list={f === 'g' ? 'details-genres' : undefined} onChange={(e) => set(f, e.target.value)} autoFocus={f === 't'} />
                  )}
                </label>
                {f === 'g' ? (
                  <div className="details-genres" role="group" aria-label="Pick a genre">
                    {(zim ? usedGenres : GENRES.filter((g) => g !== 'Other')).map((g) => (
                      <button key={g} type="button" className={`chip${form.g === g ? ' on' : ''}`} aria-pressed={form.g === g} onClick={() => set('g', form.g === g ? '' : g)}>
                        {g}
                      </button>
                    ))}
                  </div>
                ) : null}
              </Fragment>
            ),
          )}
          <datalist id="details-genres">
            {genres.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>

          {d.kind !== 'zim' ? (
            <div className="details-lookup">
              <button type="button" className="mf-btn" onClick={() => void lookUp()} disabled={looking}>
                <Icon name="search" size={18} />
                {looking ? 'Looking up…' : 'Look up online'}
              </button>
              {d.onCover ? (
                <button type="button" className="mf-btn" onClick={() => (onClose(), d.onCover?.())}>
                  <Icon name="image" size={18} />
                  Cover from the Internet
                </button>
              ) : null}
            </div>
          ) : null}
          {found ? (
            found.length ? (
              <div className="lib-list details-found">
                {found.map((f, n) => (
                  <button key={n} type="button" className="lib-row" onClick={() => use(f)}>
                    <span className="lib-text">
                      <span className="lib-title">{[f.title, f.author].filter(Boolean).join(' · ')}</span>
                      <span className="lib-desc">{[f.genre ? `Genre: ${f.genre}` : 'No genre', f.year, f.from].filter(Boolean).join(' · ')}</span>
                      {f.subjects.length ? <span className="lib-desc small">{f.subjects.join(', ')}</span> : null}
                    </span>
                    <span className="mf-btn">Use</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted">Nothing found. Try changing the title or author first.</p>
            )
          ) : null}

          <p className="muted small">Saved in Feeder and synced to your other devices. The file itself isn’t changed.</p>
          <div className="details-actions">
            {saved ? (
              <button type="button" className="mf-btn" onClick={() => void save({})}>
                Reset to file
              </button>
            ) : null}
            <span className="spacer" />
            <button type="button" className="mf-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="mf-btn primary">
              Save
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
