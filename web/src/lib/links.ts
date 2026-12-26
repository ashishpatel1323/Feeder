/**
 * A link to one place in the app (a book, a channel, a playlist), for "Copy link" in ⋮ menus: on
 * the web app it opens that place when pasted in the address bar or kept as a bookmark. The
 * Android app puts the same places on the home screen ("Add to Home screen").
 */
export const appLink = (hash: string): string => `${window.location.origin}${window.location.pathname}${hash}`

export async function copyLink(hash: string, toast?: (m: string) => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(appLink(hash))
    toast?.('Link copied')
  } catch {
    toast?.("Couldn't copy the link")
  }
}
