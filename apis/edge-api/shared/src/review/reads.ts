// Small reads every service asks: is this account marked for review? (129)
import type { Queryable } from "../lib/db";

import { isReviewCustomerSql, isReviewDriverSql } from "./sql";

export async function isReviewCustomer(q: Queryable, customerId: string): Promise<boolean> {
  const r = await q.query<{ yes: boolean }>(`SELECT ${isReviewCustomerSql("$1::uuid")} AS yes`, [customerId]);
  return r.rows[0]?.yes === true;
}

export async function isReviewDriver(q: Queryable, driverId: string): Promise<boolean> {
  const r = await q.query<{ yes: boolean }>(`SELECT ${isReviewDriverSql("$1::uuid")} AS yes`, [driverId]);
  return r.rows[0]?.yes === true;
}

/** Whether review access is on now (`public.review_access_on()`; never stored). */
export async function reviewAccessOn(q: Queryable): Promise<boolean> {
  const r = await q.query<{ on: boolean }>(`SELECT public.review_access_on() AS on`);
  return r.rows[0]?.on === true;
}
