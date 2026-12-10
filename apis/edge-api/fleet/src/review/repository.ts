// Settings › Review access's reads (129). Readiness is read live, never stored.
import {
  REVIEW_ACCESS_WARN_DAYS,
  REVIEW_ACCOUNTS,
  REVIEW_LIST_CAP,
  REVIEW_ORDER_HOURS,
  REVIEW_POINTS_TARGET,
  firstMissing,
  type ReviewAccessView,
  type ReviewAccountChecks,
  type ReviewAccountRow,
  type ReviewOrderRow,
  type ReviewSlot,
} from "@effy/shared-types";
import { staffNameSql, type Queryable } from "@effy/edge-shared";
import { accountAt, phoneCodeState } from "@effy/edge-shared/review";

interface StateRow {
  on: boolean;
  ends_at: Date | null;
  turned_on_by: string | null;
  ends_soon: boolean;
  last_pass_at: Date | null;
}

async function state(q: Queryable): Promise<StateRow> {
  const r = await q.query<StateRow>(
    `SELECT public.review_access_on() AS on, ra.ends_at,
            CASE WHEN ra.turned_on_by IS NULL THEN NULL ELSE ${staffNameSql("ra.turned_on_by")} END AS turned_on_by,
            (public.review_access_on() AND ra.ends_at <= now() + make_interval(days => $1)) AS ends_soon,
            s.last_pass_at
       FROM public.review_access ra
       CROSS JOIN public.review_upkeep_state s
      WHERE ra.id = 1 AND s.id = 1`,
    [REVIEW_ACCESS_WARN_DAYS],
  );
  return r.rows[0]!;
}

interface MarkRow {
  slot: ReviewSlot;
  customer_id: string | null;
  driver_id: string | null;
}

async function customerChecks(q: Queryable, customerId: string): Promise<Pick<ReviewAccountChecks, "notClosing" | "savedAddress" | "pointsAtTarget">> {
  const r = await q.query<{ open: boolean; saved: boolean; points: number }>(
    `SELECT c.closure_state = 'open' AS open,
            EXISTS (SELECT 1 FROM public.customer_address a
                      JOIN public.delivery_zone_postcode zp ON zp.postcode = btrim(a.postal_code) AND zp.review_only
                     WHERE a.customer_id = c.id) AS saved,
            GREATEST(0, public.points_usable(c.id, now()))::int AS points
       FROM public.customer c WHERE c.id = $1`,
    [customerId],
  );
  const row = r.rows[0];
  return { notClosing: row?.open === true, savedAddress: row?.saved === true, pointsAtTarget: (row?.points ?? 0) >= REVIEW_POINTS_TARGET / 2 };
}

async function driverChecks(q: Queryable, driverId: string): Promise<Pick<ReviewAccountChecks, "codeSet" | "codeSetAt" | "demoWorkOpen">> {
  const r = await q.query<{ set_at: Date | null; open: boolean }>(
    `SELECT (SELECT c.set_at FROM public.review_driver_code c WHERE c.driver_id = $1) AS set_at,
            EXISTS (SELECT 1 FROM public.review_demo_set s
                     WHERE s.driver_id = $1 AND s.ended_at IS NULL) AS open`,
    [driverId],
  );
  const row = r.rows[0];
  return { codeSet: row?.set_at != null, codeSetAt: row?.set_at ? row.set_at.toISOString() : null, demoWorkOpen: row?.open === true };
}

export async function view(q: Queryable, mayEdit: boolean): Promise<ReviewAccessView> {
  const s = await state(q);
  const marks = new Map(
    (await q.query<MarkRow>(`SELECT slot, customer_id::text AS customer_id, driver_id::text AS driver_id FROM public.review_account`)).rows.map(
      (m) => [m.slot, m],
    ),
  );
  const accounts: ReviewAccountRow[] = [];
  for (const a of REVIEW_ACCOUNTS) {
    const found = await accountAt(q, a.slot);
    const mark = marks.get(a.slot);
    const marked = mark !== undefined && (mark.customer_id ?? mark.driver_id) === found?.id;
    let checks: ReviewAccountChecks = { exists: found !== null, marked };
    if (found && marked) {
      checks = { ...checks, ...(a.audience === "customer" ? await customerChecks(q, found.id) : await driverChecks(q, found.id)) };
    }
    const row = { slot: a.slot, address: a.address, audience: a.audience, store: a.store, account: found, marked, checks };
    accounts.push({ ...row, ready: firstMissing(row, s.on) === null });
  }
  return {
    on: s.on,
    endsAt: s.on && s.ends_at ? s.ends_at.toISOString() : null,
    endsSoon: s.ends_soon === true,
    turnedOnBy: s.on ? s.turned_on_by : null,
    lastUpkeepAt: s.last_pass_at ? s.last_pass_at.toISOString() : null,
    mayEdit,
    accounts,
    phoneCode: await phoneCodeState(q),
  };
}

/** The marked review drivers' subs, for the sign-ins list. */
export async function reviewDriverSubs(q: Queryable): Promise<{ slot: ReviewSlot; sub: string }[]> {
  return (
    await q.query<{ slot: ReviewSlot; sub: string }>(
      `SELECT ra.slot, d.cognito_sub AS sub FROM public.review_account ra JOIN public.driver d ON d.id = ra.driver_id ORDER BY ra.slot`,
    )
  ).rows;
}

/** Orders placed by review customers (`review = 'order'`), newest first. */
export async function reviewOrders(q: Queryable): Promise<{ items: ReviewOrderRow[]; capped: boolean }> {
  const r = await q.query<{ id: string; order_number: string; slot: ReviewSlot; placed_at: Date; total: string; status: string }>(
    `SELECT o.id::text AS id, o.order_number, ra.slot, o.placed_at, o.grand_total_amount::text AS total, o.status
       FROM public."order" o
       JOIN public.review_account ra ON ra.customer_id = o.customer_id
      WHERE o.review = 'order' AND o.placed_at IS NOT NULL
      ORDER BY o.placed_at DESC, o.id DESC
      LIMIT $1`,
    [REVIEW_LIST_CAP + 1],
  );
  const items = r.rows.slice(0, REVIEW_LIST_CAP).map((o) => {
    const placed = o.status === "paid";
    return {
      orderId: o.id,
      orderNumber: o.order_number,
      slot: o.slot,
      placedAt: o.placed_at.toISOString(),
      total: o.total,
      state: placed ? ("placed" as const) : ("cancelled" as const),
      cancelsAt: placed ? new Date(o.placed_at.getTime() + REVIEW_ORDER_HOURS * 3_600_000).toISOString() : null,
    };
  });
  return { items, capped: r.rows.length > REVIEW_LIST_CAP };
}
