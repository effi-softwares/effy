// 130: card disputes - a bank's challenge to a card payment, as the payment provider reports it. Staff only: a shop never
// sees one and a customer is told nothing. Every word staff read about a dispute is here, once.

/** The provider's statuses, all kept. The platform never sets one itself. */
export const DISPUTE_STATUSES = [
  "warning_needs_response",
  "warning_under_review",
  "warning_closed",
  "needs_response",
  "under_review",
  "won",
  "lost",
  "prevented",
] as const;

export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export function isDisputeStatus(value: unknown): value is DisputeStatus {
  return typeof value === "string" && (DISPUTE_STATUSES as readonly string[]).includes(value);
}

/** A dispute in one of these has ended: nothing changes again unless the provider reports a change. */
export const ENDED_DISPUTE_STATUSES: readonly DisputeStatus[] = ["warning_closed", "won", "lost", "prevented"];

/** A formal dispute still open: the bank decides what is returned, so refunds wait (an inquiry does not block them). */
export const REFUND_BLOCKING_STATUSES: readonly DisputeStatus[] = ["needs_response", "under_review"];

/** Statuses in which Effy still has to answer the bank. */
export const NEEDS_ANSWER_STATUSES: readonly DisputeStatus[] = ["needs_response", "warning_needs_response"];

export function isEndedDispute(status: DisputeStatus): boolean {
  return ENDED_DISPUTE_STATUSES.includes(status);
}

export function isWarning(status: DisputeStatus): boolean {
  return status.startsWith("warning_");
}

/** Spec 130 FR-015: always said in these words. */
export const DISPUTE_STATUS_WORDS: Readonly<Record<DisputeStatus, string>> = {
  warning_needs_response: "Warning (needs an answer)",
  warning_under_review: "Warning (under review)",
  warning_closed: "Warning closed",
  needs_response: "Needs an answer",
  under_review: "Under review",
  won: "Won",
  lost: "Lost",
  prevented: "Prevented",
};

/** The closed status mapping (constitution V): needs an answer → warning, in progress → brand, outcome → success/destructive. */
export type DisputeTone = "warning" | "brand" | "success" | "destructive" | "muted";

export function disputeTone(status: DisputeStatus): DisputeTone {
  switch (status) {
    case "needs_response":
    case "warning_needs_response":
      return "warning";
    case "under_review":
    case "warning_under_review":
      return "brand";
    case "won":
      return "success";
    case "lost":
      return "destructive";
    case "warning_closed":
    case "prevented":
      return "muted";
  }
}

/** The bank's reason, in plain words. An unknown code is shown as "Other". */
export const DISPUTE_REASON_WORDS: Readonly<Record<string, string>> = {
  bank_cannot_process: "The bank couldn't process it",
  check_returned: "Cheque returned",
  credit_not_processed: "Says a refund was promised and not given",
  customer_initiated: "The customer asked their bank",
  debit_not_authorized: "Says the debit wasn't authorised",
  duplicate: "Says they were charged twice",
  fraudulent: "Says they didn't make this payment",
  general: "Other",
  incorrect_account_details: "Wrong account details",
  insufficient_funds: "Insufficient funds",
  noncompliant: "Card network rules",
  product_not_received: "Says the order didn't arrive",
  product_unacceptable: "Says the order was faulty or not as described",
  subscription_canceled: "Says a subscription was cancelled",
  unrecognized: "Doesn't recognise the payment",
};

export function disputeReasonWords(reason: string): string {
  return DISPUTE_REASON_WORDS[reason] ?? "Other";
}

/** Spec 130 US5: why a refund on a disputed payment is refused. */
export const DISPUTED_REFUND_SENTENCE =
  "This payment is disputed. The bank decides what is returned; a refund now would pay the customer twice. See the dispute.";

/** Back-office list filter. */
export const DISPUTE_FILTERS = ["open", "needs_answer", "under_review", "won", "lost", "warnings", "all"] as const;
export type DisputeFilter = (typeof DISPUTE_FILTERS)[number];

export const DISPUTE_FILTER_WORDS: Readonly<Record<DisputeFilter, string>> = {
  open: "Open",
  needs_answer: "Needs an answer",
  under_review: "Under review",
  won: "Won",
  lost: "Lost",
  warnings: "Warnings",
  all: "All",
};

/** One dispute in back-office's list (Orders › Disputes). */
export interface DisputeListRow {
  id: string;
  /** null: the provider named a payment Effy has no record of. */
  orderId: string | null;
  orderNumber: string | null;
  customerName: string | null;
  /** "84.60" */
  amount: string;
  currency: string;
  /** The provider's reason code; words from `disputeReasonWords`. */
  reason: string;
  status: DisputeStatus;
  dueBy: string | null;
  evidenceSubmitted: boolean;
  openedAt: string;
  endedAt: string | null;
}

export interface DisputeHistoryEntry {
  at: string;
  from: DisputeStatus | null;
  to: DisputeStatus;
  evidenceSubmitted: boolean;
}

export interface DisputeMovement {
  at: string;
  direction: "taken" | "returned";
  amount: string;
  fee: string;
  currency: string;
}

/** A shop's refund made while the payment was disputed, not yet sent to the card. */
export interface HeldRefund {
  refundId: string;
  amount: string;
  createdAt: string;
  reason: string;
}

export interface DisputeDetail extends DisputeListRow {
  /** This dispute in the payment provider's dashboard, where evidence is sent. */
  providerUrl: string;
  history: DisputeHistoryEntry[];
  movements: DisputeMovement[];
  heldRefunds: HeldRefund[];
  /** The customer's history with Effy; null when the order is unknown. */
  customer: { paidOrders: number; disputes: number } | null;
}

/** On the order page, for every staff role. */
export interface OrderDisputeSummary {
  id: string;
  status: DisputeStatus;
  dueBy: string | null;
  amount: string;
}

export type HeldRefundAction = "send" | "cancel";

export interface HeldRefundActionRequest {
  action: HeldRefundAction;
  /** The amount the person saw; a different one is refused (`refund_changed`). */
  expectedAmount: string;
}

/** Whole days left until a deadline, never below 0. */
export function daysLeft(dueBy: string | null, now: Date = new Date()): number | null {
  if (!dueBy) return null;
  const ms = Date.parse(dueBy) - now.getTime();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

/** "2 days left", "1 day left", "Due today", "Past due". */
export function timeLeftWords(dueBy: string | null, now: Date = new Date()): string | null {
  if (!dueBy) return null;
  const ms = Date.parse(dueBy) - now.getTime();
  if (ms <= 0) return "Past due";
  const days = Math.floor(ms / 86_400_000);
  if (days === 0) return "Due today";
  return days === 1 ? "1 day left" : `${days} days left`;
}

/** The staff email's kinds (130 FR-005–FR-007). */
export type DisputeEmailKind = "opened" | "warning" | "reminder" | "outcome";

export interface DisputeEmailFacts {
  /** "order EFY-HVX2AE", or `DISPUTE_NO_ORDER` */
  order: string;
  /** "$84.60" */
  amount: string;
  /** Reason in words. */
  reason: string;
  /** Status in words. */
  status: string;
  /** On Effy's clock, "Sat 3 Jan, 11:59 pm"; null when there is no deadline. */
  due: string | null;
  /** Reminders: "1 day", "3 days". */
  left: string | null;
}

export const DISPUTE_NO_ORDER = "a payment with no order";

/** Every sentence of the staff dispute email, by kind. */
export function disputeEmailWords(kind: DisputeEmailKind, f: DisputeEmailFacts): { subject: string; preheader: string; eyebrow: string; line: string } {
  const dueLine = f.due ? ` Answer by ${f.due}.` : "";
  switch (kind) {
    case "opened":
      return {
        subject: `Card dispute on ${f.order}: ${f.amount}${f.due ? `, answer by ${f.due}` : ""}`,
        preheader: "The bank wants Effy's evidence. Open the dispute to answer it in Stripe.",
        eyebrow: "Card dispute",
        line: `The customer's bank disputed ${f.amount} on ${f.order}. Reason: ${f.reason}.${dueLine}`,
      };
    case "warning":
      return {
        subject: `Card dispute warning on ${f.order}: ${f.amount}`,
        preheader: "The bank asked about a payment. It isn't a dispute yet.",
        eyebrow: "Card dispute warning",
        line: `The customer's bank asked about ${f.amount} on ${f.order}. Reason: ${f.reason}. Answering now can stop it becoming a dispute.${dueLine}`,
      };
    case "reminder":
      return {
        subject: `Card dispute on ${f.order}: ${f.left ?? "little time"} left to answer`,
        preheader: "If no evidence is sent, the dispute is lost.",
        eyebrow: "Time running out",
        line: `No evidence has been sent for ${f.amount} on ${f.order}.${dueLine}`,
      };
    case "outcome":
      return {
        subject: `Card dispute on ${f.order}: ${f.status.toLowerCase()}`,
        preheader: "The bank has decided.",
        eyebrow: "Card dispute ended",
        line: `The dispute over ${f.amount} on ${f.order} ended: ${f.status}.`,
      };
  }
}

/** Back-office › Orders › Disputes, one page (103). */
export type DisputeListDTO = import("./list").ListPage<DisputeListRow>;
