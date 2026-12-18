import { describe, expect, it } from "vitest";

import { stockState } from "./stock-state";

const facts = { productId: "p1", variantId: "v1", threshold: null, shopDefaultThreshold: 4 };

describe("stockState (054, 133)", () => {
  it("shows the shelf as the warehouse entered it", () => {
    expect(stockState({ ...facts, tracked: true, onHand: 5 })).toMatchObject({ onHand: 5, outOfStock: false, low: false });
  });

  it("out and low judge the shelf; neither stops a sale (133)", () => {
    expect(stockState({ ...facts, tracked: true, onHand: 0 })).toMatchObject({ outOfStock: true, low: false });
    expect(stockState({ ...facts, tracked: true, onHand: 3 }).low).toBe(true);
  });

  it("an uncounted size has no count", () => {
    expect(stockState({ ...facts, tracked: false, onHand: null })).toMatchObject({ onHand: null, outOfStock: false });
  });
});
