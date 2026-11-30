// Resolves what it renders at send time from the entity id: the outbox carries routing ids only. The
// address was snapshotted at enqueue and is never looked up here.
import { logger, pooled, type Queryable } from "@effy/edge-shared";
import { customerCompensationOf } from "@effy/edge-shared/delivery";
import { customerWords, type EntryKind } from "@effy/edge-shared/points";
import { compensationLine, courierEstimateSentence, customerWebUrlFor, DELIVERY_TYPE_WORDS, formatArrival, movedLines, OPERATING_TZ } from "@effy/shared-types";
import { emailRecipientOf, isSuppressed, messageEmailVars, type MessageEmail } from "@effy/edge-shared/notifications";
import { identityFromEnv, MailConfigError } from "@effy/email-kit";
import { sendEmail } from "@effy/email-kit/send";

import type { SendResult } from "../fcm/sender";
import type { NotificationType } from "@effy/edge-shared/notifications";

/** A delivery date is the shopper's day, not the server's. */
const TZ = OPERATING_TZ;

/** `order_paid` must never appear: its email is the receipt, via `receipt_dispatch`. */
const EMAIL_TEMPLATES = {
  order_delivered: "order-delivered",
  order_out_for_delivery: "order-out-for-delivery",
  points_credited: "points-credited",
  points_expiring: "points-expiring",
  order_with_courier: "order-with-courier",
  order_delivery_changed: "order-delivery-changed",
} as const satisfies Partial<Record<NotificationType, string>>;

export { loadOutForDelivery };

export function hasEmailTemplate(type: NotificationType): boolean {
  return type in EMAIL_TEMPLATES;
}

interface DeliveredRow {
  order_number: string;
  delivered_at: string | null;
}

/** The day its last package arrived. */
async function loadDelivered(orderId: string, db: Queryable): Promise<DeliveredRow | null> {
  const res = await db.query<DeliveredRow>(
    `SELECT o.order_number,
            (SELECT MAX(pa.arrived_at)
               FROM public.shop_fulfillment sf
               JOIN public.package_arrival pa ON pa.shop_fulfillment_id = sf.id
              WHERE sf.order_id = o.id) AS delivered_at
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
const dollars = (cents: number) => (cents / 100).toFixed(2);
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
    valueAmount: dollars(row.points * row.cents_per_point),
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
  return { points: points(row.points), valueAmount: dollars(row.points * row.cents_per_point), expiresOn: longDate(row.expiry_date) };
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
    hasCompensation: comp !== null,
    compensationLine: comp ?? "",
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
      const built = messageEmailVars(m, await emailRecipientOf(db, m.recipientSub), { site, edge });
      if (!built) return { ok: false, prune: false, errorClass: "no_unsubscribe_token" };
      const res = await sendEmail("message", built.vars, { to: m.to, audience: "customer", headers: built.headers }, logger);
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
      if (type === "points_credited" || type === "points_expiring") {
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
      } else if (type === "order_out_for_delivery") {
        const loaded = await loadOutForDelivery(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
        res = await sendEmail(
          "order-out-for-delivery",
          { ...loaded, orderUrl: customerWebUrlFor(site, { kind: "order", orderId: entityId }) },
          { to, audience: "customer" },
          logger,
        );
      } else if (type === "order_with_courier") {
        const c = await loadWithCourier(entityId, db);
        if (!c) return { ok: false, prune: false, errorClass: "consignment_not_found" };
        res = await sendEmail(
          "order-with-courier",
          {
            orderNumber: c.order_number,
            courierName: c.courier_name,
            hasReference: c.reference !== null,
            reference: c.reference ?? "",
            hasTracking: c.tracking_url !== null,
            trackingUrl: c.tracking_url ?? "",
            orderUrl: customerWebUrlFor(site, { kind: "order", orderId: c.order_id }),
          },
          { to, audience: "customer" },
          logger,
        );
      } else {
        const loaded = await loadDelivered(entityId, db);
        if (!loaded) return { ok: false, prune: false, errorClass: "order_not_found" };
        res = await sendEmail(
          "order-delivered",
          {
            orderNumber: loaded.order_number,
            deliveredOn: formatDeliveredOn(loaded.delivered_at),
            orderUrl: customerWebUrlFor(site, { kind: "order", orderId: entityId }),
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
