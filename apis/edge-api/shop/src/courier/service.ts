// Courier: send by hand (134 B-09). Lists and Sent; the words are `WAREHOUSE_WORDS`.
import { emitMetric, metricNamespace } from "@effy/edge-shared";
import { announceOrder } from "@effy/edge-shared/live";
import { isTrackingUrl, type ShopCourierDTO } from "@effy/shared-types";

import { FulfillmentError } from "../fulfillments/types";
import * as repo from "./repository";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function addressOf(raw: Record<string, unknown> | null) {
  const a = raw ?? {};
  const s = (k: string): string => (typeof a[k] === "string" ? (a[k] as string) : "");
  const n = (k: string): string | null => (typeof a[k] === "string" ? (a[k] as string) : null);
  return {
    recipientName: s("recipientName"), phone: n("phone"), line1: s("line1"), line2: n("line2"), city: s("city"),
    region: n("region"), postalCode: s("postalCode"), country: s("country"),
  };
}

export async function readCourier(shopId: string): Promise<ShopCourierDTO> {
  const [toSend, sent] = await Promise.all([repo.readToSend(shopId), repo.readSent(shopId)]);
  return {
    toSend: toSend.map((r) => {
      const address = addressOf(r.delivery_address);
      return {
        fulfillmentId: r.fulfillment_id, orderNumber: r.order_number, paidAt: r.paid_at.toISOString(), bagCount: r.bag_count,
        recipientName: address.recipientName, address,
      };
    }),
    sent: sent.map((r) => ({
      fulfillmentId: r.fulfillment_id, orderNumber: r.order_number, sentAt: r.sent_at.toISOString(), sentBy: r.sent_by,
      trackingUrl: r.tracking_url,
    })),
  };
}

/** Sent, or a corrected link. Announces after commit; the customer is told by the repository's one notice. */
export async function markSent(
  actor: { shopId: string; staffId: string | null },
  fulfillmentId: string,
  body: Record<string, unknown>,
): Promise<void> {
  if (!UUID.test(fulfillmentId) || !actor.staffId) throw new FulfillmentError("not_found", "package not found");
  const raw = body.trackingUrl;
  const trackingUrl = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
  if (trackingUrl !== null && !isTrackingUrl(trackingUrl)) {
    throw new FulfillmentError("unprocessable", "paste the full tracking link, starting with https://", [
      { field: "trackingUrl", message: "an https:// link of at most 500 characters" },
    ], "tracking_url_invalid");
  }
  const changeId = typeof body.changeId === "string" && UUID.test(body.changeId) ? body.changeId : crypto.randomUUID();
  const out = await repo.markSent(fulfillmentId, actor.shopId, actor.staffId, trackingUrl, changeId);
  if (out.kind === "sent") emitMetric(metricNamespace(), "CourierSent", 1, { link: trackingUrl ? "yes" : "no" });
  await announceOrder(out.orderId);
}
