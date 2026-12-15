type Box = [left: number, top: number, right: number, bottom: number]

/**
 * Where a range shows in the app's window, also from inside a page's (scaled) iframe. Only the part
 * inside the window counts; null when none of it is.
 */
export function rangeBox(range: Range): Box | null {
  const own = range.startContainer.ownerDocument?.defaultView
  if (!own) return null
  const frame = own.frameElement as HTMLElement | null
  const host = frame?.ownerDocument.defaultView ?? own
  const at = frame?.getBoundingClientRect()
  const scale = at && frame?.offsetWidth ? at.width / frame.offsetWidth : 1
  let box: Box | null = null
  for (const r of range.getClientRects()) {
    if (!r.width || !r.height) continue
    const left = (at?.left ?? 0) + r.left * scale
    const top = (at?.top ?? 0) + r.top * scale
    const right = left + r.width * scale
    const bottom = top + r.height * scale
    if (right <= 0 || bottom <= 0 || left >= host.innerWidth || top >= host.innerHeight) continue
    box = box ? [Math.min(box[0], left), Math.min(box[1], top), Math.max(box[2], right), Math.max(box[3], bottom)] : [left, top, right, bottom]
  }
  return box
}

/** The same for the Android app, which places its toolbar over the web view: counts the page's pinch zoom. */
export function selectionBox(range: Range): Box | null {
  const box = rangeBox(range)
  const own = range.startContainer.ownerDocument?.defaultView
  const vv = (own?.frameElement?.ownerDocument.defaultView ?? own)?.visualViewport
  if (!box || !vv) return box
  const [left, top, right, bottom] = box.map((v, i) => (v - (i % 2 ? vv.offsetTop : vv.offsetLeft)) * vv.scale) as Box
  return right <= 0 || bottom <= 0 || left >= vv.width * vv.scale || top >= vv.height * vv.scale ? null : [left, top, right, bottom]
}
