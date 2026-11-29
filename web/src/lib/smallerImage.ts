/**
 * The address of a smaller version of a picture, for image hosts that resize on request.
 *
 * Feeds link pictures at full size: Wired 3334 px (1.4 MB), YourStory 2.9 MB, AWS blogs 5600 px.
 * A tile needs a few hundred pixels, and these hosts serve the same picture at the asked width
 * (30–50 KB). Same rules as the Android app's SmallerImageUrl.kt.
 */
export function smallerImageUrl(url: string, width: number): string | null {
  if (width <= 0 || !/^https?:\/\//.test(url)) return null
  // Feeds sometimes leave HTML escapes in links ("&#038;" for "&")
  const u = url.replace(/&#038;/g, '&').replace(/&amp;/g, '&')
  const host = u.match(/^https?:\/\/([^/?#:]+)/)?.[1]?.toLowerCase()
  if (!host) return null
  let out: string | null = null
  if (CONDE.test(u)) out = conde(u, width)
  else if (u.includes('/cdn-cgi/image/')) out = cloudflare(u, width)
  else if (host.endsWith('googleusercontent.com') || host.endsWith('ggpht.com')) out = google(u, width)
  else if (host === 'substackcdn.com' && u.includes('/image/fetch/')) out = substack(u, width)
  else if (host.endsWith('brightspotcdn.com')) out = brightspot(u, width)
  else if (/^i\d?\.ytimg\.com$/.test(host)) out = youtube(u, width)
  else if (host === 'image.theregister.com') out = param(u, 'width', width)
  else if (WP_HOSTS.has(host) || host.endsWith('.files.wordpress.com') || /^i\d\.wp\.com$/.test(host)) out = wordpress(u, width)
  else if (host.endsWith('.imgix.net') || host === 'images.yourstory.com' || u.includes('ixlib=')) out = param(u, 'w', width)
  return out && out !== url ? out : null
}

const CONDE = /\/photos\/[0-9a-f]+\/master\/(pass|w_\d+[^/]*)\//
const WP_HOSTS = new Set(['platform.theverge.com', 'techcrunch.com'])

function replaceGroup(u: string, m: RegExpMatchArray, groupText: string, value: string): string {
  const start = (m.index ?? 0) + m[0].indexOf(groupText)
  return u.slice(0, start) + value + u.slice(start + groupText.length)
}

function conde(u: string, width: number): string | null {
  const m = u.match(CONDE)
  if (!m) return null
  const now = Number(m[1].match(/w_(\d+)/)?.[1] ?? NaN)
  if (now <= width) return null
  return replaceGroup(u, m, m[1], `w_${width},c_limit`)
}

function cloudflare(u: string, width: number): string | null {
  const m = u.match(/\/cdn-cgi\/image\/([^/]*)\//)
  if (!m) return null
  const opts = m[1].split(',').filter(Boolean)
  const isWidth = (o: string) => o.startsWith('width=') || o.startsWith('w=')
  const now = Number(opts.find(isWidth)?.split('=')[1] ?? NaN)
  if (now <= width) return null
  return replaceGroup(u, m, m[1], [`width=${width}`, ...opts.filter((o) => !isWidth(o))].join(','))
}

function google(u: string, width: number): string | null {
  // "…/s1600/name.jpg" or "…/w640-h360/name.jpg"
  const seg = u.match(/\/(s\d+|w\d+-h\d+)(-[^/]*)?\/(?=[^/]+$)/)
  if (seg) {
    const now = Number(seg[1].match(/\d+/)![0])
    return now <= width ? null : u.slice(0, seg.index) + `/w${width}/` + u.slice((seg.index ?? 0) + seg[0].length)
  }
  // "…=w528-h297-n-nu" or "…=s900-c-k-no"
  const tail = u.match(/=([swh]\d+[^/=]*)$/)
  if (tail) {
    const now = Number(tail[1].match(/\d+/)![0])
    return now <= width ? null : u.slice(0, tail.index) + `=w${width}`
  }
  return null
}

function substack(u: string, width: number): string | null {
  const start = u.indexOf('/image/fetch/') + '/image/fetch/'.length
  const end = u.indexOf('/http', start)
  if (end < 0) return null
  const opts = u.slice(start, end).split(',')
  const now = Number(opts.find((o) => o.startsWith('w_'))?.slice(2) ?? NaN)
  if (now <= width) return null
  const kept = opts.filter((o) => !o.startsWith('w_') && !o.startsWith('c_'))
  // "$s_!abc!" (a signature) stays first
  const sig = kept.filter((o) => o.startsWith('$s_'))
  const rest = kept.filter((o) => !o.startsWith('$s_'))
  return u.slice(0, start) + [...sig, `w_${width}`, 'c_limit', ...rest].join(',') + u.slice(end)
}

function brightspot(u: string, width: number): string | null {
  const m = u.match(/\/resize\/(\d+)\//)
  if (!m || Number(m[1]) <= width) return null
  return u.slice(0, m.index) + `/resize/${width}/` + u.slice((m.index ?? 0) + m[0].length)
}

function youtube(u: string, width: number): string | null {
  const m = u.match(/\/(maxresdefault|sddefault|hq720)(\.jpg|\.webp)/)
  if (!m) return null
  const name = width <= 480 ? 'hqdefault' : width <= 640 && m[1] !== 'sddefault' ? 'sddefault' : null
  return name ? replaceGroup(u, m, m[1], name) : null
}

function wordpress(u: string, width: number): string | null {
  // Already cropped or resized by the site: leave it
  if (/[?&](resize|fit)=/.test(u)) return null
  return param(u, 'w', width)
}

/** Sets query parameter [name] to [width], unless it already asks for that or less. */
function param(u: string, name: string, width: number): string | null {
  const hashAt = u.indexOf('#') < 0 ? u.length : u.indexOf('#')
  const base = u.slice(0, hashAt)
  const hash = u.slice(hashAt)
  const m = base.match(new RegExp(`([?&])${name}=(\\d+)`))
  if (m) {
    if (Number(m[2]) <= width) return null
    return base.slice(0, m.index) + `${m[1]}${name}=${width}` + base.slice((m.index ?? 0) + m[0].length) + hash
  }
  const sep = base.includes('?') ? (base.endsWith('?') || base.endsWith('&') ? '' : '&') : '?'
  return `${base}${sep}${name}=${width}${hash}`
}
