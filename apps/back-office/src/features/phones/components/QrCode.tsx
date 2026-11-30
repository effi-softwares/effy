import qrcode from "qrcode-generator"

const QUIET = 4

/** A QR code a phone's camera reads: always dark on white, with its quiet zone, in either appearance. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const qr = qrcode(0, "M")
  qr.addData(value)
  qr.make()
  const n = qr.getModuleCount()
  let path = ""
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + QUIET} ${y + QUIET}h1v1h-1z`
  const size = n + QUIET * 2
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="size-44 shrink-0 rounded-lg border bg-white"
    >
      <path d={path} fill="#000" />
    </svg>
  )
}
