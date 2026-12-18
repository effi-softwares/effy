import type { ShopBatchDTO, ShopBuyListDTO } from "@effy/shared-types"

import { api } from "@/lib/api"

/** One day's batch for this warehouse (134 B-05). No date: today on Effy's clock. */
export async function getBatch(date: string | undefined): Promise<ShopBatchDTO> {
  return api.get<ShopBatchDTO>(`/shop/v1/batch${date ? `?date=${encodeURIComponent(date)}` : ""}`)
}

/** What to buy for one day's batch, added up by product and size (134 B-06). */
export async function getBuyList(date: string | undefined, toBuyOnly: boolean): Promise<ShopBuyListDTO> {
  const params = new URLSearchParams()
  if (date) params.set("date", date)
  if (toBuyOnly) params.set("toBuyOnly", "true")
  const q = params.toString()
  return api.get<ShopBuyListDTO>(`/shop/v1/batch/buy-list${q ? `?${q}` : ""}`)
}
