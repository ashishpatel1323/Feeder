import { useSyncExternalStore } from 'react'
import { formatBytes } from '../lib/offline'
import { Icon } from './Icon'
import type { ShelfItem, Where } from './Shelf'

/**
 * Which part of a shelf shows: all of it, one part of the two circles (only here, in both, only in
 * Dropbox), one whole circle (everything on this device, everything in Dropbox), or what is only on
 * other devices. Android's WhereCircles.kt has the same ones.
 */
export type Show = 'all' | 'here' | 'both' | 'cloud' | 'device' | 'dropbox' | 'elsewhere'
export const SHOWS: readonly Show[] = ['all', 'here', 'both', 'cloud', 'device', 'dropbox', 'elsewhere']

const PARTS: Record<Show, readonly Where[]> = {
  all: ['device', 'both', 'cloud', 'elsewhere'],
  here: ['device'],
  both: ['both'],
  cloud: ['cloud'],
  device: ['device', 'both'],
  dropbox: ['both', 'cloud'],
  elsewhere: ['elsewhere'],
}

export const inShow = (show: Show, where: Where) => PARTS[show].includes(where)

/** The filter in force: a remembered one with nothing left in it shows everything instead. */
export const activeShow = (items: { where: Where }[], show: Show): Show => (items.some((i) => inShow(show, i.where)) ? show : 'all')

/* "Upload all" and "Download all": one at a time, going on while other pages are open. */

interface Bulk {
  id: 'upload' | 'download'
  done: number
  total: number
  stop: boolean
}
let bulk: Bulk | null = null
const listeners = new Set<() => void>()
const setBulk = (b: Bulk | null) => {
  bulk = b
  listeners.forEach((l) => l())
}
const useBulk = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => bulk,
    () => null,
  )

async function runAll(id: Bulk['id'], items: ShelfItem[]) {
  if (bulk) return
  const runs = items.flatMap((i) => i.actions.filter((a) => a.id === id).map((a) => a.run))
  setBulk({ id, done: 0, total: runs.length, stop: false })
  try {
    for (const run of runs) {
      if (bulk!.stop) break
      await run()
      setBulk({ ...bulk!, done: bulk!.done + 1 })
    }
  } finally {
    setBulk(null)
  }
}

/**
 * Where the books are, as two overlapping circles that are also the filter: this device and Dropbox
 * share some books, so all three parts always show, 0 included. Press a part to see just that part,
 * a circle's total for all of that circle, and either again for everything. What only other devices
 * have is in neither circle, so it stands beside them.
 */
export function WhereCircles(p: { items: ShelfItem[]; show: Show; setShow: (s: Show) => void; signedIn: boolean; toast: (m: string) => void }) {
  const running = useBulk()
  const count = (s: Show) => p.items.filter((i) => inShow(s, i.where)).length
  const show = activeShow(p.items, p.show)
  const button = (s: Show, cls: string, label: string, hint: string, total = false) => {
    const n = count(s)
    return (
      <button type="button" className={`${cls}${show === s ? ' on' : ''}${n ? '' : ' zero'}`} aria-pressed={show === s} disabled={!n} title={show === s ? 'Show everything' : hint} onClick={() => p.setShow(show === s ? 'all' : s)}>
        {total ? (
          <>
            {label} <b>{n}</b>
          </>
        ) : (
          <>
            <b>{n}</b> <span>{label}</span>
          </>
        )}
      </button>
    )
  }
  const can = (id: Bulk['id'], s: Show) => p.items.filter((i) => inShow(s, i.where) && i.actions.some((a) => a.id === id))
  const size = (l: ShelfItem[]) => formatBytes(l.reduce((sum, i) => sum + i.size, 0))
  const uploads = can('upload', 'here')
  const downloads = show === 'cloud' ? can('download', 'cloud') : []
  const away = count('elsewhere')
  return (
    <div className="where">
      <div className="where-top">
        <div className="where-sets" role="group" aria-label="Where your books are">
          <div className="where-totals">
            {button('device', 'where-total device', 'On this device', 'Show everything on this device', true)}
            {button('dropbox', 'where-total dropbox', 'In Dropbox', 'Show everything in Dropbox', true)}
          </div>
          <div className={`where-circles show-${show}`}>
            <i className="set device" />
            <i className="set dropbox" />
            <i className="set both" />
            {button('here', 'where-part', 'Only here', 'Show what is only on this device')}
            {button('both', 'where-part', 'In both', 'Show what is on this device and in Dropbox')}
            {button('cloud', 'where-part', 'Only in Dropbox', 'Show what is only in Dropbox')}
          </div>
        </div>
        {away ? (
          <button type="button" className={`where-away${show === 'elsewhere' ? ' on' : ''}`} aria-pressed={show === 'elsewhere'} onClick={() => p.setShow(show === 'elsewhere' ? 'all' : 'elsewhere')}>
            <b>
              <Icon name="laptop" size={20} /> {away}
            </b>
            <span>Only on other devices</span>
            <span>Not in Dropbox</span>
          </button>
        ) : null}
      </div>
      {running ? (
        <p className="where-tip" role="status">
          <Icon name={running.id} size={20} />
          <span>
            <b>
              {running.id === 'upload' ? 'Uploading' : 'Downloading'} {Math.min(running.done + 1, running.total)} of {running.total}
            </b>
            {running.stop ? 'Stops after this one' : 'Keep Feeder open until it is done'}
          </span>
          <button type="button" className="mf-btn" disabled={running.stop} onClick={() => setBulk({ ...running, stop: true })}>
            Stop
          </button>
        </p>
      ) : downloads.length ? (
        <p className="where-tip">
          <Icon name="cloud" size={20} />
          <span>
            <b>{downloads.length} only in Dropbox</b>
            {size(downloads)} to download
          </span>
          <button type="button" className="mf-btn" onClick={() => void runAll('download', downloads)}>
            {downloads.length > 1 ? 'Download all' : 'Download'}
          </button>
        </p>
      ) : uploads.length && (show === 'all' || show === 'here' || show === 'device') ? (
        <p className="where-tip warn">
          <Icon name="cloudOff" size={20} />
          <span>
            <b>{uploads.length} not in Dropbox</b>
            Only on this device, {size(uploads)}
          </span>
          <button type="button" className="mf-btn" onClick={() => (p.signedIn ? void runAll('upload', uploads) : p.toast('Sign in to Dropbox first: the crossed-out cloud at the top of the page'))}>
            {uploads.length > 1 ? 'Upload all' : 'Upload'}
          </button>
        </p>
      ) : null}
    </div>
  )
}
