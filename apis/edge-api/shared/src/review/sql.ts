// The ONLY place these predicates are written (129 research R7; `review.guard.test.ts`). Every reader of orders as
// business (money, sales, insights, lists, counts, audiences) asks `realOrderSql`; every reader of packages as work
// (planner, dispatch, hub, exceptions, reports) asks `realPackageSql`. A review order has no packages; history and demo
// work have packages only at the demo shop.

/** Order row `o` is a real order: not a review order, a history order or demo work. */
export function realOrderSql(o: string): string {
  return `${o}.review IS NULL`;
}

/** Order row `o` is not demo work: what a customer may be shown or told about (their review orders and history are theirs). */
export function notDemoWorkSql(o: string): string {
  return `${o}.review IS DISTINCT FROM 'demo_work'`;
}

/** A package (a `shop_fulfillment` row's shop id, e.g. `sf.shop_id`) that is real work: not at the demo shop. */
export function realPackageSql(shopId: string): string {
  return `NOT EXISTS (SELECT 1 FROM public.shop review_ds WHERE review_ds.id = ${shopId} AND review_ds.is_demo)`;
}

/** Package id expression `packageId` (a `shop_fulfillment.id`) is real work: its shop is not the demo shop. */
export function realPackageIdSql(packageId: string): string {
  return `NOT EXISTS (SELECT 1 FROM public.shop_fulfillment review_sf JOIN public.shop review_dps ON review_dps.id = review_sf.shop_id
                       WHERE review_sf.id = ${packageId} AND review_dps.is_demo)`;
}

/** Shop row `s` is not the hidden demo shop. */
export function realShopSql(s: string): string {
  return `NOT ${s}.is_demo`;
}

/** Customer id expression `customerId` is a marked review customer. */
export function isReviewCustomerSql(customerId: string): string {
  return `EXISTS (SELECT 1 FROM public.review_account review_ra WHERE review_ra.customer_id = ${customerId})`;
}

/** Customer id expression `customerId` is a real customer (not marked for review). */
export function realCustomerSql(customerId: string): string {
  return `NOT ${isReviewCustomerSql(customerId)}`;
}

/** Driver id expression `driverId` is a marked review driver. */
export function isReviewDriverSql(driverId: string): string {
  return `EXISTS (SELECT 1 FROM public.review_account review_rd WHERE review_rd.driver_id = ${driverId})`;
}

/** Driver id expression `driverId` is a real driver (not marked for review). */
export function realDriverSql(driverId: string): string {
  return `NOT ${isReviewDriverSql(driverId)}`;
}
