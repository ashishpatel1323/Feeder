import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

/** QR code of the add-device link, drawn here (the link holds the sync key, so it never leaves the device). */
export function SyncQr({ link, size = 220 }: { link: string; size?: number }) {
  const { path, count } = useMemo(() => {
    const qr = qrcode(0, 'L')
    qr.addData(link)
    qr.make()
    const n = qr.getModuleCount()
    let d = ''
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`
      }
    }
    return { path: d, count: n + 8 }
  }, [link])
  return (
    <svg
      className="sync-qr"
      role="img"
      aria-label="QR code of the add-device link"
      width={size}
      height={size}
      viewBox={`0 0 ${count} ${count}`}
      shapeRendering="crispEdges"
    >
      <rect width={count} height={count} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}
