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
  // 135: a failed drop (retried on the next delivery day), the order missed its day, and the attempts limit (its items
  // refunded; important, with an email). The entity is the attempt / the order.
  | "order_delivery_failed"
  | "order_running_late"
  | "order_not_delivered"
  // 135: a bag was not at its warehouse at pickup; the order came off the route. The entity is the package.
  | "shop_bag_missing"
  // 135: a driver's route. The entity is the route.
  | "route_assigned"
  | "route_changed"
  | "route_withdrawn"
  // A driver's catch-up notice (110): a route was planned while no phone of theirs could be told. Inbox only,
  // pinned until the end of that Effy day. The entity is the Effy date.
  | "driver_routes_today"
  // 123: what else a driver is told. Push, work, one per real change.
  | "vehicle_cleared"
  | "vehicle_changed"
  | "duty_ended"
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
  /** A number the words say (110): "3 drops now". Never a money amount or anything personal. */
  count?: number;
  /** The route a driver's notification names (135). */
  route?: RouteFacts;
  /** Which of a few fixed sentences to say (123): a vehicle issued or returned. */
  outcome?: DriverOutcome;
  /** A vehicle as the driver knows it: "Toyota HiAce · ABC-123" (123). */
  vehicle?: string;
}

/** A route in words a lock screen may show (135): how many drops and where it starts. Never whose or what is in it. */
export interface RouteFacts {
  /** Drops still to make. */
  drops: number;
  /** The first warehouse's name ("Effy Warehouse North"); null when it has no pickup left. */
  firstPickup: string | null;
}

export type DriverOutcome = "issued" | "returned";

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
const theRoute = (s: NotificationSubject): DriverDestination => ({ kind: "route", routeId: need(s.entityId, "the route id") });
const today = (): DriverDestination => ({ kind: "today" });
const theQueue = (s: NotificationSubject): ShopDestination =>
  s.entityId ? { kind: "queue", fulfillmentId: s.entityId } : { kind: "queue" };
const theProduct = (s: NotificationSubject): ShopDestination => ({ kind: "product", productId: need(s.entityId, "the product id") });
const catalog = (): ShopDestination => ({ kind: "catalog" });

const customerOrder = { audience: "customer", category: "orders", importance: "normal", tag: "customer-order", group: "customer" } as const;
const driverWork = { audience: "driver", category: "work", importance: "normal", tag: "driver-route", group: "driver" } as const;
const shopAttention = { audience: "shop", importance: "normal", tag: "shop-attention", group: "attention" } as const;

const account = (): DriverDestination => ({ kind: "account" });
/** A vehicle, a duty session, a report: one thing each, so a later one never replaces it on the lock screen. */
const driverNotice = { audience: "driver", category: "work", importance: "normal", tag: "driver-notice", group: "driver" } as const;

/** 124: important, so nothing a driver chooses can stop it. */
const driverPin = { audience: "driver", category: "important", importance: "normal", tag: "driver-pin", group: "driver" } as const;

// ---- a route in words (135) ----
const drops = (n: number) => (n === 1 ? "1 drop" : `${n} drops`);
/** The entry's own words when the route is not known (it was removed between the change and the read). */
const routeWords =
  (general: { title: string; body: string }, words: (r: RouteFacts) => { title: string; body: string }) =>
  (s: NotificationSubject) => (s.route ? words(s.route) : general);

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
  order_out_for_delivery: { ...customerOrder, title: "On the way", body: "Your order is on the way.", destination: theOrder },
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
  // 135: the entity is the attempt; the new day follows as `order_delivery_changed` once the bags are back.
  order_delivery_failed: {
    ...customerOrder, title: "We couldn't deliver your order today", body: "We'll try again on the next delivery day.", destination: itsOrder,
  },
  // 135: the order missed its day (an exception); once per order and day.
  order_running_late: {
    ...customerOrder, title: "Your order is running late", body: "We'll be in touch.", destination: theOrder,
  },
  // 135: the attempts limit. The email says the attempts, the items and the amount refunded.
  order_not_delivered: {
    ...customerOrder, category: "important", importance: "important", title: "We couldn't deliver your order", body: "We're refunding your items.", destination: theOrder,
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

  // A driver's route: no stop, address or order in the banner.
  route_assigned: {
    ...driverWork, title: "Your route is ready", body: "Open it to see your first pickup.", destination: theRoute,
    words: routeWords({ title: "Your route is ready", body: "Open it to see your first pickup." }, (r) => ({
      title: "Your route is ready",
      body: r.firstPickup ? `${drops(r.drops)} · first pickup ${r.firstPickup}` : drops(r.drops),
    })),
  },
  route_changed: {
    ...driverWork, title: "Your route changed", body: "Open it to see what's next.", destination: theRoute,
    words: routeWords({ title: "Your route changed", body: "Open it to see what's next." }, (r) => ({ title: "Your route changed", body: `${drops(r.drops)} now` })),
  },
  // No longer theirs: Today says what is.
  route_withdrawn: {
    ...driverWork, title: "Your route was withdrawn", body: "It is no longer yours to do.", destination: today,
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
  // The entity is the Effy date.
  driver_routes_today: {
    ...driverWork,
    importance: "important",
    title: "You have a route today",
    body: "Open Today to see it.",
    destination: today,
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
  // 135: the order came off its route; the warehouse finds the bag and marks the package Ready again.
  shop_bag_missing: {
    ...shopAttention, category: "orders", title: "A bag wasn't found at pickup", body: "Find the bag and mark the package Ready again.", destination: theQueue,
  },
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
