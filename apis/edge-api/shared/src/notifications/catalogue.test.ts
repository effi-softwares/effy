import { findPolicy, parseDestination } from "@effy/shared-types";
import { describe, expect, it } from "vitest";

import {
  NOTIFICATION_TYPES,
  catalogueEntry,
  destinationFor,
  isKnownNotificationType,
  type NotificationCategory,
  type NotificationType,
  wordsFor,
} from "./catalogue";

// Written out, not imported, so adding a type without adding it here fails the exhaustiveness check.
const ALL: NotificationType[] = [
  "order_paid", "order_ready", "order_out_for_delivery", "order_delivered", "shop_new_order", "run_assigned",
  "shop_awaiting_pick", "shop_out_of_stock", "shop_low_stock", "shop_refund_proposed", "shop_product_approved",
  "shop_product_sent_back", "shop_product_held", "shop_product_released", "shop_product_added_by_effy",
  "shop_products_imported", "points_credited", "points_expiring", "order_with_courier", "order_delivery_changed",
  "order_refunded", "order_cancelled", "order_items_unavailable", "order_delivery_failed", "order_running_late",
  "run_changed", "run_withdrawn", "run_opens_soon", "driver_runs_today",
  "run_open", "run_overdue", "run_go_ahead", "delivery_report_closed", "package_hold_settled", "vehicle_cleared",
  "vehicle_changed", "duty_ended", "returns_due", "driver_test", "driver_pin_set", "driver_pin_changed", "driver_pin_cleared",
  "customer_message", "driver_message", "shop_message",
];

/** Pinned above a person's inbox (110); every other type is normal. */
const IMPORTANT: NotificationType[] = ["driver_runs_today"];

const CATEGORIES_BY_AUDIENCE: Record<"customer" | "driver" | "shop", NotificationCategory[]> = {
  customer: ["orders", "points", "offers", "news", "important", "support"],
  driver: ["work", "announcements", "important"],
  shop: ["orders", "stock", "products", "announcements", "important"],
};

/** A subject that satisfies every destination: each id named so the expectations below can check which one is used. */
const SUBJECT = { entityId: "e1", orderId: "o1" };

describe("notification catalogue (109)", () => {
  it("is exhaustive - no type ships without words, and none is left untested", () => {
    expect([...NOTIFICATION_TYPES].sort()).toEqual([...ALL].sort());
  });

  it("every type has words, a tag, a category valid for its audience, and the importance it is meant to have", () => {
    for (const t of ALL) {
      const e = catalogueEntry(t);
      expect(e.title.length, t).toBeGreaterThan(0);
      expect(e.title.length, t).toBeLessThanOrEqual(120);
      expect(e.body.length, t).toBeGreaterThan(0);
      expect(e.body.length, t).toBeLessThanOrEqual(500);
      expect(e.tag.length, t).toBeGreaterThan(0);
      expect(CATEGORIES_BY_AUDIENCE[e.audience], `${t} category ${e.category}`).toContain(e.category);
      expect(e.importance, t).toBe(IMPORTANT.includes(t) ? "important" : "normal");
    }
  });

  it("every type's destination is one its own audience can open (FR-011)", () => {
    for (const t of ALL) {
      const e = catalogueEntry(t);
      const d = destinationFor(t, SUBJECT);
      expect(parseDestination(e.audience, d), `${t} → ${JSON.stringify(d)}`).toEqual(d);
    }
  });

  it("every order notification opens the order itself, including the courier and change ones", () => {
    for (const t of ["order_paid", "order_ready", "order_out_for_delivery", "order_delivered"] as const) {
      expect(destinationFor(t, { entityId: "o9" })).toEqual({ kind: "order", orderId: "o9" });
    }
    // The entity is a consignment / a move, not the order: the order id is given separately.
    expect(destinationFor("order_with_courier", { entityId: "consignment-1", orderId: "o1" })).toEqual({ kind: "order", orderId: "o1" });
    expect(destinationFor("order_delivery_changed", { entityId: "move-1", orderId: "o1" })).toEqual({ kind: "order", orderId: "o1" });
    expect(() => destinationFor("order_with_courier", { entityId: "consignment-1" })).toThrow(/order id/);
  });

  it("points open points; runs open the run; a removed run opens Today", () => {
    expect(destinationFor("points_credited", { entityId: "entry-1" })).toEqual({ kind: "points" });
    expect(destinationFor("points_expiring", { entityId: "notice-1" })).toEqual({ kind: "points" });
    for (const t of ["run_assigned", "run_changed", "run_opens_soon", "run_open", "run_overdue", "run_go_ahead"] as const) {
      expect(destinationFor(t, { entityId: "r1" })).toEqual({ kind: "run", runId: "r1" });
    }
    expect(destinationFor("run_withdrawn", { entityId: "r1" })).toEqual({ kind: "today" });
    for (const t of ["returns_due", "delivery_report_closed", "package_hold_settled", "vehicle_cleared", "duty_ended"] as const) {
      expect(destinationFor(t, { entityId: "r1" })).toEqual({ kind: "today" });
    }
    for (const t of ["vehicle_changed", "driver_test"] as const) expect(destinationFor(t, { entityId: "x" })).toEqual({ kind: "account" });
    expect(destinationFor("driver_runs_today", { entityId: "2026-11-09", count: 2 })).toEqual({ kind: "today" });
  });

  it("the catch-up notice says how many runs, in the singular for one (110)", () => {
    expect(wordsFor("driver_runs_today", { entityId: "d", count: 1 })).toEqual({ title: "You have 1 run today", body: "Open Today to see what's first." });
    expect(wordsFor("driver_runs_today", { entityId: "d", count: 3 }).title).toBe("You have 3 runs today");
    expect(wordsFor("order_paid", { entityId: "o" })).toEqual({ title: catalogueEntry("order_paid").title, body: catalogueEntry("order_paid").body });
  });

  it("drivers are told which run, when and how much (123)", () => {
    const run = { kind: "delivery", when: "4 pm – 6 pm", stops: 7, opens: "3:20 pm" } as const;
    const say = (t: NotificationType, extra: object = {}) => wordsFor(t, { entityId: "r1", run, ...extra });
    expect(say("run_assigned")).toEqual({ title: "New run assigned", body: "Delivery run · 4 pm – 6 pm · 7 drops" });
    expect(say("run_changed", { outcome: "added" })).toEqual({ title: "Work was added to your run", body: "Delivery run · 4 pm – 6 pm · 7 drops now" });
    expect(say("run_changed", { outcome: "reordered" }).title).toBe("Your stops were reordered");
    expect(say("run_changed").title).toBe("Your run changed");
    expect(say("run_withdrawn")).toEqual({ title: "A run was taken off you", body: "Delivery run · 4 pm – 6 pm" });
    expect(say("run_opens_soon").title).toBe("Your delivery run opens at 3:20 pm");
    expect(say("run_open").title).toBe("Your delivery run is open");
    expect(say("run_overdue")).toEqual({ title: "Load your van", body: "Delivery run · 4 pm – 6 pm · running late" });
    expect(wordsFor("run_overdue", { entityId: "r", run: { ...run, kind: "collection" } }).title).toBe("Check in at the hub");
    // No time, nothing left, one shop: never a blank or a dangling dot.
    expect(wordsFor("run_assigned", { entityId: "r", run: { kind: "collection", when: "", stops: 1, opens: null } }).body).toBe("Collection run · 1 shop");
    expect(wordsFor("run_changed", { entityId: "r", run: { kind: "delivery", when: "", stops: 0, opens: null } }).body).toBe("Delivery run");
    expect(wordsFor("returns_due", { entityId: "r", count: 2 }).title).toBe("You still have 2 packages to return");
    expect(wordsFor("vehicle_changed", { entityId: "h", outcome: "issued", vehicle: "Toyota HiAce · ABC-123" })).toEqual({ title: "You have a vehicle", body: "Toyota HiAce · ABC-123" });
    expect(wordsFor("package_hold_settled", { entityId: "h", outcome: "lost" }).title).toBe("The package you reported is lost");
  });

  it("a driver's words fit a lock screen (123 FR-017)", () => {
    const run = { kind: "collection", when: "Thu 8 Oct 11:15 am – 12:45 pm", stops: 120, opens: "Thu 8 Oct 11:15 am" } as const;
    for (const t of ALL.filter((x) => catalogueEntry(x).audience === "driver")) for (const outcome of [undefined, "added", "lost", "found", "issued"] as const) {
      const w = wordsFor(t, { entityId: "e", run, count: 12, vehicle: "Mercedes-Benz Sprinter · ABC-123", ...(outcome ? { outcome } : {}) });
      expect(w.title.length, `${t}: ${w.title}`).toBeLessThanOrEqual(60);
      expect(w.body.length, `${t}: ${w.body}`).toBeLessThanOrEqual(120);
    }
  });

  it("shop notifications open the queue, the order, the product or the catalogue", () => {
    expect(destinationFor("shop_new_order", { entityId: "f1" })).toEqual({ kind: "queue", fulfillmentId: "f1" });
    expect(destinationFor("shop_refund_proposed", { entityId: "f1" })).toEqual({ kind: "queue", fulfillmentId: "f1" });
    expect(destinationFor("shop_awaiting_pick", { entityId: "" })).toEqual({ kind: "queue" });
    for (const t of [
      "shop_out_of_stock", "shop_low_stock", "shop_product_approved", "shop_product_sent_back", "shop_product_held",
      "shop_product_released", "shop_product_added_by_effy",
    ] as const) {
      expect(destinationFor(t, { entityId: "p1" })).toEqual({ kind: "product", productId: "p1" });
    }
    expect(destinationFor("shop_products_imported", { entityId: "import-1" })).toEqual({ kind: "catalog" });
  });

  it("customers are told things in customer words (FR-026, FR-027)", () => {
    expect(catalogueEntry("order_ready").title).toBe("Your order is packed");
    expect(catalogueEntry("order_ready").body).toBe("It will be on its way to you soon.");
    const internal = /handoff|hand-off|\bhub\b|fulfil+ment|\bpackages?\b|\bparcels?\b|\bruns?\b|\bshops?\b/i;
    for (const t of ALL.filter((x) => catalogueEntry(x).audience === "customer")) {
      const e = catalogueEntry(t);
      expect(`${e.title} ${e.body}`, t).not.toMatch(internal);
    }
  });

  it("carries no PII, amount or placeholder on any lock screen (FR-028)", () => {
    const forbidden = [/@/, /\$/, /\d/, /\bstreet\b/i, /\bcustomer\b/i, /\bmr\b/i, /\bms\b/i, /\{/, /because|reason:/i];
    for (const t of ALL) {
      const e = catalogueEntry(t);
      for (const re of forbidden) {
        expect(e.title, `${t} title`).not.toMatch(re);
        expect(e.body, `${t} body`).not.toMatch(re);
      }
    }
  });

  it("every type's category is one its audience declares, and a promotion names Effy (111 FR-022)", () => {
    for (const t of ALL) {
      const e = catalogueEntry(t);
      const policy = findPolicy(e.audience, e.category);
      expect(policy, `${t}: ${e.audience} has no category ${e.category}`).not.toBeNull();
      if (policy?.marketing) expect(`${e.title} ${e.body}`, `${t} must name Effy`).toMatch(/effy/i);
    }
  });

  it("recognises only the types this build knows (the database-boundary guard)", () => {
    for (const t of ALL) expect(isKnownNotificationType(t)).toBe(true);
    expect(isKnownNotificationType("shop_something_a_later_slice_adds")).toBe(false);
    expect(isKnownNotificationType("")).toBe(false);
    expect(isKnownNotificationType("toString")).toBe(false);
    expect(isKnownNotificationType("constructor")).toBe(false);
  });
});
