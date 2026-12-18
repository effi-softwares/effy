// Returned bags (134 B-12): the scan and the list. A package complete again is announced so spec C can put its order on
// its next delivery day (C-15).
import { emitMetric, metricNamespace } from "@effy/edge-shared";
import { announceMoves } from "@effy/edge-shared/live";
import type { LabelReadDTO, ReturnScanResultDTO, ShopReturnsDTO } from "@effy/shared-types";

import { FulfillmentError } from "../fulfillments/types";
import * as repo from "./repository";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function scan(
  actor: { shopId: string; staffId: string | null },
  body: Record<string, unknown>,
): Promise<ReturnScanResultDTO> {
  if (!actor.staffId) throw new FulfillmentError("not_found", "not found");
  const reads = Array.isArray(body.reads) ? (body.reads as Partial<LabelReadDTO>[]).slice(0, 200) : [];
  if (reads.length === 0) {
    throw new FulfillmentError("validation", "scan at least one bag", [{ field: "reads", message: "one to 200 reads" }]);
  }
  const changeId = typeof body.changeId === "string" && UUID.test(body.changeId) ? body.changeId : crypto.randomUUID();
  const out = await repo.scanReturns(actor.shopId, actor.staffId, changeId, reads);
  for (const r of out) emitMetric(metricNamespace(), "BagsReturned", 1, { outcome: r.outcome });
  const done = [...new Set(out.map((r) => r.completedPackageId).filter((x): x is string => x !== null))];
  if (done.length > 0) await announceMoves(done.map((fulfillmentId) => ({ fulfillmentId, from: "returning" })));
  return { reads: out.map(({ completedPackageId: _c, ...r }) => r) };
}

export async function list(shopId: string): Promise<ShopReturnsDTO> {
  const { coming, recent } = await repo.readReturns(shopId);
  return {
    coming: coming.map((c) => ({
      fulfillmentId: c.fulfillment_id, orderNumber: c.order_number, attempt: c.attempt, bagsExpected: c.bags_expected, bagsIn: c.bags_in,
    })),
    recent: recent.map((r) => ({
      fulfillmentId: r.fulfillment_id, orderNumber: r.order_number, attempt: r.attempt, returnedAt: r.returned_at.toISOString(),
      next: r.status === "could_not_deliver" ? "dispose" : "retry",
    })),
  };
}
