// Every money value, quantity and date is formatted here: SES templates cannot format.
import {
  ARRIVAL_UNCONFIRMED, asapSentence, courierEstimateSentence, customerWebUrlFor, DELIVERY_WINDOW_WORDS, courierLines, DELIVERY_FEE_LINE_LABEL, formatArrival,
  type DeliveryFeeLineKind,
  OPERATING_TZ,
} from "@effy/shared-types";
import { emailPictureAddress, logger } from "@effy/edge-shared";
import { identityFromEnv, MailConfigError, type DataFor } from "@effy/emails";
import { sendEmail } from "@effy/emails/send";

import type { PendingReceipt, ReceiptSendResult } from "./drain";
import { loadReceipt, type ReceiptArrivalRow, type ReceiptItemRow } from "./repository";

/** "Today" is the shopper's day, not the server's. */
const TZ = OPERATING_TZ;

function money(amount: string | null, currency: string): string {
  const n = Number(amount ?? "0");
  if (!Number.isFinite(n)) return `${currency} ${amount ?? "0"}`;
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: currency || "AUD",
    currencyDisplay: "narrowSymbol",
  }).format(n);
}

/** An unknown kind is dropped rather than printed as a code. With no lines, the order's one fee (never "$0.00"). */
export function deliveryLinesVars(
  lines: { kind: string; amount: string }[],
  currency: string,
  fee: string | null = null,
): { label: string; amount: string }[] {
  const known = lines.filter((l): l is { kind: DeliveryFeeLineKind; amount: string } => l.kind in DELIVERY_FEE_LINE_LABEL);
  if (known.length > 0) return known.map((l) => ({ label: DELIVERY_FEE_LINE_LABEL[l.kind], amount: money(l.amount, currency) }));
  return isPositive(fee) ? [{ label: "Delivery", amount: money(fee, currency) }] : [];
}

function isPositive(amount: string | null): boolean {
  const n = Number(amount ?? "0");
  return Number.isFinite(n) && n > 0;
}

/** Unknown shapes degrade to nothing. */
function addressLines(a: Record<string, unknown> | null): string {
  if (!a) return "";
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : "");
  return [
    s("recipientName"),
    [s("line1"), s("line2")].filter(Boolean).join(", "),
    [s("city"), s("region"), s("postalCode")].filter(Boolean).join(" "),
    s("country"),
  ]
    .filter(Boolean)
    .join("\n");
}

function formatPlacedAt(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-AU", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: TZ,
  }).format(d);
}

/** The customer's words for a window today / on a later day. */
const METHOD_LABEL: Record<string, string> = { same_day: "Same-day", standard: "Standard" };

/**
 * An Effy order has one window, so every package carries the same promise; the rows come promised
 * first. Worded by `formatArrival`, as the confirmation and order pages are; with no promise it says
 * so rather than inventing a date.
 */
/** "4 pm" never breaks across lines in the headline. */
export const keepTimes = (s: string) => s.replace(/(\d) (am|pm)\b/g, "$1\u00a0$2")

export function arrivalText(
  arrivals: ReceiptArrivalRow[],
  now: Date = new Date(),
): { estimate: string; method: string } {
  const first = arrivals[0];
  if (!first) return { estimate: UNCONFIRMED, method: "" };

  const method = METHOD_LABEL[first.method] ?? "";
  const text = formatArrival({
    promisedFrom: first.promised_from,
    promisedTo: first.promised_to,
    windowStart: first.window_start ? first.window_start.toISOString() : null,
    windowEnd: first.window_end ? first.window_end.toISOString() : null,
  }, now);
  if (text === ARRIVAL_UNCONFIRMED) return { estimate: UNCONFIRMED, method };

  // Mid-sentence ("Arriving …"), so "Today" reads as "today".
  return { estimate: midSentence(text), method };
}

/**
 * When it arrives (the email's big fact), a note when the fact needs one, and the preheader. A courier order never reads
 * its packages ("standard" is routing): it says who delivers and the estimate sold, in the checkout's own sentences (`courierLines`).
 */
export function deliveryVars(
  order: { delivery_type?: string | null; courier_estimate?: string | null; delivery_promise?: string | null; asap_estimate?: string | null },
  arrivals: ReceiptArrivalRow[],
  now: Date = new Date(),
): { arrival: string; arrivalNote?: string; preheader: string } {
  if (order.delivery_type === "courier" && order.courier_estimate) {
    return {
      arrival: keepTimes(capitalise(order.courier_estimate)),
      arrivalNote: courierLines(order.courier_estimate).join(" "),
      preheader: courierEstimateSentence(order.courier_estimate),
    };
  }
  // Asap was told an estimate, never the planned day.
  if (order.delivery_promise === "asap" && order.asap_estimate) {
    const sentence = asapSentence(order.asap_estimate);
    return { arrival: DELIVERY_WINDOW_WORDS.asapEstimatePrefix.replace(/\s*-\s*$/, ""), arrivalNote: `${capitalise(order.asap_estimate)}.`, preheader: `${sentence}.` };
  }
  // A day with no time: never the hours of the window it rides.
  if (order.delivery_promise === "day") {
    const arrival = arrivalText(arrivals.map((a) => ({ ...a, window_start: null, window_end: null })), now);
    return {
      arrival: keepTimes(capitalise(arrival.estimate)),
      arrivalNote: DELIVERY_WINDOW_WORDS.anyTimeDay,
      preheader: `Arriving ${arrival.estimate}, ${DELIVERY_WINDOW_WORDS.anyTimeDay.toLowerCase()}.`,
    };
  }
  const arrival = arrivalText(arrivals, now);
  return { arrival: keepTimes(capitalise(arrival.estimate)), preheader: `Arriving ${arrival.estimate}.` };
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const UNCONFIRMED = "a date we'll confirm";

function midSentence(text: string): string {
  return text.startsWith("Today") || text.startsWith("Tomorrow")
    ? text.charAt(0).toLowerCase() + text.slice(1)
    : text;
}

/** Never any card field beyond last4. */
export function paymentText(
  type: string | null,
  brand: string | null,
  last4: string | null,
): string {
  if (!type) return "";
  const label = brand ? brand.replace(/_/g, " ") : type === "pay_over_time" ? "pay over time" : type;
  const nice = label.charAt(0).toUpperCase() + label.slice(1);
  return last4 ? `${nice} ending ${last4}` : nice;
}

export interface ReceiptSenderOptions {
  siteUrl: string;
}

/** The template's cap on lines (Gmail clips a long email); the rest are on the order page. */
const MAX_LINES = 60;

/** `mailerConfigured` is resolved once: unconfigured, the drain leaves every row pending. */
export function createReceiptSender(opts: ReceiptSenderOptions) {
  let identity: ReturnType<typeof identityFromEnv> | null = null;
  try {
    identity = identityFromEnv();
  } catch (err) {
    if (!(err instanceof MailConfigError)) throw err;
    logger.warn({ err }, "receipts: mail is not configured - leaving every dispatch pending");
  }

  return {
    mailerConfigured: identity !== null,

    async send(req: PendingReceipt): Promise<ReceiptSendResult | null> {
      if (!identity) return { ok: false, error: "mail_not_configured" };

      const loaded = await loadReceipt(req.orderId);
      // null: the order can no longer be read; skipped.
      if (!loaded) return null;

      const { order, items, arrivals } = loaded;
      const currency = order.currency || "AUD";

      const paidWith = paymentText(order.method_type, order.method_brand, order.method_last4);
      const photos = items
        .flatMap((i: ReceiptItemRow) => {
          const imageUrl = emailPictureAddress(i.image_key, i.email_copy, "thumb");
          return imageUrl ? [{ name: i.product_name, imageUrl }] : [];
        })
        .slice(0, 4);
      const vars: DataFor<"order-confirmation"> = {
        orderNumber: order.order_number,
        placedAt: formatPlacedAt(order.placed_at) || "-",
        ...deliveryVars(order, arrivals),
        items: items.slice(0, MAX_LINES).map((i: ReceiptItemRow) => ({
          name: i.product_name,
          quantity: String(i.quantity),
          unitPrice: money(i.unit_price_amount, currency),
          lineTotal: money(i.line_subtotal_amount, currency),
        })),
        ...(photos.length ? { photos } : {}),
        ...(items.length > MAX_LINES ? { moreItems: `And ${items.length - MAX_LINES} more on your order page.` } : {}),
        subtotal: money(order.item_subtotal_amount, currency),
        // One line for every promotion's saving, so the lines add up; a zero component is omitted, never "$0.00".
        ...(isPositive(discountTotal(order))
          ? { discount: { label: order.promotion_names?.length ? `Discount · ${order.promotion_names.join(", ")}` : "Discount", amount: money(discountTotal(order), currency) } }
          : {}),
        deliveryLines: deliveryLinesVars(order.delivery_fee_lines ?? [], currency, order.delivery_fee_amount),
        total: money(order.grand_total_amount, currency),
        // With points, each way of paying states its own amount.
        ...(order.points_used
          ? { pointsPaid: `${new Intl.NumberFormat("en-AU").format(order.points_used)} Effy points (${money(order.points_value_amount ?? "0", currency)})` }
          : {}),
        ...(paidWith ? { paymentMethod: order.points_used ? `${paidWith} (${money(order.card_paid_amount ?? "0", currency)})` : paidWith } : {}),
        deliveryAddress: addressLines(order.delivery_address) || "-",
        ...(order.billing_address ? { billingAddress: addressLines(order.billing_address) } : {}),
        orderUrl: customerWebUrlFor(opts.siteUrl, { kind: "order", orderId: req.orderId }),
      };

      const res = await sendEmail(
        "order-confirmation",
        vars,
        { to: req.recipient, audience: "customer" },
        logger,
      );

      return res.outcome === "sent"
        ? { ok: true, messageId: res.messageId }
        : { ok: false, error: "send_failed" };
    },
  };
}

function discountTotal(order: { discount_amount: string | null; delivery_discount_amount?: string | null }): string {
  const cents = (v: string | null | undefined) => Math.round(Number(v ?? "0") * 100);
  return ((cents(order.discount_amount) + cents(order.delivery_discount_amount)) / 100).toFixed(2);
}
