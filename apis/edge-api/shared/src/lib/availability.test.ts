import { describe, expect, it } from "vitest";

import {
  productAvailableSql,
  purchasable,
  shopSellingSql,
  STATUS_ACTIVE,
  STATUS_SHOP_CLOSED,
  variantAvailabilityColumns,
  VARIANT_STATE_ACTIVE,
  variantPurchasableSql,
} from "./availability";

// The truth table: [name, product status (or shop_closed), variant state, can buy]. 133: the shelf is never an input.
const table: Array<[string, string, string, boolean]> = [
  ["active product, active size", "active", "active", true],
  ["unavailable: staff or the warehouse stopped selling the product", "unavailable", "active", false],
  ["draft is not sellable", "draft", "active", false],
  ["archived is not sellable", "archived", "active", false],
  ["the warehouse is paused or closed today", STATUS_SHOP_CLOSED, "active", false],
  ["an inactive size is not sellable", "active", "inactive", false],
  ["a removed size is not sellable", "active", "removed", false],
];

describe("purchasable (133: stock never decides a sale)", () => {
  it.each(table)("%s", (_name, status, state, canBuy) => {
    expect(purchasable(status, state)).toBe(canBuy);
  });
});

describe("variantPurchasableSql", () => {
  const sql = variantPurchasableSql("p", "v");

  it("reads exactly the columns the in-memory twin reads, under the caller's aliases", () => {
    for (const col of ["p.status", "v.state"]) expect(sql).toContain(col);
    expect(variantAvailabilityColumns()).toContain("p.status");
    expect(variantAvailabilityColumns()).toContain("v.state AS variant_state");
    expect(sql).toContain(`'${STATUS_ACTIVE}'`);
    expect(sql).toContain(`'${VARIANT_STATE_ACTIVE}'`);
  });

  it("never reads the shelf", () => {
    for (const s of [sql, productAvailableSql("p"), variantAvailabilityColumns()]) {
      expect(s).not.toMatch(/stock_on_hand|stock_tracked|stock_hold/);
    }
  });
});

describe("productAvailableSql", () => {
  const sql = productAvailableSql("p");

  it("is the product's status AND its warehouse selling AND an EXISTS over its active sizes", () => {
    expect(sql.startsWith(`p.status = 'active' AND ${shopSellingSql("p.shop_id")} AND EXISTS (`)).toBe(true);
    expect(sql).toContain("av.product_id = p.id");
    expect(sql).toContain(`av.state = '${VARIANT_STATE_ACTIVE}'`);
  });

  it("pilot fix 29 - a warehouse not selling: suspended, paused, or closed today on Effy's clock", () => {
    const selling = shopSellingSql("p.shop_id");
    expect(selling).toContain("ss.status = 'active'");
    expect(selling).toContain("paused_until");
    expect(selling).toContain("public.shop_closed_day");
    expect(selling).toMatch(/AT TIME ZONE '[A-Za-z_/]+'\)::date/);
    expect(variantPurchasableSql("p", "v")).toContain(selling);
  });
});
