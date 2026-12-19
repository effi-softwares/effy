// A review driver's demo work (135, research R17; C-24): while their set is on, each review driver always has one demo
// route - one pickup at their set's demo warehouse and three drops in the demo postcode, built from demo orders made for
// it (review `demo_work`, packages with bags, Ready). Written through the routing store, marked with the set; the step
// writers tell no customer, count no attempt and refund nothing on it. A finished or idle route ends its demo set
// (`endDoneDemoSets`) and the next pass builds a fresh one. Nothing of one set reaches the other.

import { melbourneDate, type ReviewSet } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { insertRoute } from "../routing/store";
import { demoPlace, ensureDemoCatalogue, reviewCustomerOf, writeDemoOrder } from "./demo-work";

const DROPS = [
  { name: "Ava Wilson", line1: "4 Demo Lane", note: "Leave at the front door" },
  { name: "Noah Clarke", line1: "18 Sample Street", note: null },
  { name: "Mia Jensen", line1: "27 Example Road", note: null },
];

/** The demo routes a pass built, per driver. */
export async function ensureDemoRoutes(tx: Queryable, set: ReviewSet, now: Date): Promise<string[]> {
  const place = await demoPlace(tx, set);
  const customerId = await reviewCustomerOf(tx, set);
  if (!place || !customerId) return [];
  const drivers = (
    await tx.query<{ id: string; van_id: string | null }>(
      `SELECT d.id::text, vh.vehicle_id::text AS van_id
         FROM public.review_account ra
         JOIN public.driver d ON d.id = ra.driver_id AND d.status = 'active'
         LEFT JOIN public.vehicle_holding vh ON vh.driver_id = d.id AND vh.ended_at IS NULL
        WHERE ra.set_key = $1 AND ra.driver_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.review_demo_set s WHERE s.driver_id = d.id AND s.ended_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM public.route r WHERE r.driver_id = d.id AND r.status IN ('planned', 'started'))
        ORDER BY d.id
        FOR UPDATE OF ra`,
      [set],
    )
  ).rows;
  if (drivers.length === 0) return [];
  const items = await ensureDemoCatalogue(tx, place.shopId);
  const point = (
    await tx.query<{ lat: string; lng: string }>(`SELECT latitude::text AS lat, longitude::text AS lng FROM public.shop WHERE id = $1`, [place.shopId])
  ).rows[0];
  const built: string[] = [];
  for (const d of drivers) {
    if (!d.van_id || !point) continue;
    const orders: string[] = [];
    for (const [i, who] of DROPS.entries()) {
      const made = await writeDemoOrder(tx, {
        customerId,
        kind: "demo_work",
        place,
        recipient: who,
        lines: [{ item: items[i % items.length]!, quantity: 1 }, { item: items[(i + 3) % items.length]!, quantity: 1 }],
        placedAt: now,
        packageStatus: "ready_for_pickup",
        deliveryDate: melbourneDate(now),
      });
      orders.push(made.orderId);
    }
    const route = await insertRoute(tx, {
      runId: null,
      driverId: d.id,
      vanId: d.van_id,
      start: { lat: Number(point.lat), lng: Number(point.lng) },
      startKind: "quarters",
      lengthKm: 6,
      minutes: 35,
      grams: 6000,
      chilled: true,
      frozen: false,
      reviewSet: set,
      stops: [{ kind: "pickup", shopId: place.shopId }, ...orders.map((orderId) => ({ kind: "drop" as const, orderId }))],
    });
    await tx.query(`INSERT INTO public.review_demo_set (driver_id, route_id) VALUES ($1, $2)`, [d.id, route.id]);
    built.push(route.id);
  }
  return built;
}
