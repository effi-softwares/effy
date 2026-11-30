import { describe, expect, it, vi } from "vitest";

import { hasEmailTemplate, loadOutForDelivery } from "./email-sender";

/** Pilot fix 14: "Out for delivery" by email - its words come from the order's own promise, never a shop or parcel. */

const fakeDb = (row: Record<string, unknown> | undefined) => ({ query: vi.fn(async () => ({ rows: row ? [row] : [] })) });
const NOW = new Date("2026-11-30T03:00:00Z"); // 2 pm in Melbourne

describe("pilot fix 14 - out for delivery by email", () => {
  it("has a template, so the worker sends it rather than dropping it", () => {
    expect(hasEmailTemplate("order_out_for_delivery")).toBe(true);
  });

  it("an order sold a time is told its window today", async () => {
    const db = fakeDb({ order_number: "EFY-1", promise: "window", window_start: new Date("2026-11-30T05:00:00Z"), window_end: new Date("2026-11-30T07:00:00Z") });
    const out = await loadOutForDelivery("o-1", db as never, NOW);
    expect(out?.orderNumber).toBe("EFY-1");
    expect(out?.arrival).toMatch(/^Today, 4/);
  });

  it("an order from before 085 (no promise recorded) reads as a window", async () => {
    const db = fakeDb({ order_number: "EFY-2", promise: null, window_start: new Date("2026-11-30T05:00:00Z"), window_end: new Date("2026-11-30T07:00:00Z") });
    expect((await loadOutForDelivery("o-2", db as never, NOW))?.arrival).toMatch(/^Today, /);
  });

  it.each(["day", "asap"])("a %s order is never told hours it was not sold", async (promise) => {
    const db = fakeDb({ order_number: "EFY-3", promise, window_start: new Date("2026-11-30T00:00:00Z"), window_end: new Date("2026-11-30T09:00:00Z") });
    expect((await loadOutForDelivery("o-3", db as never, NOW))?.arrival).toBe("Today");
  });

  it("asks only about an Effy order, and a missing one is not sent", async () => {
    const db = fakeDb(undefined);
    expect(await loadOutForDelivery("o-4", db as never, NOW)).toBeNull();
    const sql = String((db.query.mock.calls[0] as unknown[])[0]);
    expect(sql).toContain("o.delivery_type = 'effy'");
    expect(sql).not.toMatch(/shop|driver|parcel/i);
  });
});
