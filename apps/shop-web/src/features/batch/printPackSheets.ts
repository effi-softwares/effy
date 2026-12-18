import {
  STORAGE_CLASSES,
  STORAGE_CLASS_WORDS,
  WAREHOUSE_WORDS,
  type ShopPickListDTO,
  type ShopPickListsDTO,
} from "@effy/shared-types"

import { lineCodes } from "@/features/fulfillment/codes"
import { deliveredByText } from "@/features/fulfillment/orderConsole"
import { api } from "@/lib/api"

/** A day's batch (today when no date), or one package (134 B-07). */
export type PackSheetsFor = { date?: string } | { fulfillmentId: string }

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)

/** Every pack sheet for the day or the package: every page, never capped. */
export async function fetchPackSheets(which: PackSheetsFor): Promise<ShopPickListDTO[]> {
  const out: ShopPickListDTO[] = []
  let after: string | null = null
  do {
    const params = new URLSearchParams(
      "fulfillmentId" in which ? { fulfillmentId: which.fulfillmentId } : which.date ? { date: which.date } : {},
    )
    if (after) params.set("after", after)
    const page: ShopPickListsDTO = await api.get<ShopPickListsDTO>(`/shop/v1/pick-lists?${params.toString()}`)
    out.push(...page.lists)
    after = page.next
  } while (after)
  return out
}

/** One package's sheet: its lines by storage, a tick box each, and what is not on the shelf marked to buy. */
export function renderPackSheet(doc: ShopPickListDTO): string {
  const row = (l: ShopPickListDTO["lines"][number]) => {
    const name = esc(l.variantLabel ? `${l.name} - ${l.variantLabel}` : l.name)
    const buy = l.toBuy
      ? `<div style="font-size:12px;font-weight:600;margin-top:2px">${esc(WAREHOUSE_WORDS.notOnShelf)}: ${l.toBuy}</div>`
      : ""
    return (
      `<tr><td style="padding:8px 0;border-bottom:1px solid #ddd;vertical-align:top">☐</td>` +
      `<td style="padding:8px;border-bottom:1px solid #ddd">${name}${buy}</td>` +
      `<td style="padding:8px;border-bottom:1px solid #ddd;font-family:monospace;vertical-align:top">${esc(lineCodes(l.variantCode ?? null, l.sku))}</td>` +
      `<td style="padding:8px 0;border-bottom:1px solid #ddd;text-align:right;vertical-align:top">${l.quantity}</td></tr>`
    )
  }
  const rows = STORAGE_CLASSES.map((zone) => ({ zone, lines: doc.lines.filter((l) => (l.storageClass ?? "ambient") === zone) }))
    .filter((g) => g.lines.length > 0)
    .map(
      (g) =>
        `<tr><th colspan="4" style="text-align:left;padding:14px 0 4px;font-size:12px;letter-spacing:.04em">${esc(STORAGE_CLASS_WORDS[g.zone].toUpperCase())}</th></tr>` +
        g.lines.map(row).join(""),
    )
    .join("")
  return (
    `<section style="page-break-after:always">` +
    `<h1 style="font-size:18px;margin:0 0 4px">Pack sheet · <span style="font-family:monospace">${esc(doc.orderNumber)}</span></h1>` +
    `<p style="color:#666;margin:0 0 16px">${esc(doc.customerName)} · ${esc(deliveredByText(doc.deliveredBy))}</p>` +
    `<table style="width:100%;border-collapse:collapse">${rows}</table>` +
    `</section>`
  )
}

/** Opens the print dialog with one sheet per package. Returns how many were printed (0: nothing, or the window was blocked). */
export function printSheets(docs: readonly ShopPickListDTO[], title: string): number {
  if (docs.length === 0) return 0
  const w = window.open("", "_blank", "width=720,height=900")
  if (!w) return 0
  w.document.write(
    `<!doctype html><title>${esc(title)}</title><body style="font:14px system-ui;margin:32px">` +
      docs.map(renderPackSheet).join("") +
      `</body>`,
  )
  w.document.close()
  w.focus()
  w.print()
  return docs.length
}

/** Fetches and prints every sheet for the day or the package. `found` > 0 with `printed` 0: the print window was blocked. */
export async function printPackSheets(which: PackSheetsFor): Promise<{ found: number; printed: number }> {
  const docs = await fetchPackSheets(which)
  return { found: docs.length, printed: printSheets(docs, "Pack sheets") }
}

/** Blocked print window: the one sentence every print path says. */
export const PRINT_BLOCKED = "Your browser blocked the print window. Allow pop-ups for this site and try again."
