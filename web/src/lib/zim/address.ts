/** The host a zimit book was crawled from ("docs.site.com" for "docs.site.com/guide/"), or null for other books. */
function siteHost(mainPath: string | null): string | null {
  const first = mainPath?.split('/')[0] ?? ''
  return mainPath?.includes('/') && first.includes('.') ? first : null
}

/**
 * The address of a page as the reader shows it: relative to the book's own site. Zimit keeps pages
 * under host/path, so the site's own host is left off; a page or picture from another host keeps it.
 * Same rule as ZimWebContent.relativeUrl in the Android app.
 */
export function relativeUrl(path: string, mainPath: string | null): string {
  const host = siteHost(mainPath)
  if (host && (path === host || path.startsWith(`${host}/`))) return path.slice(host.length) || '/'
  return host && path.split('/')[0].includes('.') ? path : `/${path}`
}
