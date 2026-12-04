// Resolves what it renders at send time from the entity id: the outbox carries routing ids only. The
// address was snapshotted at enqueue and is never looked up here.
import { emailCopySql, emailPictureAddress, logger, pooled, type Queryable } from "@effy/edge-shared";
import { customerCompensationOf } from "@effy/edge-shared/delivery";
import { customerWords, type EntryKind } from "@effy/edge-shared/points";
import { compensationLine, courierEstimateSentence, customerWebUrlFor, DELIVERY_TYPE_WORDS, DRIVER_PIN_EMAILS, formatArrival, movedLines, OPERATING_TZ } from "@effy/shared-types";
import { emailImageOf, emailRecipientOf, isSuppressed, messageEmailVars, type MessageEmail } from "@effy/edge-shared/notifications";
import { identityFromEnv, MailConfigError, type DataFor } from "@effy/emails";
import { sendEmail } from "@effy/emails/send";

import type { SendResult } from "../fcm/sender";
import type { NotificationType } from "@effy/edge-shared/notifications";

/** A delivery date is the shopper's day, not the server's. */
const TZ = OPERATING_TZ;

/** `order_paid` must never appear: its email is the receipt, via `receipt_dispatch`. */
const EMAIL_TEMPLATES = {
  order_delivered: "order-delivered",
  order_out_for_delivery: "order-out-for-delivery",
  // Pilot fixes 19-22.
  order_refunded: "order-refunded",
  order_cancelled: "order-cancelled",
  order_items_unavailable: "order-items-unavailable",
  order_delivery_failed: "order-delivery-failed",
  order_running_late: "order-running-late",
  points_credited: "points-credited",
  points_expiring: "points-expiring",
  order_with_courier: "order-with-courier",
  order_delivery_changed: "order-delivery-changed",
  // 124.
  driver_pin_set: "driver-pin",
  driver_pin_changed: "driver-pin",
  driver_pin_cleared: "driver-pin",
} as const satisfies Partial<Record<NotificationType, string>>;

export { loadOutForDelivery, loadRefunded, loadCancelled, loadUnavailable, loadDeliveryFailed, loadRunningLate };

// ---- pilot fixes 19-22: refund, cancellation, unavailable items, a failed and a late delivery ----

const aud = (amount: string | number) => `$${Number(amount).toFixed(2)}`;

/** When money reaches the customer: the card part takes the bank's time, points are back at once. */
function whenLineOf(cardAmount: number, points: number): string {
  if (cardAmount > 0 && points > 0) return "The card part usually reaches your card in 5 to 10 business days; your Effy points are back in your account now.";
  if (points > 0) return "It's back in your account as Effy points now.";
  return "It usually reaches your card in 5 to 10 business days.";
}

/** What a refund was for, in the customer's words (never a shop or a staff note). */
const REFUND_FOR: Record<string, string> = {
  item_not_supplied: "items we couldn't supply",
  item_unusable: "items that weren't usable",
  goodwill: "a goodwill refund from Effy",
  courier_override: "your delivery",
};

async function loadRefunded(refundId: string, db: Queryable) {
  const r = (
    await db.query<{ order_id: string; order_number: string; amount: string; card_amount: string | null; points_returned: number; reason: string }>(
      `SELECT o.id::text AS order_id, o.order_number, r.amount::text, r.card_amount::text, r.points_returned, r.reason
         FROM public.refund r JOIN public."order" o ON o.id = r.order_id WHERE r.id = $1`,
      [refundId],
    )
  ).rows[0];
  if (!r) return null;
  const card = r.card_amount === null ? Number(r.amount) : Number(r.card_amount);
  return {
    orderId: r.order_id,
    vars: { orderNumber: r.order_number, amount: aud(r.amount), forWhat: REFUND_FOR[r.reason] ?? "your order", whenLine: whenLineOf(card, r.points_returned) },
  };
}

async function loadCancelled(orderId: string, db: Queryable) {
  const r = (
    await db.query<{ order_number: string; amount: string | null; card_amount: string | null; points_returned: number | null }>(
      `SELECT o.order_number, x.amount::text, x.card_amount::text, x.points_returned
         FROM public."order" o
         LEFT JOIN LATERAL (SELECT amount, card_amount, points_returned FROM public.refund
                             WHERE order_id = o.id AND kind = 'cancellation' AND status <> 'refused'
                             ORDER BY created_at DESC LIMIT 1) x ON true
        WHERE o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!r) return null;
  const refunded = r.amount !== null && Number(r.amount) > 0;
  const card = r.card_amount === null ? Number(r.amount ?? 0) : Number(r.card_amount);
  return {
    orderNumber: r.order_number,
    ...(refunded ? { refund: { amount: aud(r.amount!), whenLine: whenLineOf(card, r.points_returned ?? 0) } } : {}),
  };
}

/** Every item the customer won't get, as the order page lists it (sold names, sizes included). */
async function loadUnavailable(orderId: string, db: Queryable) {
  const order = (await db.query<{ order_number: string }>(`SELECT order_number FROM public."order" WHERE id = $1`, [orderId])).rows[0];
  if (!order) return null;
  const items = (
    await db.query<{ name: string; quantity: number; image_key: string | null; email_copy: boolean | null }>(
      `SELECT CASE WHEN oi.variant_label IS NULL THEN oi.product_name ELSE oi.product_name || ' - ' || oi.variant_label END AS name,
              CASE WHEN sf.status = 'unfulfillable' THEN oi.quantity ELSE fi.unavailable_quantity END AS quantity,
              pm.storage_key AS image_key, ${emailCopySql("pm.storage_key")} AS email_copy
         FROM public.shop_fulfillment sf
         JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
         LEFT JOIN public.fulfillment_item fi ON fi.shop_fulfillment_id = sf.id AND fi.order_item_id = oi.id
         LEFT JOIN public.product_media pm ON pm.product_id = oi.product_id AND pm.is_primary
        WHERE sf.order_id = $1
          AND (sf.status = 'unfulfillable'
               OR (sf.status IN ('ready_for_pickup', 'collected', 'delivered') AND fi.unavailable_quantity > 0))
        ORDER BY name`,
      [orderId],
    )
  ).rows;
  if (items.length === 0) return null;
  return {
    orderNumber: order.order_number,
    count: items.length,
    // The email lists at most 60 (its cap); the count is all of them.
    items: items.slice(0, 60).map((i) => ({ name: i.name, quantity: String(i.quantity), imageUrl: emailPictureAddress(i.image_key, i.email_copy, "thumb") })),
  };
}

/** Why, in plain words; the driver's own note is never sent (it may name a neighbour). */
const FAILED_BECAUSE: Record<string, string> = {
  nobody_home: "no one was home.",
  wrong_address: "we couldn't find the address.",
  customer_refused: "the delivery was refused at the door.",
  access_blocked: "we couldn't get in - a locked gate, door or building.",
  other: "something stopped the delivery.",
};

async function loadDeliveryFailed(failureId: string, db: Queryable) {
  const r = (
    await db.query<{ order_id: string; order_number: string; reason: string }>(
      `SELECT o.id::text AS order_id, o.order_number, f.reason
         FROM public.delivery_attempt_failure f
         JOIN public.round_stop rs ON rs.id = f.stop_id
         JOIN public."order" o ON o.id = rs.order_id
        WHERE f.id = $1`,
      [failureId],
    )
  ).rows[0];
  if (!r) return null;
  return { orderId: r.order_id, vars: { orderNumber: r.order_number, reasonLine: FAILED_BECAUSE[r.reason] ?? FAILED_BECAUSE.other! } };
}

async function loadRunningLate(orderId: string, db: Queryable, now = new Date()) {
  const r = (
    await db.query<{ order_number: string; window_start: Date | null; window_end: Date | null }>(
      `SELECT o.order_number, d.window_start, d.window_end
         FROM public."order" o
         LEFT JOIN LATERAL (SELECT window_start, window_end FROM public.order_package_delivery
                             WHERE order_id = o.id AND window_start IS NOT NULL ORDER BY window_start LIMIT 1) d ON true
        WHERE o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!r) return null;
  const windowLine = r.window_start && r.window_end
    ? formatArrival({ promisedFrom: null, promisedTo: null, windowStart: r.window_start.toISOString(), windowEnd: r.window_end.toISOString() }, now)
    : "the time you chose";
  return { orderNumber: r.order_number, windowLine };
}

export function hasEmailTemplate(type: NotificationType): boolean {
  return type in EMAIL_TEMPLATES;
}

/** Up to four of the order's product pictures that have an email copy, for the delivery emails. Never a shop or a parcel. */
export async function loadPhotos(orderId: string, db: Queryable): Promise<{ name: string; imageUrl: string }[]> {
  const rows = (
    await db.query<{ name: string; image_key: string; email_copy: boolean | null }>(
      `SELECT name, image_key, email_copy FROM (
         SELECT DISTINCT ON (pm.storage_key) oi.product_name AS name, pm.storage_key AS image_key,
                ${emailCopySql("pm.storage_key")} AS email_copy, oi.created_at
           FROM public.order_item oi
           JOIN public.product_media pm ON pm.product_id = oi.product_id AND pm.is_primary
          WHERE oi.order_id = $1
          ORDER BY pm.storage_key, oi.created_at
       ) p ORDER BY created_at`,
      [orderId],
    )
  ).rows;
  return rows
    .map((r) => ({ name: r.name, imageUrl: emailPictureAddress(r.image_key, r.email_copy, "thumb") }))
    .filter((p): p is { name: string; imageUrl: string } => p.imageUrl !== undefined)
    .slice(0, 4);
}

interface DeliveredRow {
  order_number: string;
  delivered_at: string | null;
  /** Pilot fix 24: a door photo is on the order page. */
  has_photo: boolean;
}

/** The day its last package arrived. */
async function loadDelivered(orderId: string, db: Queryable): Promise<DeliveredRow | null> {
  const res = await db.query<DeliveredRow>(
    `SELECT o.order_number,
            (SELECT MAX(pa.arrived_at)
               FROM public.shop_fulfillment sf
               JOIN public.package_arrival pa ON pa.shop_fulfillment_id = sf.id
              WHERE sf.order_id = o.id) AS delivered_at,
            EXISTS (SELECT 1 FROM public.round_stop rs JOIN public.delivery_proof dp ON dp.stop_id = rs.id
                     WHERE rs.order_id = o.id AND rs.kind = 'customer_drop' AND dp.method IN ('photo', 'contactless')
                       AND dp.media_key IS NOT NULL) AS has_photo
       FROM public."order" o
      WHERE o.id = $1`,
    [orderId],
  );
  return res.rows[0] ?? null;
}

/**
 * Pilot fix 14: an Effy order that has just left the hub. "Arriving" is its window today when it was sold a time (085:
 * `window`, or NULL from before then), else just "Today" - a day-only or "as soon as possible" order was never told hours,
 * and the van delivers on the day it leaves. Selects nothing about the shop, the driver or the parcels.
 */
async function loadOutForDelivery(orderId: string, db: Queryable, now = new Date()) {
  const row = (
    await db.query<{ order_number: string; promise: string | null; window_start: Date | null; window_end: Date | null }>(
      `SELECT o.order_number, o.delivery_promise AS promise, d.window_start, d.window_end
         FROM public."order" o
         LEFT JOIN LATERAL (
           SELECT window_start, window_end FROM public.order_package_delivery
            WHERE order_id = o.id AND window_start IS NOT NULL AND window_end IS NOT NULL
            ORDER BY window_start LIMIT 1
         ) d ON true
        WHERE o.id = $1 AND o.delivery_type = 'effy'`,
      [orderId],
    )
  ).rows[0];
  if (!row) return null;
  const timed = (row.promise === null || row.promise === "window") && row.window_start && row.window_end;
  const arrival = timed
    ? formatArrival({ promisedFrom: null, promisedTo: null, windowStart: row.window_start!.toISOString(), windowEnd: row.window_end!.toISOString() }, now)
    : "Today";
  return { orderNumber: row.order_number, arrival };
}

/** A date, never a time: the timestamp is a button press, not the doorbell. */
function formatDeliveredOn(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  const when = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "full", timeZone: TZ }).format(when);
}

const points = (n: number) => new Intl.NumberFormat("en-AU").format(n);
const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
/** At noon, so no zone moves it to another day. */
const longDate = (ymd: string) => new Intl.DateTimeFormat("en-AU", { dateStyle: "full", timeZone: TZ }).format(new Date(`${ymd}T12:00:00+10:00`));

/** Reason words from the account page's vocabulary; the staff note is not selected. */
async function loadCredited(entryId: string, db: Queryable) {
  const row = (
    await db.query<{ kind: string; points: number; reason: string; order_number: string | null; last_day: string; cents_per_point: number }>(
      `SELECT e.kind, e.points, e.reason, o.order_number,
              ((e.expires_at - interval '1 second') AT TIME ZONE '${TZ}')::date::text AS last_day,
              (SELECT cents_per_point FROM public.points_settings WHERE id = 1) AS cents_per_point
         FROM public.points_entry e
         LEFT JOIN public."order" o ON o.id = e.order_id
        WHERE e.id = $1 AND e.points > 0`,
      [entryId],
    )
  ).rows[0];
  if (!row) return null;
  return {
    points: points(row.points),
    value: dollars(row.points * row.cents_per_point),
    reasonWords: customerWords(row.kind as EntryKind, row.reason, row.order_number),
    expiresOn: longDate(row.last_day),
  };
}

async function loadExpiring(noticeId: string, db: Queryable) {
  const row = (
    await db.query<{ points: number; expiry_date: string; cents_per_point: number }>(
      `SELECT n.points, n.expiry_date::text AS expiry_date,
              (SELECT cents_per_point FROM public.points_settings WHERE id = 1) AS cents_per_point
         FROM public.points_expiry_notice n WHERE n.id = $1`,
      [noticeId],
    )
  ).rows[0];
  if (!row) return null;
  return { points: points(row.points), value: dollars(row.points * row.cents_per_point), expiresOn: longDate(row.expiry_date) };
}

/** Selects nothing about the shop, other parcels or the fee. */
async function loadWithCourier(consignmentId: string, db: Queryable) {
  return (
    await db.query<{ order_id: string; order_number: string; courier_name: string; reference: string | null; tracking_url: string | null }>(
      `SELECT o.id::text AS order_id, o.order_number, s.courier_name, c.reference, c.tracking_url
         FROM public.courier_consignment c
         JOIN public.courier_service s ON s.id = c.courier_service_id
         JOIN public.shop_fulfillment sf ON sf.id = c.shop_fulfillment_id
         JOIN public."order" o ON o.id = sf.order_id
        WHERE c.id = $1`,
      [consignmentId],
    )
  ).rows[0] ?? null;
}

/** Selects nothing about the staff reason, the courier fee or the difference. */
async function loadDeliveryChanged(overrideId: string, db: Queryable) {
  const row = (
    await db.query<{
      order_id: string; order_number: string; to_type: "effy" | "courier"; compensation: string; amount_cents: number; points: number | null;
      estimate: string | null; window_start: string | null; window_end: string | null;
    }>(
      `SELECT o.id::text AS order_id, o.order_number, x.to_type, x.compensation, x.amount_cents, x.points,
              s.estimate_text AS estimate, x.window_start::text AS window_start, x.window_end::text AS window_end
         FROM public.delivery_override x
         JOIN public."order" o ON o.id = x.order_id
         LEFT JOIN public.courier_service s ON s.id = x.courier_service_id
        WHERE x.id = $1`,
      [overrideId],
    )
  ).rows[0];
  if (!row) return null;
  const moved = { to: row.to_type, at: "", compensation: customerCompensationOf(row) };
  const comp = row.to_type === "courier" ? compensationLine(moved.compensation) : null;
  const arrivalLine = row.to_type === "courier"
    ? courierEstimateSentence(row.estimate ?? "")
    : `${DELIVERY_TYPE_WORDS.effy} · ${formatArrival({ promisedFrom: null, promisedTo: null, windowStart: row.window_start, windowEnd: row.window_end }, new Date())}`;
  return {
    orderId: row.order_id,
    orderNumber: row.order_number,
    movedLine: movedLines(moved)[0]!,
    arrivalLine,
    ...(comp ? { compensationLine: comp } : {}),
  };
}

/** One link or none: a courier's tracking address is shown only when it is https (an email refuses anything else). */
export function withCourierData(
  c: { order_id: string; order_number: string; courier_name: string; reference: string | null; tracking_url: string | null },
  site: string,
): DataFor<"order-with-courier"> {
  const tracking = c.tracking_url?.trim() ?? "";
  return {
    orderNumber: c.order_number,
    courierName: c.courier_name,
    ...(c.reference?.trim() ? { reference: c.reference.trim() } : {}),
    ...(/^https:\/\/\S+$/.test(tracking) ? { trackingUrl: tracking } : {}),
    orderUrl: customerWebUrlFor(site, { kind: "order", orderId: c.order_id }),
  };
}

export interface EmailSenderOptions {
  siteUrl: string;
  /** 115: the edge API's public address, for the one-click unsubscribe (RFC 8058) a mail program posts to. */
  edgeUrl?: string;
}

/** "suppressed": the address bounces or complained (038 deliverability) - not sent, never retried. */
export type MessageEmailResult = SendResult | "suppressed";
export type { MessageEmail };

export function createEmailSender(opts: EmailSenderOptions) {
  let identity: ReturnType<typeof identityFromEnv> | null = null;
  try {
    identity = identityFromEnv();
  } catch (err) {
    if (!(err instanceof MailConfigError)) throw err;
    logger.warn({ err }, "notifications: mail is not configured - email rows will retry");
  }

  return {
    mailerConfigured: identity !== null,

    /** 115: a back-office message by email. Suppressed addresses are not sent to (marketing and service alike). */
    /**
     * `db` is the drain's batch transaction: the Lambda's pool has ONE connection, which that transaction holds, so a
     * read through `pooled` here waited 5 s, threw, and rolled back the batch - its pushes re-sent every minute (dev,
     * 2026-11-13).
     */
    async sendMessage(m: MessageEmail, db: Queryable = pooled): Promise<MessageEmailResult> {
      if (!identity) return { ok: false, prune: false, errorClass: "mail_not_configured" };
      if (await isSuppressed(db, m.to)) return "suppressed";
      const site = opts.siteUrl.replace(/\/$/, "");
      const edge = (opts.edgeUrl ?? "").replace(/\/$/, "");
      const built = messageEmailVars(m, await emailRecipientOf(db, m.recipientSub), { site, edge }, await emailImageOf(db, m.imageUrl));
      if (!built) return { ok: false, prune: false, errorClass: "no_unsubscribe_token" };
      const res = built.offer
        ? await sendEmail("message-offer", built.offer, { to: m.to, audience: "customer", headers: built.headers }, logger)
        : await sendEmail("message", built.vars, { to: m.to, audience: "customer" }, logger);
      return res.outcome === "sent" ? { ok: true, prune: false } : { ok: false, prune: false, errorClass: "send_failed" };
    },

    /** `db`: the drain's batch transaction (see `sendMessage`). */
    async send(to: string, type: NotificationType, entityId: string, db: Queryable = pooled): Promise<SendResult> {
      if (!identity) return { ok: false, prune: false, errorClass: "mail_not_configured" };
      if (!hasEmailTemplate(type)) {
        // This type has no template on this channel: not retryable.
        return { ok: false, prune: false, errorClass: "no_email_template" };
      }

      const site = opts.siteUrl.replace(/\/$/, "");
      let res: Awaited<ReturnType<typeof sendEmail>>;
      if (type === "driver_pin_set" || type === "driver_pin_changed" || type === "driver_pin_cleared") {
        res = await sendEmail("driver-pin", { ...DRIVER_PIN_EMAILS[type] }, { to, audience: "driver" }, logger);
      } else if (type === "points_credited" || type === "points_expiring") {
        // 116: the points page the app also opens (the old `/account?tab=points` was never an app page).
        const pointsUrl = customerWebUrlFor(site, { kind: "points" });
        if (type === "points_credited") {
          const loaded = await loadCredited(entityId, db);
          if (!loaded) return { ok: false, prune: false, errorClass: "points_entry_not_found" };
          res = await sendEmail("points-credited", { ...loaded, pointsUrl }, { to, audience: "customer" }, logger);
        } else {
          const loaded = await loadExpiring(entityId, db);
          if (!loaded) return { ok: false, prune: false, errorClass: "points_notice_not_found" };
          res = await sendEmail("points-expiring", { ...loaded, pointsUrl, shopUrl: customerWebUrlFor(site, { kind: "home" }) }, { to, audience: "customer" }, logger);
        }
      } else if (type === "order_delivery_changed") {
        const c = await loadDeliveryChanged(entityId, db);
        if (!c) return { ok: false, prune: false, errorClass: "delivery_override_not_found" };
        const { orderId, ...vars } = c;
        res = await sendEmail("order-delivery-changed", { ...vars, orderUrl: customerWebUrlFor(site, { kind: "order", orderId }) }, { to, audience: "customer" }, logger);
      } else if (type === "order_refunded") {
        const loaded = await loadRefunded(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "refund_not_found" };
        res = await sendEmail("order-refunded", { ...loaded.vars, orderUrl: customerWebUrlFor(site, { kind: "order", orderId: loaded.orderId }) }, { to, audience: "customer" }, logger);
      } else if (type === "order_delivery_failed") {
        const loaded = await loadDeliveryFailed(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "failure_not_found" };
        res = await sendEmail("order-delivery-failed", { ...loaded.vars, orderUrl: customerWebUrlFor(site, { kind: "order", orderId: loaded.orderId }) }, { to, audience: "customer" }, logger);
      } else if (type === "order_cancelled" || type === "order_items_unavailable" || type === "order_running_late") {
        const orderUrl = customerWebUrlFor(site, { kind: "order", orderId: entityId });
        if (type === "order_cancelled") {
          const loaded = await loadCancelled(entityId, db);
          if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
          res = await sendEmail("order-cancelled", { ...loaded, orderUrl }, { to, audience: "customer" }, logger);
        } else if (type === "order_items_unavailable") {
          const loaded = await loadUnavailable(entityId, db);
          if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
          res = await sendEmail("order-items-unavailable", { ...loaded, orderUrl }, { to, audience: "customer" }, logger);
        } else {
          const loaded = await loadRunningLate(entityId, db);
          if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
          res = await sendEmail("order-running-late", { ...loaded, orderUrl }, { to, audience: "customer" }, logger);
        }
      } else if (type === "order_out_for_delivery") {
        const loaded = await loadOutForDelivery(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
        const photos = await loadPhotos(entityId, db);
        res = await sendEmail(
          "order-out-for-delivery",
          { ...loaded, orderUrl: customerWebUrlFor(site, { kind: "order", orderId: entityId }), ...(photos.length ? { photos } : {}) },
          { to, audience: "customer" },
          logger,
        );
      } else if (type === "order_with_courier") {
        const c = await loadWithCourier(entityId, db);
        if (!c) return { ok: false, prune: false, errorClass: "consignment_not_found" };
        res = await sendEmail("order-with-courier", withCourierData(c, site), { to, audience: "customer" }, logger);
      } else {
        const loaded = await loadDelivered(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
        const orderUrl = customerWebUrlFor(site, { kind: "order", orderId: entityId });
        const photos = await loadPhotos(entityId, db);
        res = await sendEmail(
          "order-delivered",
          {
            orderNumber: loaded.order_number,
            deliveredOn: formatDeliveredOn(loaded.delivered_at),
            orderUrl,
            // Pilot fix 24: the door photo is on the order page.
            ...(loaded.has_photo === true ? { photoUrl: `${orderUrl}#delivery-photo` } : {}),
            ...(photos.length ? { photos } : {}),
          },
          { to, audience: "customer" },
          logger,
        );
      }

      return res.outcome === "sent"
        ? { ok: true, prune: false }
        // Always false here; bounces are handled by the deliverability path.
        : { ok: false, prune: false, errorClass: "send_failed" };
    },
  };
}
