/**
 * The one rule deciding whether a shopper can buy something. A variant is what is bought, so:
 *  variantPurchasableSql(p, v, except?) SQL for product `p` joined to variant `v` (cart, checkout)
 *  productAvailableSql(p, except?) SQL for a product alone: an exists over its variants (listings)
 *  purchasable(...) in memory, for a row read with variantAvailabilityColumns(...)
 * one truth table (`availability.test.ts`); `availability.guard.test.ts` refuses a hand-written
 * `status = 'active'` / `state = 'active'` or any stock comparison in shopper code. Not a database function: that
 * would defeat the storefront's indexes (the exists rides `product_variant_active_idx`).
 *
 * 133 (D17): STOCK NEVER DECIDES A SALE. Effy's warehouses buy what the shelf lacks after the cut-off, so a size is on
 * sale exactly when the product is active, the size is active and its warehouse is selling now. The shelf count is
 * a warehouse fact (stock screens, low-stock alerts, the to-buy quantity at payment) and is never read here.
 */

import { OPERATING_TZ } from "@effy/shared-types";

export const STATUS_ACTIVE = "active";

/** Pilot fix 29: what a product of a shop that is not selling right now reads as, where a status is read. */
export const STATUS_SHOP_CLOSED = "shop_closed";

/**
 * Pilot fix 29: the shop `shopId` (a SQL expression) is selling now - active (a suspended or disabled shop's products were
 * still on sale until this), not paused, and not closed today on Effy's clock. The ONLY place this is written; the planner
 * asks it too (a shop not selling is not visited for collection).
 */
export function shopSellingSql(shopId: string): string {
  return `EXISTS (SELECT 1 FROM public.shop ss WHERE ss.id = ${shopId} AND ss.status = '${STATUS_ACTIVE}' AND ${shopOpenNowSql("ss")})`;
}

/**
 * Pilot fix 29: shop row `s` is open now - not paused and not closed today on Effy's clock (its status aside). Collection
 * asks this alone: a suspended shop may still hand over what it already packed; a closed one is not there.
 */
export function shopOpenNowSql(s: string): string {
  return `NOT (${s}.paused_at IS NOT NULL AND ${s}.paused_at <= now() AND (${s}.paused_until IS NULL OR ${s}.paused_until > now()))
          AND NOT EXISTS (SELECT 1 FROM public.shop_closed_day cd
                           WHERE cd.shop_id = ${s}.id AND cd.day = (now() AT TIME ZONE '${OPERATING_TZ}')::date)`;
}

export const VARIANT_STATE_ACTIVE = "active";

/** `status` stops the product, its warehouse not selling stops it too, `state` stops this size. Never the shelf. */
export function variantPurchasableSql(p: string, v: string): string {
  return `${p}.status = '${STATUS_ACTIVE}' AND ${shopSellingSql(`${p}.shop_id`)} AND ${v}.state = '${VARIANT_STATE_ACTIVE}'`;
}

/** On sale, and some size on sale. */
export function productAvailableSql(p: string): string {
  return `${p}.status = '${STATUS_ACTIVE}' AND ${shopSellingSql(`${p}.shop_id`)} AND EXISTS (
        SELECT 1 FROM public.product_variant av
         WHERE av.product_id = ${p}.id AND av.state = '${VARIANT_STATE_ACTIVE}')`;
}

/**
 * Product `p`'s status as a shopper reads it: an active product of a warehouse that is not selling now (paused, closed
 * today, not active) reads `shop_closed`, so `purchasable` refuses it unchanged. Any other status is the product's own
 * (an archived product stays archived and is swept from carts).
 */
export function shopperStatusSql(p: string): string {
  return `CASE WHEN ${p}.status = '${STATUS_ACTIVE}' AND NOT ${shopSellingSql(`${p}.shop_id`)} THEN '${STATUS_SHOP_CLOSED}' ELSE ${p}.status END`;
}

/** What a query must select (aliases `p`, `v`) for `purchasable` to be answerable. */
export function variantAvailabilityColumns(): string {
  return `${shopperStatusSql("p")} AS status, v.state AS variant_state`;
}

/** The in-memory twin of `variantPurchasableSql`, for a row read with `variantAvailabilityColumns`. */
export function purchasable(status: string, variantState: string): boolean {
  return status === STATUS_ACTIVE && variantState === VARIANT_STATE_ACTIVE;
}
