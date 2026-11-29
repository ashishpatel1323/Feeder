import { useState } from 'react'
import { smallerImageUrl } from '../lib/smallerImage'

/**
 * A tile or thumbnail picture, asked for at about the size it's shown (see smallerImageUrl):
 * a 30–50 KB picture instead of a 1–3 MB original. If the smaller one fails, the picture itself
 * is tried, then [onError].
 */
export function TileImage({ src, width, className, eager, onError }: { src: string; width: number; className?: string; eager?: boolean; onError?: () => void }) {
  const small = smallerImageUrl(src, width)
  // The address that failed, so a new src gets a fresh try
  const [failed, setFailed] = useState<string | null>(null)
  const useSmall = small != null && failed !== small
  return (
    <img
      className={className}
      src={useSmall ? small : src}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => (useSmall ? setFailed(small) : onError?.())}
    />
  )
}
