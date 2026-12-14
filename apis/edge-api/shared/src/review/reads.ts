// Small reads every service asks: is this account marked for review? (129)
import type { Queryable } from "../lib/db";

import { isReviewSet, type ReviewSet } from "@effy/shared-types";

import { isReviewCustomerSql, isReviewDriverSql, reviewSetOfDriverSql } from "./sql";

export async function isReviewCustomer(q: Queryable, customerId: string): Promise<boolean> {
  const r = await q.query<{ yes: boolean }>(`SELECT ${isReviewCustomerSql("$1::uuid")} AS yes`, [customerId]);
  return r.rows[0]?.yes === true;
}

export async function isReviewDriver(q: Queryable, driverId: string): Promise<boolean> {
  const r = await q.query<{ yes: boolean }>(`SELECT ${isReviewDriverSql("$1::uuid")} AS yes`, [driverId]);
  return r.rows[0]?.yes === true;
}

/** Whether a set's review access is on now (`public.review_access_on(set)`; never stored). */
export async function reviewAccessOn(q: Queryable, set: ReviewSet): Promise<boolean> {
  const r = await q.query<{ on: boolean }>(`SELECT public.review_access_on($1) AS on`, [set]);
  return r.rows[0]?.on === true;
}

/** The sets whose review access is on now. */
export async function setsOn(q: Queryable): Promise<ReviewSet[]> {
  const r = await q.query<{ set_key: string }>(`SELECT set_key FROM public.review_access WHERE ends_at > now() ORDER BY set_key`);
  return r.rows.map((x) => x.set_key).filter(isReviewSet);
}

/** The set a review driver belongs to; null for a real driver. */
export async function reviewSetOfDriver(q: Queryable, driverId: string): Promise<ReviewSet | null> {
  const r = await q.query<{ set_key: string | null }>(`SELECT ${reviewSetOfDriverSql("$1::uuid")} AS set_key`, [driverId]);
  const s = r.rows[0]?.set_key;
  return isReviewSet(s) ? s : null;
}
