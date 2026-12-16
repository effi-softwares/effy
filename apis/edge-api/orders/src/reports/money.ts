// Pilot fix 28: the money exports - what paying suppliers and reconciling the card provider need. CSV, one row per line
// of the books, every amount in dollars as stored. Days are Effy's (OPERATING_TZ). Admin and manager only.

import { csvLine, OPERATING_TZ, type Queryable } from "@effy/edge-shared";
import { realCustomerSql, realOrderSql } from "@effy/edge-shared/review";

export const MONEY_REPORTS = ["sales", "refunds", "points", "shops", "disputes"] as const;
export type MoneyReport = (typeof MONEY_REPORTS)[number];

/** At most a quarter at once: a bigger file is a database job, not a page. */
export const MAX_REPORT_DAYS = 92;

export class ReportInputError extends Error {}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parsePeriod(from: unknown, to: unknown): { from: string; to: string } {
  if (typeof from !== "string" || typeof to !== "string" || !DAY.test(from) || !DAY.test(to)) {
    throw new ReportInputError("from and to are dates, yyyy-mm-dd");
  }
  if (from > to) throw new ReportInputError("from is after to");
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_REPORT_DAYS) throw new ReportInputError(`at most ${MAX_REPORT_DAYS} days at once`);
  return { from, to };
}

/** `at` falls on [from, to] on Effy's clock. */
const IN_PERIOD = (at: string) => `(${at} AT TIME ZONE '${OPERATING_TZ}')::date BETWEEN $1::date AND $2::date`;
const DAY_OF = (at: string) => `to_char(${at} AT TIME ZONE '${OPERATING_TZ}', 'YYYY-MM-DD')`;

/** `money`: the columns that are dollar amounts, written to the cent. */
const QUERIES: Record<MoneyReport, { header: string[]; money: number[]; sql: string }> = {
  // Paid orders by the day they were placed. Card = what the card was charged; points = what points paid.
  sales: {
    header: ["Day", "Orders", "Items", "Discounts", "Delivery fees", "Total", "Paid by points", "Paid by card"],
    money: [2, 3, 4, 5, 6, 7],
    sql: `
      SELECT ${DAY_OF("o.placed_at")} AS day, count(*)::text AS orders,
             sum(o.item_subtotal_amount)::text AS items, sum(o.discount_amount)::text AS discounts,
             sum(COALESCE(o.delivery_fee_amount, 0))::text AS delivery_fees,
             sum(o.grand_total_amount)::text AS total, sum(o.points_value_amount)::text AS by_points,
             sum(o.grand_total_amount - o.points_value_amount)::text AS by_card
        FROM public."order" o
       WHERE o.status IN ('paid', 'canceled') AND o.placed_at IS NOT NULL AND ${realOrderSql("o")} AND ${IN_PERIOD("o.placed_at")}
       GROUP BY 1 ORDER BY 1`,
  },
  // Every refund recorded in the period, whatever became of it (the status says).
  refunds: {
    header: ["Day", "Order", "Kind", "Reason", "Amount", "To card", "Points returned", "Status", "Provider reference"],
    money: [4, 5],
    sql: `
      SELECT ${DAY_OF("r.created_at")} AS day, o.order_number, r.kind, r.reason, r.amount::text AS amount,
             COALESCE(r.card_amount, r.amount)::text AS to_card, r.points_returned::text AS points, r.status,
             COALESCE(r.provider_refund_id, '') AS provider_ref
        FROM public.refund r JOIN public."order" o ON o.id = r.order_id
       WHERE ${realOrderSql("o")} AND ${IN_PERIOD("r.created_at")}
       ORDER BY r.created_at, r.id`,
  },
  // The points ledger: every entry, so spent, returned, expired and staff changes reconcile to the balances.
  points: {
    header: ["Day", "Kind", "Points", "Order"],
    money: [],
    sql: `
      SELECT ${DAY_OF("e.created_at")} AS day, e.kind, e.points::text AS points, COALESCE(o.order_number, '') AS order_number
        FROM public.points_entry e LEFT JOIN public."order" o ON o.id = e.order_id
       WHERE ${realCustomerSql("e.customer_id")} AND ${IN_PERIOD("e.created_at")}
       ORDER BY e.created_at, e.id`,
  },
  // What each shop is owed at its own prices for orders placed in the period: what it supplied, less what it was short
  // of. A part it could not supply, or one withdrawn with a cancellation, is owed nothing.
  shops: {
    header: ["Shop", "Orders", "Sold at shop prices", "Short at shop prices", "Owed"],
    money: [2, 3, 4],
    sql: `
      WITH lines AS (
        SELECT sf.shop_id, sf.order_id,
               oi.shop_line_subtotal_amount AS sold,
               COALESCE(fi.unavailable_quantity, 0) * oi.shop_unit_price_amount AS short
          FROM public.shop_fulfillment sf
          JOIN public."order" o ON o.id = sf.order_id
          JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
          LEFT JOIN public.fulfillment_item fi ON fi.shop_fulfillment_id = sf.id AND fi.order_item_id = oi.id
         WHERE o.status = 'paid' AND ${realOrderSql("o")} AND sf.status NOT IN ('unfulfillable', 'withdrawn') AND ${IN_PERIOD("o.placed_at")}
      )
      SELECT s.name, count(DISTINCT l.order_id)::text AS orders, sum(l.sold)::text AS sold, sum(l.short)::text AS short,
             (sum(l.sold) - sum(l.short))::text AS owed
        FROM lines l JOIN public.shop s ON s.id = l.shop_id
       GROUP BY s.id, s.name ORDER BY s.name`,
  },
  // 130: every movement of money a card dispute caused, on the day the provider moved it - the lines on its payouts. A
  // warning (no money moves) is listed once, on the day it opened, with no movement.
  disputes: {
    header: ["Day", "Order", "Dispute", "Movement", "Amount", "Fee", "Currency", "Status", "Reason"],
    money: [4, 5],
    sql: `
      SELECT day, order_number, dispute, movement, amount, fee, currency, status, reason FROM (
        SELECT m.occurred_at AS at, m.id::text AS tie, ${DAY_OF("m.occurred_at")} AS day, COALESCE(o.order_number, '') AS order_number,
               d.provider_dispute_id AS dispute, m.direction AS movement, m.amount::text AS amount, m.fee::text AS fee,
               m.currency::text AS currency, d.status, d.reason
          FROM public.payment_dispute_movement m
          JOIN public.payment_dispute d ON d.id = m.dispute_id
          LEFT JOIN public."order" o ON o.id = d.order_id
         WHERE ${IN_PERIOD("m.occurred_at")}
        UNION ALL
        SELECT d.opened_at, d.id::text, ${DAY_OF("d.opened_at")}, COALESCE(o.order_number, ''), d.provider_dispute_id, 'none',
               '0', '0', d.currency::text, d.status, d.reason
          FROM public.payment_dispute d
          LEFT JOIN public."order" o ON o.id = d.order_id
         WHERE ${IN_PERIOD("d.opened_at")}
           AND NOT EXISTS (SELECT 1 FROM public.payment_dispute_movement m WHERE m.dispute_id = d.id)
      ) x ORDER BY at, tie`,
  },
};

const money = (v: string) => (/^-?\d+(\.\d+)?$/.test(v) ? Number(v).toFixed(2) : v);

/** The export, as CSV text with its header; amounts to the cent. ⚠ Every column needs its own name: a row is read by name. */
export async function moneyReportCsv(db: Queryable, report: MoneyReport, period: { from: string; to: string }): Promise<{ csv: string; rows: number }> {
  const q = QUERIES[report];
  const res = await db.query<Record<string, string>>(q.sql, [period.from, period.to]);
  const amountCols = new Set(q.money);
  const lines = res.rows.map((r) => csvLine(Object.values(r).map((v, i) => (amountCols.has(i) ? money(String(v ?? "")) : String(v ?? "")))));
  return { csv: [csvLine(q.header), ...lines].join("\r\n") + "\r\n", rows: res.rows.length };
}
