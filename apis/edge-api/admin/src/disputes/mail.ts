// 130: the staff dispute email (FR-005–FR-008), sent by the admin service's `disputeMail`, to the operational mailbox only - `MAIL_REPLY_TO_INTERNAL`, which Terraform
// derives as the approved `workspace-admin@` address; never a third address. Sent after the commit; never throws.
import { sendEmail } from "@effy/emails/send";
import { emitMetric, logger, pooled, type Queryable } from "@effy/edge-shared";

/** Money metrics share one namespace whichever service moved the money (`MONEY_METRIC_NAMESPACE`). */
const MONEY_METRIC_NAMESPACE = "Effy/Commerce";
import {
  DISPUTE_NO_ORDER, DISPUTE_STATUS_WORDS, disputeEmailWords, disputeReasonWords, OPERATING_TZ,
  type DisputeEmailKind, type DisputeStatus,
} from "@effy/shared-types";

interface DisputeFacts {
  amount: string;
  currency: string;
  reason: string;
  status: DisputeStatus;
  due_by: Date | null;
  order_number: string | null;
  customer_name: string | null;
}

const DUE = new Intl.DateTimeFormat("en-AU", {
  timeZone: OPERATING_TZ, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

/** "Sat 3 Jan, 11:59 pm" on Effy's clock. */
export function formatDue(d: Date): string {
  return DUE.format(d).replace(/\s?(AM|PM)$/i, (m) => ` ${m.trim().toLowerCase()}`).replace(/\s+/g, " ");
}

/** "$84.60"; another currency is named, never converted. */
export function formatAmount(amount: string, currency: string): string {
  return currency === "AUD" ? `$${amount}` : `${currency} ${amount}`;
}

export function leftWords(due: Date | null, now: Date): string | null {
  if (!due) return null;
  const days = Math.max(1, Math.ceil((due.getTime() - now.getTime()) / 86_400_000));
  return days === 1 ? "1 day" : `${days} days`;
}

export interface DisputeMailDeps {
  db?: Queryable;
  send?: typeof sendEmail;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}

export async function sendDisputeEmail(kind: DisputeEmailKind, disputeId: string, deps: DisputeMailDeps = {}): Promise<void> {
  const env = deps.env ?? process.env;
  try {
    const to = env.MAIL_REPLY_TO_INTERNAL ?? "";
    const backOffice = env.BACK_OFFICE_URL ?? "";
    if (!to || !backOffice) {
      logger.error({ disputeId, kind }, "disputes: no operational mailbox or back-office address; the staff email was not sent");
      emitMetric(MONEY_METRIC_NAMESPACE, "DisputeEmails", 1, { kind, outcome: "unconfigured" });
      return;
    }
    const f = (
      await (deps.db ?? pooled).query<DisputeFacts>(
        `SELECT d.amount::text AS amount, d.currency, d.reason, d.status, d.evidence_due_by AS due_by,
                o.order_number, NULLIF(btrim(concat_ws(' ', c.given_name, c.family_name)), '') AS customer_name
           FROM public.payment_dispute d
           LEFT JOIN public."order" o ON o.id = d.order_id
           LEFT JOIN public.customer c ON c.id = o.customer_id
          WHERE d.id = $1`,
        [disputeId],
      )
    ).rows[0];
    if (!f) return;
    const words = disputeEmailWords(kind, {
      order: f.order_number ? `order ${f.order_number}` : DISPUTE_NO_ORDER,
      amount: formatAmount(f.amount, f.currency),
      reason: disputeReasonWords(f.reason),
      status: DISPUTE_STATUS_WORDS[f.status],
      due: f.due_by ? formatDue(f.due_by) : null,
      left: leftWords(f.due_by, (deps.now ?? (() => new Date()))()),
    });
    const sent = await (deps.send ?? sendEmail)(
      "staff-dispute",
      {
        ...words,
        amount: formatAmount(f.amount, f.currency),
        ...(f.customer_name ? { customerName: f.customer_name } : {}),
        disputeUrl: `${backOffice.replace(/\/$/, "")}/orders/disputes/${disputeId}`,
      },
      { to, audience: "back-office" },
      logger,
    );
    emitMetric(MONEY_METRIC_NAMESPACE, "DisputeEmails", 1, { kind, outcome: sent.outcome });
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err), disputeId, kind }, "disputes: staff email not sent");
    emitMetric(MONEY_METRIC_NAMESPACE, "DisputeEmails", 1, { kind, outcome: "failed" });
  }
}
