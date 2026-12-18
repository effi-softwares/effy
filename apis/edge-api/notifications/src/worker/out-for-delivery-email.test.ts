import { describe, expect, it, vi } from "vitest";

import { hasEmailTemplate, loadOutForDelivery } from "./email-sender";

/** Pilot fix 14: "Out for delivery" by email - never a shop or a parcel. */

const fakeDb = (row: Record<string, unknown> | undefined) => ({ query: vi.fn(async () => ({ rows: row ? [row] : [] })) });

describe("pilot fix 14 - out for delivery by email", () => {
  it("has a template, so the worker sends it rather than dropping it", () => {
    expect(hasEmailTemplate("order_out_for_delivery")).toBe(true);
  });

  it("an Effy order out for delivery arrives today (133: a day, never a window)", async () => {
    const db = fakeDb({ order_number: "EFY-1" });
    expect(await loadOutForDelivery("o-1", db as never)).toEqual({ orderNumber: "EFY-1", arrival: "Today" });
  });

  it("asks only about an Effy order, and a missing one is not sent", async () => {
    const db = fakeDb(undefined);
    expect(await loadOutForDelivery("o-4", db as never)).toBeNull();
    const sql = String((db.query.mock.calls[0] as unknown[])[0]);
    expect(sql).toContain("o.delivery_type = 'effy'");
    expect(sql).not.toMatch(/shop|driver|parcel/i);
  });
});
