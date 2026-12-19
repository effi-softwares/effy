// Fixtures for the runs and routes tests (135): settings with quarters, postcode places, warehouses, complete and
// incomplete orders with bags, and drivers on duty with a van. Real migrations only; every id is fresh.

import { OPERATING_TZ } from "@effy/shared-types";

interface Db {
  query: (text: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
}

let n = 0;
const next = () => ++n;

export const QUARTERS = { lat: -37.826, lng: 144.925 };

/** The delivery settings row with quarters, the routing defaults and these run times; vehicle check off. */
export async function seedRoutingSettings(
  db: Db,
  opts: { runTimes?: string[]; quarters?: { lat: number; lng: number } | null; attemptsLimit?: number; maxStops?: number } = {},
): Promise<void> {
  const q = opts.quarters === undefined ? QUARTERS : opts.quarters;
  await db.query(
    `INSERT INTO public.delivery_settings (id, updated_by, pricing_latitude, pricing_longitude, cutoff_time, run_times,
                                           quarters_address, quarters_latitude, quarters_longitude, attempts_limit,
                                           max_stops_per_route, vehicle_check_required, closed_weekdays)
     VALUES (1, 'test', -37.826, 144.925, '11:00', $1::time[], $2, $3, $4, $5, $6, false, '{}')
     ON CONFLICT (id) DO UPDATE SET run_times = EXCLUDED.run_times, quarters_address = EXCLUDED.quarters_address,
       quarters_latitude = EXCLUDED.quarters_latitude, quarters_longitude = EXCLUDED.quarters_longitude,
       attempts_limit = EXCLUDED.attempts_limit, max_stops_per_route = EXCLUDED.max_stops_per_route,
       cutoff_time = EXCLUDED.cutoff_time, closed_weekdays = EXCLUDED.closed_weekdays, vehicle_check_required = false`,
    [opts.runTimes ?? ["13:00", "15:00"], q ? "Quarters" : null, q?.lat ?? null, q?.lng ?? null, opts.attemptsLimit ?? 3, opts.maxStops ?? 25],
  );
}

/** A postcode's place (its point for routing). */
export async function seedPlace(db: Db, postcode: string, lat: number, lng: number): Promise<void> {
  await db.query(
    `INSERT INTO public.locality (name, state, postcode, latitude, longitude, address_count) VALUES ($1, 'VIC', $2, $3, $4, 100)`,
    [`Place ${postcode}`, postcode, lat, lng],
  );
}

export async function seedWarehouse(db: Db, name: string, lat: number, lng: number): Promise<string> {
  return (
    await db.query(
      `INSERT INTO public.shop (code, name, latitude, longitude, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id::text`,
      [`W${next()}${Math.floor(Math.random() * 1e5)}`, name, lat, lng],
    )
  ).rows[0].id;
}

export interface SeededPackage {
  id: string;
  shopId: string;
  bags: Array<{ id: string; code: string }>;
}

export interface SeededOrder {
  orderId: string;
  number: string;
  customerSub: string;
  packages: SeededPackage[];
}

/**
 * A paid Effy order for `day` to `postcode`, with one package per warehouse in the given state and `bags` bags each
 * (bag 1 carries the package code).
 */
export async function seedOrder(
  db: Db,
  input: {
    postcode: string;
    day: string;
    packages: Array<{ shopId: string; status?: string; bags?: number; zone?: "ambient" | "chilled" | "frozen" }>;
    review?: "order" | "demo_work" | null;
  },
): Promise<SeededOrder> {
  const i = next();
  const sub = `cust-${i}-${Math.floor(Math.random() * 1e6)}`;
  const customer = (await db.query(`INSERT INTO public.customer (cognito_sub, email) VALUES ($1, ($1 || '@example.com')::citext) RETURNING id::text`, [sub])).rows[0].id;
  const number = `EFY-R${String(i).padStart(5, "0")}${Math.floor(Math.random() * 1000)}`;
  const address = { recipientName: "Pat Doe", line1: `${i} Test St`, city: `Suburb ${input.postcode}`, region: "VIC", postalCode: input.postcode, phone: "0412 345 678", country: "AU" };
  const order = (
    await db.query(
      `INSERT INTO public."order" (customer_id, order_number, status, item_subtotal_amount, grand_total_amount, delivery_address, placed_at,
                                   delivery_type, delivery_date, delivery_choice, review)
       VALUES ($1, $2, 'paid', 10, 15, $3::jsonb, now(), 'effy', $4::date, 'next', $5) RETURNING id::text`,
      [customer, number, JSON.stringify(address), input.day, input.review ?? null],
    )
  ).rows[0].id;
  const packages: SeededPackage[] = [];
  for (const p of input.packages) {
    const sf = (
      await db.query(
        `INSERT INTO public.shop_fulfillment (order_id, shop_id, item_count, subtotal_amount, status) VALUES ($1, $2, 1, 10, $3) RETURNING id::text`,
        [order, p.shopId, p.status ?? "ready_for_pickup"],
      )
    ).rows[0].id;
    const bags: Array<{ id: string; code: string }> = [];
    const first = (
      await db.query(
        `INSERT INTO public.package_parcel (shop_fulfillment_id, parcel_code, seq, zone)
         SELECT id, package_code, 1, $2 FROM public.shop_fulfillment WHERE id = $1 RETURNING id::text, parcel_code AS code`,
        [sf, p.zone ?? "ambient"],
      )
    ).rows[0];
    bags.push(first);
    for (let b = 2; b <= (p.bags ?? 1); b++) {
      bags.push(
        (
          await db.query(
            `INSERT INTO public.package_parcel (shop_fulfillment_id, parcel_code, seq, zone, declared)
             VALUES ($1, public.new_parcel_code(), $2, $3, true) RETURNING id::text, parcel_code AS code`,
            [sf, b, p.zone ?? "ambient"],
          )
        ).rows[0],
      );
    }
    packages.push({ id: sf, shopId: p.shopId, bags });
  }
  return { orderId: order, number, customerSub: sub, packages };
}

export interface SeededDriver {
  id: string;
  sub: string;
  vanId: string;
}

/** A driver on duty holding an active van with a payload (kg). */
export async function seedDriver(
  db: Db,
  opts: { name?: string; payloadKg?: number | null; chilled?: boolean; frozen?: boolean; onDuty?: boolean; shiftMinutes?: number | null } = {},
): Promise<SeededDriver> {
  const i = next();
  const sub = `drv-${i}-${Math.floor(Math.random() * 1e6)}`;
  const id = (
    await db.query(
      `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, $2, ($1 || '@effyshopping.com')::citext) RETURNING id::text`,
      [sub, opts.name ?? `Driver ${i}`],
    )
  ).rows[0].id;
  const vanId = (
    await db.query(
      `INSERT INTO public.vehicle (registration_plate, make, model, body_type, payload_kg, can_carry_chilled, can_carry_frozen)
       VALUES ($1, 'Toyota', 'HiAce', 'van', $2, $3, $4) RETURNING id::text`,
      [`RT${i}${Math.floor(Math.random() * 1e4)}`.slice(0, 10), opts.payloadKg === undefined ? 800 : opts.payloadKg, opts.chilled ?? true, opts.frozen ?? true],
    )
  ).rows[0].id;
  await db.query(`INSERT INTO public.vehicle_holding (vehicle_id, driver_id) VALUES ($1, $2)`, [vanId, id]);
  if (opts.onDuty ?? true) {
    await db.query(
      `INSERT INTO public.driver_duty_session (driver_id, expected_end_at)
       VALUES ($1, CASE WHEN $2::int IS NULL THEN NULL ELSE now() + make_interval(mins => $2::int) END)`,
      [id, opts.shiftMinutes ?? null],
    );
  }
  return { id, sub, vanId };
}

/** The instant `time` ("HH:MM") on `day` on Effy's clock. */
export function effyInstant(day: string, time: string): Date {
  // Find the offset by formatting a guess, then correct once (DST-safe at minute precision away from the switch).
  const guess = new Date(`${day}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: OPERATING_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(guess.getTime() - (shown - guess.getTime()));
}
