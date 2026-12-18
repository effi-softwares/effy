import { describe, expect, it } from "vitest";

import { CANT_SUPPLY_REASON_WORDS, CANT_SUPPLY_REASONS, isCantSupplyReason, isTrackingUrl, WAREHOUSE_WORDS } from "./warehouse-words";

describe("warehouse console words (134)", () => {
  it("call the place a warehouse, never a shop", () => {
    const all = Object.values(WAREHOUSE_WORDS).join(" ").toLowerCase();
    expect(all).not.toMatch(/\bshops?\b/);
    expect(WAREHOUSE_WORDS.appName).toBe("Effy Warehouse");
  });

  it("have a word for every can't-supply reason, and only four", () => {
    expect(CANT_SUPPLY_REASONS).toEqual(["supplier_out", "damaged", "discontinued", "other"]);
    for (const r of CANT_SUPPLY_REASONS) expect(CANT_SUPPLY_REASON_WORDS[r]).toBeTruthy();
    expect(isCantSupplyReason("other")).toBe(true);
    expect(isCantSupplyReason("unfulfillable")).toBe(false);
  });

  it("accept only a full https tracking link", () => {
    expect(isTrackingUrl("https://auspost.com.au/mypost/track/details/ABC123")).toBe(true);
    expect(isTrackingUrl("http://auspost.com.au/x")).toBe(false);
    expect(isTrackingUrl("auspost.com.au/x")).toBe(false);
    expect(isTrackingUrl("https://localhost")).toBe(false);
    expect(isTrackingUrl(`https://a.com/${"x".repeat(500)}`)).toBe(false);
  });
});
