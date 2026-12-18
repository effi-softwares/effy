import type { CourierSentRequest, ShopCourierDTO } from "@effy/shared-types"

import { api } from "@/lib/api"

/** Packed courier parcels to send by hand, and those sent in the last two weeks (134 B-09). */
export async function getCourier(): Promise<ShopCourierDTO> {
  return api.get<ShopCourierDTO>("/shop/v1/courier")
}

/** Mark a courier package sent (or correct its tracking link once sent). */
export async function markSent(fulfillmentId: string, trackingUrl: string | null): Promise<void> {
  const body: CourierSentRequest = { trackingUrl, changeId: crypto.randomUUID() }
  await api.post(`/shop/v1/fulfillments/${encodeURIComponent(fulfillmentId)}/courier-sent`, body)
}
