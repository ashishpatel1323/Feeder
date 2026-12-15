/**
 * Where a range shows on screen, in CSS pixels of the app's web view (left, top, right, bottom):
 * the app opens its highlight toolbar beside it. Counts the page's pinch zoom and, for ebooks, the
 * chapter's own (scaled) iframe. Only the part on screen counts; null when none of it is.
 */
export function selectionBox(range: Range): [number, number, number, number] | null {
  const own = range.startContainer.ownerDocument?.defaultView
  if (!own) return null
  const frame = own.frameElement as HTMLElement | null
  const host = frame?.ownerDocument.defaultView ?? own
  const at = frame?.getBoundingClientRect()
  const scale = at && frame?.offsetWidth ? at.width / frame.offsetWidth : 1
  const vv = host.visualViewport
  const zoom = vv?.scale ?? 1
  const x = (v: number) => ((at?.left ?? 0) + v * scale - (vv?.offsetLeft ?? 0)) * zoom
  const y = (v: number) => ((at?.top ?? 0) + v * scale - (vv?.offsetTop ?? 0)) * zoom
  const width = (vv?.width ?? host.innerWidth) * zoom
  const height = (vv?.height ?? host.innerHeight) * zoom
  let box: [number, number, number, number] | null = null
  for (const r of range.getClientRects()) {
    if (!r.width || !r.height) continue
    const [left, top, right, bottom] = [x(r.left), y(r.top), x(r.right), y(r.bottom)]
    if (right <= 0 || bottom <= 0 || left >= width || top >= height) continue
    box = box ? [Math.min(box[0], left), Math.min(box[1], top), Math.max(box[2], right), Math.max(box[3], bottom)] : [left, top, right, bottom]
  }
  return box
}
