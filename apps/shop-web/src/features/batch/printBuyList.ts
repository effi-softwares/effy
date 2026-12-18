import {
  STORAGE_CLASS_WORDS,
  WAREHOUSE_WORDS,
  type ShopBuyListDTO,
  type StorageClass,
} from "@effy/shared-types"

/** The buy list's order: frozen first, then chilled, then room temperature (the server sends rows in this order). */
export const BUY_LIST_ORDER: readonly StorageClass[] = ["frozen", "chilled", "ambient"]

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)

/** The buy list as one printed page: warehouse, day, whether it is final, when it was printed, then rows by storage. */
export function renderBuyList(
  list: ShopBuyListDTO,
  head: { warehouse: string; day: string; stateLine: string; printedAt: string },
): string {
  const groups = BUY_LIST_ORDER.map((zone) => ({ zone, rows: list.rows.filter((r) => r.storage === zone) }))
    .filter((g) => g.rows.length > 0)
    .map(
      (g) =>
        `<tr><th colspan="4" style="text-align:left;padding:14px 0 4px;font-size:12px;letter-spacing:.04em">${esc(STORAGE_CLASS_WORDS[g.zone].toUpperCase())}</th></tr>` +
        g.rows
          .map((r) => {
            const name = esc(r.sizeLabel ? `${r.productName} - ${r.sizeLabel}` : r.productName)
            const buy = `${r.toBuy}${r.unknownLines > 0 ? ` · ${esc(WAREHOUSE_WORDS.checkShelf)}` : ""}`
            return (
              `<tr><td style="padding:6px 0;border-bottom:1px solid #ddd">☐ ${name}</td>` +
              `<td style="padding:6px;border-bottom:1px solid #ddd;font-family:monospace">${esc(r.sku ?? "")}</td>` +
              `<td style="padding:6px;border-bottom:1px solid #ddd;text-align:right">${r.quantity}</td>` +
              `<td style="padding:6px 0;border-bottom:1px solid #ddd;text-align:right">${buy}</td></tr>`
            )
          })
          .join(""),
    )
    .join("")
  return (
    `<h1 style="font-size:18px;margin:0 0 4px">Buy list · ${esc(head.warehouse)} · ${esc(head.day)}</h1>` +
    `<p style="color:#666;margin:0 0 16px">${esc(head.stateLine)} · Printed ${esc(head.printedAt)}</p>` +
    `<table style="width:100%;border-collapse:collapse"><tr>` +
    `<th style="text-align:left">Product</th><th style="text-align:left">SKU</th><th style="text-align:right">Quantity</th><th style="text-align:right">To buy</th></tr>` +
    `${groups}</table>`
  )
}

/** Opens the print dialog with the buy list. False when the window was blocked. */
export function printBuyList(html: string, title: string): boolean {
  const w = window.open("", "_blank", "width=720,height=900")
  if (!w) return false
  w.document.write(`<!doctype html><title>${esc(title)}</title><body style="font:14px system-ui;margin:32px">${html}</body>`)
  w.document.close()
  w.focus()
  w.print()
  return true
}
