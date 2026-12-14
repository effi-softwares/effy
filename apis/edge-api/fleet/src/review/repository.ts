// Settings › Review access's reads (129; amendment B: per review set). Readiness is read live, never stored.
import {
  REVIEW_ACCESS_WARN_DAYS,
  REVIEW_LIST_CAP,
  REVIEW_ORDER_HOURS,
  REVIEW_POINTS_TARGET,
  REVIEW_SET_KEYS,
  firstMissing,
  reviewPersonName,
  setAccounts,
  type ReviewAccessView,
  type ReviewAccountChecks,
  type ReviewAccountRow,
  type ReviewOrderRow,
  type ReviewSet,
  type ReviewSetView,
  type ReviewSlot,
} from "@effy/shared-types";
import { staffNameSql, type Queryable } from "@effy/edge-shared";
import { accountAt, demoPostcode, driverCodeState, phoneCodeState, reviewVanPlates } from "@effy/edge-shared/review";

interface StateRow {
  set_key: ReviewSet;
  on: boolean;
  ends_at: Date | null;
  turned_on_by: string | null;
  ends_soon: boolean;
}

async function states(q: Queryable): Promise<Map<ReviewSet, StateRow>> {
  const r = await q.query<StateRow>(
    `SELECT ra.set_key, public.review_access_on(ra.set_key) AS on, ra.ends_at,
            CASE WHEN ra.turned_on_by IS NULL THEN NULL ELSE ${staffNameSql("ra.turned_on_by")} END AS turned_on_by,
            (public.review_access_on(ra.set_key) AND ra.ends_at <= now() + make_interval(days => $1)) AS ends_soon
       FROM public.review_access ra`,
    [REVIEW_ACCESS_WARN_DAYS],
  );
  return new Map(r.rows.map((x) => [x.set_key, x]));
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

async function driverChecks(q: Queryable, driverId: string, codeSet: boolean): Promise<Pick<ReviewAccountChecks, "codeSet" | "demoWorkOpen">> {
  const r = await q.query<{ open: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM public.review_demo_set s WHERE s.driver_id = $1 AND s.ended_at IS NULL) AS open`,
    [driverId],
  );
  return { codeSet, demoWorkOpen: r.rows[0]?.open === true };
}

async function setView(q: Queryable, set: ReviewSet, state: StateRow | undefined, marks: Map<string, MarkRow>): Promise<ReviewSetView> {
  const on = state?.on === true;
  const driverCode = await driverCodeState(q, set);
  const accounts: ReviewAccountRow[] = [];
  for (const a of setAccounts(set)) {
    const found = await accountAt(q, a.slot);
    const mark = marks.get(a.slot);
    const marked = mark !== undefined && (mark.customer_id ?? mark.driver_id) === found?.id;
    let checks: ReviewAccountChecks = { exists: found !== null, marked };
    if (found && marked) {
      checks = { ...checks, ...(a.audience === "customer" ? await customerChecks(q, found.id) : await driverChecks(q, found.id, driverCode.set)) };
    }
    const row = { slot: a.slot, set, address: a.address, person: reviewPersonName(a), audience: a.audience, account: found, marked, checks };
    accounts.push({ ...row, ready: firstMissing(row, on) === null });
  }
  const shop = (await q.query<{ name: string }>(`SELECT name FROM public.shop WHERE review_set = $1`, [set])).rows[0] ?? null;
  return {
    set,
    on,
    endsAt: on && state?.ends_at ? state.ends_at.toISOString() : null,
    endsSoon: state?.ends_soon === true,
    turnedOnBy: on ? (state?.turned_on_by ?? null) : null,
    driverCode,
    phoneCode: await phoneCodeState(q, set),
    shop,
    vans: await reviewVanPlates(q, set),
    accounts,
  };
}

export async function view(q: Queryable, mayEdit: boolean): Promise<ReviewAccessView> {
  const byset = await states(q);
  const marks = new Map(
    (await q.query<MarkRow>(`SELECT slot, customer_id::text AS customer_id, driver_id::text AS driver_id FROM public.review_account`)).rows.map(
      (m) => [m.slot, m],
    ),
  );
  const sets: ReviewSetView[] = [];
  for (const set of REVIEW_SET_KEYS) sets.push(await setView(q, set, byset.get(set), marks));
  const upkeep = (await q.query<{ last_pass_at: Date | null }>(`SELECT last_pass_at FROM public.review_upkeep_state WHERE id = 1`)).rows[0];
  return {
    sets,
    demoPostcode: await demoPostcode(q),
    lastUpkeepAt: upkeep?.last_pass_at ? upkeep.last_pass_at.toISOString() : null,
    mayEdit,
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
