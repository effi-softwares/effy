// Every money value, quantity and date is formatted here: SES templates cannot format.
import {
  arrivesLine, courierSentence, customerWebUrlFor, DELIVERY_FEE_LINE_LABEL,
  type DeliveryFeeLineKind,
  OPERATING_TZ,
} from "@effy/shared-types";
import { emailPictureAddress, logger } from "@effy/edge-shared";
import { identityFromEnv, MailConfigError, type DataFor } from "@effy/emails";
import { sendEmail } from "@effy/emails/send";

import type { PendingReceipt, ReceiptSendResult } from "./drain";
import { loadReceipt, type ReceiptItemRow } from "./repository";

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

/** "4 pm" never breaks across lines in the headline. */
export const keepTimes = (s: string) => s.replace(/(\d) (am|pm)\b/g, "$1\u00a0$2")

/**
 * When it arrives (the email's big fact) and the preheader, in the one list's words (133): an Effy order by its day
 * (`arrivesLine`), a courier order by the estimate it was sold, always said as an estimate (`courierSentence`).
 */
export function deliveryVars(
  order: { delivery_type?: string | null; courier_estimate?: string | null; delivery_date?: string | null },
  now: Date = new Date(),
): { arrival: string; preheader: string } {
  if (order.delivery_type === "courier") {
    const sentence = courierSentence(order.courier_estimate ?? "");
    return { arrival: sentence, preheader: `${sentence}.` };
  }
  const line = order.delivery_date ? arrivesLine(order.delivery_date, now) : "We'll confirm your delivery day";
  return { arrival: line, preheader: `${line}.` };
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

      const { order, items } = loaded;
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
        ...deliveryVars(order),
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
