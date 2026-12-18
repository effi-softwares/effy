// What each kind of notification says, who it is for, which category it belongs to and where a tap leads (109).
//
// Moved here from the notifications worker so the words are known where the notification is written: `notify` stores
// them on the row, and the worker sends the row's words, never this file's (a wording change never rewrites what a
// person was told). No PII: titles and bodies are generic, because lock screens are public.
import {
  DELIVERY_DAY_WORDS,
  serializeDestination,
  type CustomerDestination,
  type DriverDestination,
  type NotificationAudience,
  type NotificationDestination,
  type ShopDestination,
} from "@effy/shared-types";

export type NotificationType =
  | "order_paid"
  | "order_ready"
  | "order_out_for_delivery"
  | "order_delivered"
  | "shop_new_order"
  | "run_assigned"
  | "shop_awaiting_pick"
  | "shop_out_of_stock"
  | "shop_low_stock"
  // Effy's review decision on a submitted or changed product.
  | "shop_product_approved"
  | "shop_product_sent_back"
  // Effy's own handling of a shop's products (102).
  | "shop_product_held"
  | "shop_product_released"
  | "shop_product_added_by_effy"
  | "shop_products_imported"
  // Both push + email (`points_expiring` gained push in 110).
  | "points_credited"
  | "points_expiring"
  // Push + email, once per move.
  | "order_delivery_changed"
  // Pilot fixes 19-22: push + email, "Order updates". The entity is the refund / failure; the others are the order.
  | "order_refunded"
  | "order_cancelled"
  // 134: a warehouse could not supply the order (cancelled, refunded in full); every courier part was sent. Important:
  // service notices the customer cannot turn off. The entity is the order.
  | "order_not_supplied"
  | "order_sent_by_courier"
  // 134: another warehouse cancelled an order this warehouse holds a package of. The entity is this package.
  | "shop_order_cancelled"
  | "order_delivery_failed"
  | "order_running_late"
  | "run_changed"
  | "run_withdrawn"
  | "run_opens_soon"
  // A driver's catch-up notice (110): their work was assigned while no phone of theirs could be told. Inbox only,
  // pinned until the end of that Effy day.
  | "driver_runs_today"
  // 123: what else a driver is told. Push, work, one per real change.
  | "run_open"
  | "run_overdue"
  | "run_go_ahead"
  | "delivery_report_closed"
  | "package_hold_settled"
  | "vehicle_cleared"
  | "vehicle_changed"
  | "duty_ended"
  | "returns_due"
  // A test the driver sends themselves; it leaves the inbox after fifteen minutes.
  | "driver_test"
  // 124: a driver's PIN for Effy phones was set, changed or cleared. Email only: it tells the person, not the phone.
  | "driver_pin_set"
  | "driver_pin_changed"
  | "driver_pin_cleared"
  // A back-office message (112), one type per audience. Its words, category, picture and destination are the
  // message's own (notify's `message` input); the entries below give only the audience, tag and group.
  | "customer_message"
  | "driver_message"
  | "shop_message";

/** What a person controls (spec 3). Every type belongs to exactly one, valid for its audience. */
export type NotificationCategory =
  | "orders"
  | "points"
  | "work"
  | "stock"
  | "products"
  | "offers"
  | "news"
  | "important"
  | "support"
  | "announcements";

export type NotificationImportance = "normal" | "important";

/** Orders and attention coalesce by different mechanisms in the shop console's service worker. */
export type NotificationGroup = "orders" | "attention" | "customer" | "driver";

/** What a notification is about. `orderId` is needed where the entity is not the order (a move). */
export interface NotificationSubject {
  entityId: string;
  orderId?: string;
  /** A number the words say (110): "You have 2 runs today". Never a money amount or anything personal. */
  count?: number;
  /** The run a driver's notification names (123). */
  run?: RunFacts;
  /** Which of a few fixed sentences to say (123): how a run changed, how a hold ended, issued or returned. */
  outcome?: DriverOutcome;
  /** A vehicle as the driver knows it: "Toyota HiAce · ABC-123" (123). */
  vehicle?: string;
}

/** A run in words a lock screen may show (123): what kind, when and how much. Never whose, where or what is in it. */
export interface RunFacts {
  kind: "collection" | "delivery";
  /** "4 pm – 6 pm", "Thu 8 Oct 4 pm – 6 pm", "1 pm"; "" when the run has no time. */
  when: string;
  /** Shops or drops still to make. */
  stops: number;
  /** When it opens, in words; null when it always was. */
  opens: string | null;
}

export type DriverOutcome = "added" | "removed" | "reordered" | "found" | "lost" | "issued" | "returned";

export interface NotificationEntry {
  audience: NotificationAudience;
  category: NotificationCategory;
  importance: NotificationImportance;
  title: string;
  body: string;
  /** The same tag replaces an earlier banner rather than stacking. */
  tag: string;
  group: NotificationGroup;
  destination: (s: NotificationSubject) => NotificationDestination;
  /** Words that depend on the subject (110). `title` / `body` above are the general form, for tests and docs. */
  words?: (s: NotificationSubject) => { title: string; body: string };
}

function need(value: string | undefined, what: string): string {
  if (!value) throw new Error(`notifications: ${what} is required for this notification's destination`);
  return value;
}

const theOrder = (s: NotificationSubject): CustomerDestination => ({ kind: "order", orderId: need(s.orderId ?? s.entityId, "the order id") });
/** The entity is not the order (a move), so the order id must be given. */
const itsOrder = (s: NotificationSubject): CustomerDestination => ({ kind: "order", orderId: need(s.orderId, "the order id") });
const points = (): CustomerDestination => ({ kind: "points" });
const theRun = (s: NotificationSubject): DriverDestination => ({ kind: "run", runId: need(s.entityId, "the run id") });
const today = (): DriverDestination => ({ kind: "today" });
const theQueue = (s: NotificationSubject): ShopDestination =>
  s.entityId ? { kind: "queue", fulfillmentId: s.entityId } : { kind: "queue" };
const theProduct = (s: NotificationSubject): ShopDestination => ({ kind: "product", productId: need(s.entityId, "the product id") });
const catalog = (): ShopDestination => ({ kind: "catalog" });

const customerOrder = { audience: "customer", category: "orders", importance: "normal", tag: "customer-order", group: "customer" } as const;
const driverWork = { audience: "driver", category: "work", importance: "normal", tag: "driver-run", group: "driver" } as const;
const shopAttention = { audience: "shop", importance: "normal", tag: "shop-attention", group: "attention" } as const;

const account = (): DriverDestination => ({ kind: "account" });
/** A vehicle, a duty session, a report: one thing each, so a later one never replaces it on the lock screen. */
const driverNotice = { audience: "driver", category: "work", importance: "normal", tag: "driver-notice", group: "driver" } as const;

/** 124: important, so nothing a driver chooses can stop it. */
const driverPin = { audience: "driver", category: "important", importance: "normal", tag: "driver-pin", group: "driver" } as const;

// ---- a run in words (123 R9) ----
const runKind = (r: RunFacts) => (r.kind === "collection" ? "Collection run" : "Delivery run");
const runStops = (r: RunFacts) =>
  r.kind === "collection" ? (r.stops === 1 ? "1 warehouse" : `${r.stops} warehouses`) : r.stops === 1 ? "1 drop" : `${r.stops} drops`;
const join = (...parts: string[]) => parts.filter((p) => p !== "").join(" · ");
/** "Delivery run · 4 pm – 6 pm · 7 drops"; the count is left out when nothing is left. */
const runLine = (r: RunFacts, withStops = true) => join(runKind(r), r.when, withStops && r.stops > 0 ? runStops(r) : "");
/** The entry's own words when the run is not known (it was removed between the change and the read). */
const runWords =
  (general: { title: string; body: string }, words: (r: RunFacts, s: NotificationSubject) => { title: string; body: string }) =>
  (s: NotificationSubject) => (s.run ? words(s.run, s) : general);

const CHANGED: Partial<Record<DriverOutcome, string>> = {
  added: "Work was added to your run",
  removed: "Work was taken off your run",
  reordered: "Your stops were reordered",
};

const home = (): CustomerDestination => ({ kind: "home" });

/**
 * A back-office message (112). `category` is a placeholder declared for the audience (111's policy test reads every
 * entry) and never written: notify() files a message under the category its kind gives (shared-types messages.ts).
 */
const message = { importance: "normal", title: "Message from Effy", body: "Open it to read more." } as const;

const CATALOGUE: Record<NotificationType, NotificationEntry> = {
  customer_message: { ...message, audience: "customer", category: "support", tag: "customer-message", group: "customer", destination: home },
  driver_message: { ...message, audience: "driver", category: "announcements", tag: "driver-message", group: "driver", destination: today },
  shop_message: { ...message, audience: "shop", category: "announcements", tag: "shop-message", group: "attention", destination: () => ({ kind: "queue" }) },


  order_paid: { ...customerOrder, title: "Order confirmed", body: "We've received your order.", destination: theOrder },
  // Customer words (109 FR-026): not "ready for handoff".
  order_ready: { ...customerOrder, title: "Your order is packed", body: "It will be on its way to you soon.", destination: theOrder },
  order_out_for_delivery: { ...customerOrder, title: "Out for delivery", body: "Your order is on the way.", destination: theOrder },
  order_delivered: { ...customerOrder, title: "Delivered", body: "Your order has been delivered.", destination: theOrder },
  // 133: staff changed the delivery day. The entity is the day change; the tap opens the order. No date on the lock
  // screen (it is public): the email and the order say the day.
  order_delivery_changed: {
    ...customerOrder,
    title: DELIVERY_DAY_WORDS.changedTitle,
    body: DELIVERY_DAY_WORDS.changedBody,
    destination: itsOrder,
  },

  // Pilot fixes 19-22. No amount, item or reason in the banner (lock screens are public): the email and the order say it.
  order_refunded: {
    ...customerOrder, title: "Refund on its way", body: "We've refunded part of your order. Tap to see it.", destination: itsOrder,
  },
  order_cancelled: {
    ...customerOrder, title: "Order cancelled", body: "Your order was cancelled and refunded. Tap to see it.", destination: theOrder,
  },
  order_not_supplied: {
    ...customerOrder, category: "important", title: "Order cancelled", body: "We couldn't supply your order. We're refunding you in full.", destination: theOrder,
  },
  order_sent_by_courier: {
    ...customerOrder, category: "important", title: "Your order is on its way", body: "It was sent by courier. Tap to track it.", destination: theOrder,
  },
  order_delivery_failed: {
    ...customerOrder, title: "We couldn't deliver your order", body: "We'll be in touch to arrange another time.", destination: itsOrder,
  },
  order_running_late: {
    ...customerOrder, title: "Your delivery is running late", body: "Sorry - it will arrive after its delivery time.", destination: theOrder,
  },

  // Points: no number in the banner.
  points_credited: {
    audience: "customer", category: "points", importance: "normal", tag: "customer-points", group: "customer",
    title: "You've got Effy points", body: "Points were added to your account. Tap to see them.", destination: points,
  },
  points_expiring: {
    audience: "customer", category: "points", importance: "normal", tag: "customer-points", group: "customer",
    title: "Your points expire soon", body: "Some of your points are about to expire.", destination: points,
  },

  // A driver's work: no stop, address or order in the banner.
  run_assigned: {
    ...driverWork, title: "New run assigned", body: "A new run has been assigned to you.", destination: theRun,
    words: runWords({ title: "New run assigned", body: "A new run has been assigned to you." }, (r) => ({ title: "New run assigned", body: runLine(r) })),
  },
  run_changed: {
    ...driverWork, title: "Your run changed", body: "A run you're working has changed. Tap to see it.", destination: theRun,
    words: runWords({ title: "Your run changed", body: "A run you're working has changed. Tap to see it." }, (r, s) => ({
      title: (s.outcome && CHANGED[s.outcome]) ?? "Your run changed",
      body: r.stops > 0 ? `${runLine(r)} now` : runLine(r),
    })),
  },
  // No longer theirs: Today says what is.
  run_withdrawn: {
    ...driverWork, title: "A run was taken off you", body: "It is no longer yours to do.", destination: today,
    words: runWords({ title: "A run was taken off you", body: "It is no longer yours to do." }, (r) => ({ title: "A run was taken off you", body: runLine(r, false) })),
  },
  run_opens_soon: {
    ...driverWork, title: "Your run opens soon", body: "Your next run opens in a few minutes.", destination: theRun,
    words: runWords({ title: "Your run opens soon", body: "Your next run opens in a few minutes." }, (r) => ({
      title: r.opens ? `Your ${runKind(r).toLowerCase()} opens at ${r.opens}` : "Your run opens soon",
      body: runLine(r),
    })),
  },
  run_open: {
    ...driverWork, title: "Your run is open", body: "You can start it now.", destination: theRun,
    words: runWords({ title: "Your run is open", body: "You can start it now." }, (r) => ({ title: `Your ${runKind(r).toLowerCase()} is open`, body: runLine(r) })),
  },
  // Overdue by the platform's own rule (093): a delivery run not loaded, a collection not checked in.
  run_overdue: {
    ...driverWork, title: "Your run is running late", body: "Open it to see what's next.", destination: theRun,
    words: runWords({ title: "Your run is running late", body: "Open it to see what's next." }, (r) => ({
      title: r.kind === "collection" ? "Check in at the hub" : "Load your van",
      body: join(runKind(r), r.when, "running late"),
    })),
  },
  run_go_ahead: {
    ...driverWork, title: "You can go ahead", body: "Dispatch says you can start this run now.", destination: theRun,
    words: runWords({ title: "You can go ahead", body: "Dispatch says you can start this run now." }, (r) => ({
      title: "You can go ahead", body: join("Dispatch says you can start this run now", runKind(r), r.when),
    })),
  },
  // Failed parcels still in the van after the last drop. The entity is the run; Today is where they are returned.
  returns_due: {
    ...driverWork, title: "You still have packages to return", body: "Take them back to the hub.", destination: today,
    words: (s) => {
      const n = s.count ?? 0;
      return {
        title: n === 1 ? "You still have 1 package to return" : n > 1 ? `You still have ${n} packages to return` : "You still have packages to return",
        body: "Take them back to the hub and check them in.",
      };
    },
  },
  delivery_report_closed: {
    ...driverNotice, title: "Dispatch closed your report", body: "The delivery you couldn't make has been dealt with.", destination: today,
  },
  // Missing, damaged or too warm alike (093's hold reasons), so the words name the report, not the reason.
  package_hold_settled: {
    ...driverNotice, title: "The package you reported is settled", body: "There is nothing more for you to do.", destination: today,
    words: (s) =>
      s.outcome === "lost"
        ? { title: "The package you reported is lost", body: "Dispatch recorded it as lost. There is nothing more for you to do." }
        : s.outcome === "found"
          ? { title: "The package you reported is sorted", body: "It goes on a later run. There is nothing more for you to do." }
          : { title: "The package you reported is settled", body: "There is nothing more for you to do." },
  },
  vehicle_cleared: {
    ...driverNotice, title: "Your vehicle is cleared to drive", body: "You can take work again.", destination: today,
  },
  vehicle_changed: {
    ...driverNotice, title: "Your vehicle changed", body: "Open Account to see it.", destination: account,
    words: (s) =>
      s.vehicle && s.outcome === "issued"
        ? { title: "You have a vehicle", body: s.vehicle }
        : s.vehicle && s.outcome === "returned"
          ? { title: "Your vehicle was returned", body: s.vehicle }
          : { title: "Your vehicle changed", body: "Open Account to see it." },
  },
  duty_ended: {
    ...driverNotice, title: "Dispatch took you off duty", body: "You won't be given more work until you go on duty again.", destination: today,
  },
  driver_test: {
    ...driverNotice, tag: "driver-test", title: "Test notification", body: "This phone gets Effy's work notifications.", destination: account,
  },
  // 124. The entity is the driver.
  driver_pin_set: { ...driverPin, title: "Your Effy PIN was set", body: "If this wasn't you, call dispatch.", destination: account },
  driver_pin_changed: { ...driverPin, title: "Your Effy PIN was changed", body: "If this wasn't you, call dispatch.", destination: account },
  driver_pin_cleared: { ...driverPin, title: "Your Effy PIN was cleared", body: "Sign in with an email code to choose a new one.", destination: account },
  // The entity is the Effy date; `count` is the runs still theirs that day.
  driver_runs_today: {
    ...driverWork,
    importance: "important",
    title: "You have runs today",
    body: "Open Today to see what's first.",
    destination: today,
    words: (s) => {
      const n = s.count ?? 0;
      return { title: n === 1 ? "You have 1 run today" : `You have ${n} runs today`, body: "Open Today to see what's first." };
    },
  },

  // The entity is the shop_fulfillment id.
  shop_new_order: {
    audience: "shop", category: "orders", importance: "normal", tag: "shop-new-order", group: "orders",
    title: "New order to pick", body: "A new order needs picking.", destination: theQueue,
  },
  // Attention: each opens the screen where the situation is resolved.
  shop_awaiting_pick: { ...shopAttention, category: "orders", title: "Orders waiting to be picked", body: "The pick queue needs attention.", destination: theQueue },
  shop_out_of_stock: { ...shopAttention, category: "stock", title: "None on shelf", body: "A product has none on the shelf.", destination: theProduct },
  shop_low_stock: { ...shopAttention, category: "stock", title: "Low on shelf", body: "A product is low on the shelf.", destination: theProduct },
  // 134: no number or reason on a lock screen; the order page says it.
  shop_order_cancelled: {
    audience: "shop", category: "orders", importance: "normal", tag: "shop-order-cancelled", group: "orders",
    title: "Order cancelled", body: "Stop packing it - the order was cancelled.", destination: theQueue,
  },

  // Review decisions: no product name, price or reason on a lock screen. Their own tag, so an approval is not replaced
  // by a later attention banner.
  shop_product_approved: {
    audience: "shop", category: "products", importance: "normal", tag: "shop-product-review", group: "attention",
    title: "Product approved", body: "Effy approved a product. It is now on sale.", destination: theProduct,
  },
  shop_product_sent_back: {
    audience: "shop", category: "products", importance: "normal", tag: "shop-product-review", group: "attention",
    title: "Product sent back", body: "Effy sent a product back. Open it to see why.", destination: theProduct,
  },
  // Effy's own handling (102): the reason is read in the console, never on a lock screen.
  shop_product_held: {
    audience: "shop", category: "products", importance: "normal", tag: "shop-product-effy", group: "attention",
    title: "Product held by Effy", body: "Effy took a product off sale. Open it to see why.", destination: theProduct,
  },
  shop_product_released: {
    audience: "shop", category: "products", importance: "normal", tag: "shop-product-effy", group: "attention",
    title: "Product released", body: "Effy released a product it was holding.", destination: theProduct,
  },
  shop_product_added_by_effy: {
    audience: "shop", category: "products", importance: "normal", tag: "shop-product-effy", group: "attention",
    title: "Product added by Effy", body: "Effy added a product for you. It is now on sale.", destination: theProduct,
  },
  // The entity is the import; the tap opens the catalogue.
  shop_products_imported: {
    audience: "shop", category: "products", importance: "normal", tag: "shop-product-effy", group: "attention",
    title: "Products added by Effy", body: "Effy added products from your list.", destination: catalog,
  },
};

export const NOTIFICATION_TYPES = Object.keys(CATALOGUE) as NotificationType[];

/**
 * The database boundary: a row written by a newer producer must be left alone, not thrown on, or one row kills the
 * whole drain.
 */
export function isKnownNotificationType(value: string): value is NotificationType {
  return Object.prototype.hasOwnProperty.call(CATALOGUE, value);
}

const MESSAGE_TYPES = new Set<NotificationType>(["customer_message", "driver_message", "shop_message"]);

/** A back-office message's type (112): its words come from the message, never from this file. */
export function isMessageType(type: string): type is "customer_message" | "driver_message" | "shop_message" {
  return MESSAGE_TYPES.has(type as NotificationType);
}

/** The message type for an audience (112). */
export function messageTypeFor(audience: NotificationAudience): "customer_message" | "driver_message" | "shop_message" {
  return `${audience}_message`;
}

export function catalogueEntry(type: NotificationType): NotificationEntry {
  return CATALOGUE[type];
}

/** What this notification says, as stored and sent. */
export function wordsFor(type: NotificationType, subject: NotificationSubject): { title: string; body: string } {
  const e = CATALOGUE[type];
  return e.words ? e.words(subject) : { title: e.title, body: e.body };
}

/** Where a tap on this notification leads, as stored and sent. */
export function destinationFor(type: NotificationType, subject: NotificationSubject): NotificationDestination {
  return CATALOGUE[type].destination(subject);
}

export { serializeDestination };
