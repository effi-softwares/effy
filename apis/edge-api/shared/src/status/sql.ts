// The facts `packageStatus` needs, for many packages in one round trip, shared by orders, shop and driver (134): the
// package's own stored state, and - for a cancelled one - why its order was cancelled. Nothing else: no round, hub,
// hold or arrival table decides where a package is.

export const PACKAGE_STATUS_FACTS = `
  SELECT sf.id::text AS package_id,
         sf.status   AS shop_status,
         CASE
           WHEN sf.status <> 'withdrawn' THEN NULL
           WHEN EXISTS (SELECT 1 FROM public.shop_fulfillment o2 WHERE o2.order_id = sf.order_id AND o2.status = 'cant_supply')
             THEN 'cant_supply'
           ELSE COALESCE((SELECT r.actor_kind FROM public.refund r
                           WHERE r.order_id = sf.order_id AND r.kind = 'cancellation'
                           ORDER BY r.created_at LIMIT 1), 'back_office')
         END AS cancel_cause
    FROM public.shop_fulfillment sf
   WHERE sf.id = ANY($1::uuid[])
`;

export interface PackageStatusFactsRow {
  package_id: string;
  shop_status: string;
  /** For a withdrawn package: `cant_supply` (another part could not be supplied) or the cancellation refund's actor. */
  cancel_cause: string | null;
}
