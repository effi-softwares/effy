import { describe, expect, it } from "vitest";

import { decodeReviewOffer, encodeReviewOffer, reviewDigest, reviewDigestsMatch } from "./digest";
import { isReviewCustomerSql, notDemoWorkSql, realCustomerSql, realOrderSql, realPackageSql } from "./sql";

describe("review predicates (129)", () => {
  it("name the alias they are given", () => {
    expect(realOrderSql("o")).toBe("o.review IS NULL");
    expect(notDemoWorkSql("ord")).toBe("ord.review IS DISTINCT FROM 'demo_work'");
    expect(realPackageSql("sf.shop_id")).toContain("review_ds.id = sf.shop_id AND review_ds.is_demo");
    expect(isReviewCustomerSql("c.id")).toContain("review_ra.customer_id = c.id");
    expect(realCustomerSql("$1")).toMatch(/^NOT EXISTS/);
  });
});

describe("review digest", () => {
  it("is domain-separated, keyed and round-trips its offer", () => {
    const d = reviewDigest("123456", "k");
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    expect(d).not.toBe(reviewDigest("123456", "other"));
    expect(reviewDigestsMatch(d, reviewDigest("123456", "k"))).toBe(true);
    expect(reviewDigestsMatch(d, reviewDigest("123457", "k"))).toBe(false);
    expect(decodeReviewOffer(encodeReviewOffer({ digest: d, expiresAt: 1_800_000_000 }))).toEqual({ digest: d, expiresAt: 1_800_000_000 });
    expect(decodeReviewOffer(`v1:1:${d}`)).toBeNull();
    expect(decodeReviewOffer(`t1:1800000000:${d}`)).toBeNull();
  });
});
