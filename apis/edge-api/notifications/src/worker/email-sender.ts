// Resolves what it renders at send time from the entity id: the outbox carries routing ids only. The
// address was snapshotted at enqueue and is never looked up here.
import { emailCopySql, emailPictureAddress, logger, pooled, type Queryable } from "@effy/edge-shared";
import { customerWords, type EntryKind } from "@effy/edge-shared/points";
import { arrivesLine, courierSentence, customerWebUrlFor, DRIVER_PIN_EMAILS, OPERATING_TZ } from "@effy/shared-types";
import { emailImageOf, emailRecipientOf, isSuppressed, messageEmailVars, type MessageEmail } from "@effy/edge-shared/notifications";
import { identityFromEnv, MailConfigError } from "@effy/emails";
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
  // 134.
  order_not_supplied: "order-not-supplied",
  order_sent_by_courier: "order-sent-by-courier",
  order_delivery_failed: "order-delivery-failed",
  order_running_late: "order-running-late",
  // 135.
  order_not_delivered: "order-not-delivered",
  points_credited: "points-credited",
  points_expiring: "points-expiring",
  order_delivery_changed: "order-delivery-changed",
  // 124.
  driver_pin_set: "driver-pin",
  driver_pin_changed: "driver-pin",
  driver_pin_cleared: "driver-pin",
} as const satisfies Partial<Record<NotificationType, string>>;

export { loadOutForDelivery, loadRefunded, loadCancelled, loadSentByCourier, loadDeliveryFailed, loadRunningLate, loadNotDelivered };

// ---- pilot fixes 19-22 and 134: refund, cancellation (incl. could not supply), sent by courier, a failed and a late delivery ----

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

/**
 * 135: the attempts limit - how many attempts, what is refunded (the items; the fee is kept) and how much. Held under a
 * dispute, the amount is left out (the customer is told nothing of a dispute).
 */
async function loadNotDelivered(orderId: string, db: Queryable) {
  const r = (
    await db.query<{ order_number: string; attempts: number; items: string | null; amount: string | null; card_amount: string | null; points_returned: number | null; status: string | null }>(
      `SELECT o.order_number,
              (SELECT count(*)::int FROM public.delivery_attempt a WHERE a.order_id = o.id) AS attempts,
              (SELECT string_agg(rl.quantity || ' x ' || oi.product_name, ', ' ORDER BY oi.created_at)
                 FROM public.refund_line rl JOIN public.order_item oi ON oi.id = rl.order_item_id WHERE rl.refund_id = x.id) AS items,
              x.amount::text, x.card_amount::text, x.points_returned, x.status
         FROM public."order" o
         LEFT JOIN LATERAL (SELECT id, amount, card_amount, points_returned, status FROM public.refund
                             WHERE order_id = o.id AND idempotency_key = 'cnd:' || o.id::text) x ON true
        WHERE o.id = $1`,
      [orderId],
    )
  ).rows[0];
  if (!r) return null;
  const sent = r.amount !== null && r.status !== null && r.status !== "held" && r.status !== "refused";
  const card = r.card_amount === null ? Number(r.amount ?? 0) : Number(r.card_amount);
  return {
    orderNumber: r.order_number,
    attempts: String(Math.max(1, r.attempts)),
    items: r.items ?? "Your items",
    ...(sent ? { refund: { amount: aud(r.amount!), whenLine: whenLineOf(card, r.points_returned ?? 0) } } : {}),
  };
}

/** 134: every courier part was sent - the estimate it was sold with and each tracking link (never a warehouse). */
async function loadSentByCourier(orderId: string, db: Queryable) {
  const r = (
    await db.query<{ order_number: string; courier_estimate: string | null; links: string[] | null }>(
      `SELECT o.order_number, o.courier_estimate,
              array_agg(sf.courier_tracking_url ORDER BY sf.courier_sent_at) FILTER (WHERE sf.courier_tracking_url IS NOT NULL) AS links
         FROM public."order" o
         LEFT JOIN public.shop_fulfillment sf ON sf.order_id = o.id AND sf.status = 'sent_by_courier'
        WHERE o.id = $1
        GROUP BY o.id`,
      [orderId],
    )
  ).rows[0];
  if (!r) return null;
  const links = r.links ?? [];
  return {
    orderNumber: r.order_number,
    estimate: courierSentence(r.courier_estimate ?? ""),
    tracking: links.slice(0, 10).map((url) => ({ url })),
    ...(links.length === 0 ? { trackingLater: true } : {}),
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

async function loadDeliveryFailed(attemptId: string, db: Queryable) {
  const r = (
    await db.query<{ order_id: string; order_number: string; reason: string }>(
      `SELECT o.id::text AS order_id, o.order_number, a.reason
         FROM public.delivery_attempt a
         JOIN public."order" o ON o.id = a.order_id
        WHERE a.id = $1`,
      [attemptId],
    )
  ).rows[0];
  if (!r) return null;
  return { orderId: r.order_id, vars: { orderNumber: r.order_number, reasonLine: FAILED_BECAUSE[r.reason] ?? FAILED_BECAUSE.other! } };
}

async function loadRunningLate(orderId: string, db: Queryable) {
  const r = (await db.query<{ order_number: string }>(`SELECT o.order_number FROM public."order" o WHERE o.id = $1`, [orderId])).rows[0];
  return r ? { orderNumber: r.order_number } : null;
}

export function hasEmailTemplate(type: NotificationType): boolean {
  return type in EMAIL_TEMPLATES;
}

/** Up to four of the order's product pictures that have an email copy, for the delivery emails. */
async function loadPhotos(orderId: string, db: Queryable): Promise<{ name: string; imageUrl: string }[]> {
  const rows = (
    await db.query<{ name: string; image_key: string; email_copy: boolean | null }>(
      `SELECT oi.product_name AS name, pm.storage_key AS image_key, ${emailCopySql("pm.storage_key")} AS email_copy
         FROM public.order_item oi
         JOIN public.product_media pm ON pm.product_id = oi.product_id AND pm.is_primary
        WHERE oi.order_id = $1
        ORDER BY oi.created_at`,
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
            (SELECT MAX(rs.finished_at) FROM public.route_stop rs
              WHERE rs.order_id = o.id AND rs.kind = 'drop' AND rs.status = 'done') AS delivered_at,
            EXISTS (SELECT 1 FROM public.route_stop rs JOIN public.delivery_proof dp ON dp.stop_id = rs.id
                     WHERE rs.order_id = o.id AND rs.kind = 'drop' AND dp.method IN ('photo', 'contactless')
                       AND dp.media_key IS NOT NULL) AS has_photo
       FROM public."order" o
      WHERE o.id = $1`,
    [orderId],
  );
  return res.rows[0] ?? null;
}

/** Pilot fix 14: an Effy order on its way - it is delivered on the day it goes out (133: a day, never a window). */
async function loadOutForDelivery(orderId: string, db: Queryable) {
  const row = (
    await db.query<{ order_number: string }>(
      `SELECT o.order_number FROM public."order" o WHERE o.id = $1 AND o.delivery_type = 'effy'`,
      [orderId],
    )
  ).rows[0];
  return row ? { orderNumber: row.order_number, arrival: "Today" } : null;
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

/** 133: staff changed the order's delivery day. Selects nothing about the staff reason or who changed it. */
async function loadDeliveryChanged(changeId: string, db: Queryable, now = new Date()) {
  const row = (
    await db.query<{ order_id: string; order_number: string; to_date: string }>(
      `SELECT o.id::text AS order_id, o.order_number, x.to_date::text AS to_date
         FROM public.order_delivery_day_change x
         JOIN public."order" o ON o.id = x.order_id
        WHERE x.id = $1`,
      [changeId],
    )
  ).rows[0];
  if (!row) return null;
  return { orderId: row.order_id, orderNumber: row.order_number, dayLine: arrivesLine(row.to_date, now) };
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
        if (!c) return { ok: false, prune: false, errorClass: "delivery_day_change_not_found" };
        const { orderId, ...vars } = c;
        res = await sendEmail("order-delivery-changed", { ...vars, orderUrl: customerWebUrlFor(site, { kind: "order", orderId }) }, { to, audience: "customer" }, logger);
      } else if (type === "order_refunded" || type === "order_delivery_failed") {
        const loaded = type === "order_refunded" ? await loadRefunded(entityId, db) : await loadDeliveryFailed(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: type === "order_refunded" ? "refund_not_found" : "failure_not_found" };
        res = await sendEmail(
          type === "order_refunded" ? "order-refunded" : "order-delivery-failed",
          { ...loaded.vars, orderUrl: customerWebUrlFor(site, { kind: "order", orderId: loaded.orderId }) } as never,
          { to, audience: "customer" },
          logger,
        );
      } else if (type === "order_not_delivered") {
        const loaded = await loadNotDelivered(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
        res = await sendEmail("order-not-delivered", { ...loaded, orderUrl: customerWebUrlFor(site, { kind: "order", orderId: entityId }) }, { to, audience: "customer" }, logger);
      } else if (type === "order_cancelled" || type === "order_not_supplied" || type === "order_sent_by_courier" || type === "order_running_late") {
        const orderUrl = customerWebUrlFor(site, { kind: "order", orderId: entityId });
        const loaded = type === "order_cancelled" || type === "order_not_supplied"
          ? await loadCancelled(entityId, db)
          : type === "order_sent_by_courier" ? await loadSentByCourier(entityId, db) : await loadRunningLate(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
        res = await sendEmail(EMAIL_TEMPLATES[type], { ...loaded, orderUrl } as never, { to, audience: "customer" }, logger);
      } else if (type === "order_out_for_delivery") {
        const loaded = await loadOutForDelivery(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
        const photos = await loadPhotos(entityId, db);
        res = await sendEmail(
          "order-out-for-delivery",
          { ...loaded, orderUrl: customerWebUrlFor(site, { kind: "order", orderId: entityId }), photos },
          { to, audience: "customer" },
          logger,
        );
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
            photos,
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
