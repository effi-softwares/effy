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
  "order_paid", "order_ready", "order_out_for_delivery", "order_delivered", "shop_new_order", "route_assigned",
  "shop_awaiting_pick", "shop_out_of_stock", "shop_low_stock", "shop_order_cancelled", "shop_product_approved",
  "shop_product_sent_back", "shop_product_held", "shop_product_released", "shop_product_added_by_effy",
  "shop_products_imported", "points_credited", "points_expiring", "order_delivery_changed",
  "order_refunded", "order_cancelled", "order_not_supplied", "order_sent_by_courier", "order_delivery_failed", "order_running_late",
  "order_not_delivered", "shop_bag_missing", "route_changed", "route_withdrawn", "driver_routes_today", "vehicle_cleared",
  "vehicle_changed", "duty_ended", "driver_test", "driver_pin_set", "driver_pin_changed", "driver_pin_cleared",
  "customer_message", "driver_message", "shop_message",
];

/** Pinned above a person's inbox (110); every other type is normal. */
const IMPORTANT: NotificationType[] = ["driver_routes_today", "order_not_delivered"];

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
    // The entity is a move, not the order: the order id is given separately.
    expect(destinationFor("order_delivery_changed", { entityId: "change-1", orderId: "o1" })).toEqual({ kind: "order", orderId: "o1" });
    expect(destinationFor("order_delivery_changed", { entityId: "move-1", orderId: "o1" })).toEqual({ kind: "order", orderId: "o1" });
    expect(() => destinationFor("order_delivery_changed", { entityId: "change-1" })).toThrow(/order id/);
  });

  it("points open points; routes open the route; a withdrawn route opens Today", () => {
    expect(destinationFor("points_credited", { entityId: "entry-1" })).toEqual({ kind: "points" });
    expect(destinationFor("points_expiring", { entityId: "notice-1" })).toEqual({ kind: "points" });
    for (const t of ["route_assigned", "route_changed"] as const) {
      expect(destinationFor(t, { entityId: "r1" })).toEqual({ kind: "route", routeId: "r1" });
    }
    for (const t of ["route_withdrawn", "vehicle_cleared", "duty_ended", "driver_routes_today"] as const) {
      expect(destinationFor(t, { entityId: "r1" })).toEqual({ kind: "today" });
    }
    for (const t of ["vehicle_changed", "driver_test"] as const) expect(destinationFor(t, { entityId: "x" })).toEqual({ kind: "account" });
    expect(destinationFor("order_not_delivered", { entityId: "o1" })).toEqual({ kind: "order", orderId: "o1" });
    expect(destinationFor("shop_bag_missing", { entityId: "pkg-1" })).toEqual({ kind: "queue", fulfillmentId: "pkg-1" });
  });

  it("drivers are told how many drops and the first pickup (135)", () => {
    const route = { drops: 7, firstPickup: "Effy Warehouse North" };
    const say = (t: NotificationType) => wordsFor(t, { entityId: "r1", route });
    expect(say("route_assigned")).toEqual({ title: "Your route is ready", body: "7 drops · first pickup Effy Warehouse North" });
    expect(say("route_changed")).toEqual({ title: "Your route changed", body: "7 drops now" });
    expect(say("route_withdrawn")).toEqual({ title: "Your route was withdrawn", body: "It is no longer yours to do." });
    expect(wordsFor("route_assigned", { entityId: "r", route: { drops: 1, firstPickup: null } }).body).toBe("1 drop");
    expect(wordsFor("route_changed", { entityId: "r" }).title).toBe("Your route changed");
    expect(wordsFor("driver_routes_today", { entityId: "d" })).toEqual({ title: "You have a route today", body: "Open Today to see it." });
    expect(wordsFor("vehicle_changed", { entityId: "h", outcome: "issued", vehicle: "Toyota HiAce · ABC-123" })).toEqual({ title: "You have a vehicle", body: "Toyota HiAce · ABC-123" });
  });

  it("customers are told of a failed drop, a missed day and the attempts limit in plain words (135)", () => {
    expect(wordsFor("order_out_for_delivery", { entityId: "o" })).toEqual({ title: "On the way", body: "Your order is on the way." });
    expect(wordsFor("order_delivery_failed", { entityId: "a", orderId: "o" })).toEqual({ title: "We couldn't deliver your order today", body: "We'll try again on the next delivery day." });
    expect(wordsFor("order_running_late", { entityId: "o" })).toEqual({ title: "Your order is running late", body: "We'll be in touch." });
    expect(wordsFor("order_not_delivered", { entityId: "o" })).toEqual({ title: "We couldn't deliver your order", body: "We're refunding your items." });
  });

  it("a driver's words fit a lock screen (123 FR-017)", () => {
    const route = { drops: 120, firstPickup: "Effy Warehouse Port Melbourne West" };
    for (const t of ALL.filter((x) => catalogueEntry(x).audience === "driver")) for (const outcome of [undefined, "issued", "returned"] as const) {
      const w = wordsFor(t, { entityId: "e", route, count: 12, vehicle: "Mercedes-Benz Sprinter · ABC-123", ...(outcome ? { outcome } : {}) });
      expect(w.title.length, `${t}: ${w.title}`).toBeLessThanOrEqual(60);
      expect(w.body.length, `${t}: ${w.body}`).toBeLessThanOrEqual(120);
    }
  });

  it("shop notifications open the queue, the order, the product or the catalogue", () => {
    expect(destinationFor("shop_new_order", { entityId: "f1" })).toEqual({ kind: "queue", fulfillmentId: "f1" });
    expect(destinationFor("shop_order_cancelled", { entityId: "f1" })).toEqual({ kind: "queue", fulfillmentId: "f1" });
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
