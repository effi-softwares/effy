// Returned bags (134 B-12, research R7): bags coming back to the warehouse that packed them after a failed delivery
// (spec C puts a package in `returning`), scanned in here. Every read goes through the ONE read writer (`recordReads`,
// surface `shop_web`, step `return`) and every accepted bag through the ONE hand-over writer (`recordHandovers`, step
// `return`). When every live bag of a package is back, the package is `returned`, in the same transaction - and (135)
// spec C's one completion runs in it too (`afterReturnScan`): the order moves to its next delivery day when every
// package is back, a could-not-deliver order's package becomes "Could not deliver", return stops close.

import { query, withTransaction, type Queryable } from "@effy/edge-shared";
import { recordHandovers, recordReads, resolveCode, type ResolvedParcel } from "@effy/edge-shared/labels";
import { afterReturnScan, type AfterReturn } from "@effy/edge-shared/routing";
import type { LabelReadDTO, ReadOutcome } from "@effy/shared-types";

import { appendEvent } from "../fulfillments/repository";

/** How far back "Returned" reaches. */
export const RETURNED_RECENT_DAYS = 14;

/** Live bags of a package and how many have a return hand-over since it last went `returning`. */
const BAGS_BACK = `
SELECT (SELECT count(*)::int FROM public.package_parcel pp WHERE pp.shop_fulfillment_id = $1 AND pp.voided_at IS NULL) AS expected,
       (SELECT count(DISTINCT h.parcel_id)::int FROM public.package_handover h
          JOIN public.package_parcel pp ON pp.id = h.parcel_id AND pp.voided_at IS NULL
         WHERE h.shop_fulfillment_id = $1 AND h.step = 'return'
           AND h.recorded_at >= COALESCE((SELECT max(fe.occurred_at) FROM public.fulfillment_event fe
                                            WHERE fe.shop_fulfillment_id = $1 AND fe.event_type = 'state_changed'
                                              AND fe.to_status = 'returning'), '-infinity')) AS back
`;

async function bagsBack(db: Queryable, packageId: string): Promise<{ expected: number; back: number }> {
  const r = (await db.query<{ expected: number; back: number }>(BAGS_BACK, [packageId])).rows[0];
  return { expected: r?.expected ?? 0, back: r?.back ?? 0 };
}

export interface ScanResult {
  clientReadId: string;
  outcome: ReadOutcome;
  orderNumber: string | null;
  packageComplete: boolean;
  /** Set when this scan brought the package's last bag back. */
  completedPackageId: string | null;
}

export interface ScanOutcome {
  results: ScanResult[];
  /** 135: what the completion did (retried orders, packages to dispose, drivers whose return stops closed). */
  after: AfterReturn;
}

export async function scanReturns(
  shopId: string,
  staffId: string,
  changeId: string,
  reads: ReadonlyArray<Partial<LabelReadDTO>>,
  now: Date = new Date(),
): Promise<ScanOutcome> {
  return withTransaction(async (tx) => {
    // Which bags are already back since their package went out again: a repeat scan counts once.
    const alreadyBack = new Set<string>();
    for (const r of reads) {
      if (typeof r?.raw !== "string") continue;
      const res = await resolveCode(tx, r.raw.trim().slice(0, 64));
      if (res?.kind !== "parcel") continue;
      const hit = await tx.query(
        `SELECT 1 FROM public.package_handover h
          WHERE h.parcel_id = $1 AND h.step = 'return'
            AND h.recorded_at >= COALESCE((SELECT max(fe.occurred_at) FROM public.fulfillment_event fe
                                             WHERE fe.shop_fulfillment_id = $2 AND fe.event_type = 'state_changed'
                                               AND fe.to_status = 'returning'), '-infinity')
          LIMIT 1`,
        [res.parcelId, res.packageId],
      );
      if ((hit.rowCount ?? 0) > 0) alreadyBack.add(res.parcelId);
    }

    const judge = (bag: ResolvedParcel): ReadOutcome => {
      if (bag.shopId !== shopId) return "belongs_elsewhere";
      if (alreadyBack.has(bag.parcelId)) return "already_counted";
      if (bag.packageStatus !== "returning") return "not_on_this_work";
      return "accepted";
    };
    const recorded = await recordReads(tx, { actor: { kind: "shop_staff", staffId }, surface: "shop_web", step: "return", reads, judge });

    const accepted = recorded.filter((r) => r.serverOutcome === "accepted" && r.resolved?.kind === "parcel");
    const allowed = new Map(accepted.map((r) => [(r.resolved as ResolvedParcel).parcelId, (r.resolved as ResolvedParcel).packageId]));
    await recordHandovers(tx, {
      step: "return",
      actor: { kind: "shop_staff", staffId },
      changeId,
      parcels: [...allowed.keys()].map((parcelId) => ({ parcelId, method: "scan" as const })),
      allowed,
    });

    const completed = new Set<string>();
    for (const packageId of new Set(allowed.values())) {
      for (const r of accepted.filter((a) => (a.resolved as ResolvedParcel).packageId === packageId)) {
        await appendEvent(tx, { fulfillmentId: packageId, actorStaffId: staffId, eventType: "bag_returned", detail: (r.resolved as ResolvedParcel).code });
      }
      const { expected, back } = await bagsBack(tx, packageId);
      if (expected > 0 && back >= expected) {
        const moved = await tx.query(
          `UPDATE public.shop_fulfillment SET status = 'returned', state_changed_at = now(), updated_at = now()
            WHERE id = $1 AND shop_id = $2 AND status = 'returning'`,
          [packageId, shopId],
        );
        if ((moved.rowCount ?? 0) > 0) {
          await appendEvent(tx, { fulfillmentId: packageId, actorStaffId: staffId, eventType: "state_changed", fromStatus: "returning", toStatus: "returned" });
          completed.add(packageId);
        }
      }
    }

    const after = await afterReturnScan(tx, [...completed], now);

    const out: ScanResult[] = [];
    for (const r of recorded) {
      const bag = r.resolved?.kind === "parcel" ? r.resolved : null;
      let complete = false;
      if (bag) {
        const b = completed.has(bag.packageId) ? null : await bagsBack(tx, bag.packageId);
        complete = b === null || (b.expected > 0 && b.back >= b.expected);
      }
      out.push({
        clientReadId: r.clientReadId,
        outcome: r.serverOutcome,
        orderNumber: bag && bag.shopId === shopId ? bag.orderNumber : null,
        packageComplete: r.serverOutcome === "accepted" || r.serverOutcome === "already_counted" ? complete : false,
        completedPackageId: bag && completed.has(bag.packageId) ? bag.packageId : null,
      });
    }
    return { results: out, after };
  });
}

export interface ComingRow {
  fulfillment_id: string;
  order_number: string;
  attempt: number;
  bags_expected: number;
  bags_in: number;
}

export interface RecentRow {
  fulfillment_id: string;
  order_number: string;
  attempt: number;
  returned_at: Date;
  status: string;
  /** 135: the order reached the attempts limit - its goods are disposed of. */
  could_not_deliver: boolean;
}

/**
 * 135: the order's failed drops (`delivery_attempt`) - a package also comes back without an attempt (a route ended, a
 * bag missing elsewhere), so its moves to `returning` are not the count.
 */
const ATTEMPT = `(SELECT count(*)::int FROM public.delivery_attempt da WHERE da.order_id = sf.order_id)`;

export async function readReturns(shopId: string): Promise<{ coming: ComingRow[]; recent: RecentRow[] }> {
  const [coming, recent] = await Promise.all([
    query<{ fulfillment_id: string; order_number: string; attempt: number }>(
      `SELECT sf.id::text AS fulfillment_id, o.order_number, ${ATTEMPT} AS attempt
         FROM public.shop_fulfillment sf JOIN public."order" o ON o.id = sf.order_id
        WHERE sf.shop_id = $1::uuid AND sf.status = 'returning'
        ORDER BY sf.state_changed_at, o.order_number`,
      [shopId],
    ),
    query<RecentRow>(
      `SELECT sf.id::text AS fulfillment_id, o.order_number, ${ATTEMPT} AS attempt, sf.status,
              o.could_not_deliver_at IS NOT NULL AS could_not_deliver,
              (SELECT max(fe.occurred_at) FROM public.fulfillment_event fe
                WHERE fe.shop_fulfillment_id = sf.id AND fe.event_type = 'state_changed' AND fe.to_status = 'returned') AS returned_at
         FROM public.shop_fulfillment sf JOIN public."order" o ON o.id = sf.order_id
        WHERE sf.shop_id = $1::uuid
          AND EXISTS (SELECT 1 FROM public.fulfillment_event fe
                       WHERE fe.shop_fulfillment_id = sf.id AND fe.event_type = 'state_changed' AND fe.to_status = 'returned'
                         AND fe.occurred_at > now() - make_interval(days => $2))
        ORDER BY returned_at DESC, sf.id`,
      [shopId, RETURNED_RECENT_DAYS],
    ),
  ]);
  const withBags: ComingRow[] = [];
  for (const c of coming.rows) {
    const b = await bagsBack({ query }, c.fulfillment_id);
    withBags.push({ ...c, bags_expected: b.expected, bags_in: b.back });
  }
  return { coming: withBags, recent: recent.rows };
}
