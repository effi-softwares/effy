// 130: every 5 minutes - the staff emails about card disputes: a dispute opened or a warning raised, an outcome, and the
// reminders three days and one day before a deadline. Each is claimed once in the statement that selects it
// (`claimDueEmails`, `claimReminders`, the one writer `@effy/edge-shared/payments`), then sent. Commerce records disputes
// and fires the alarm at once; the email follows within five minutes (SC-001: ten).
import { emitMetric, withTransaction, type Transactor } from "@effy/edge-shared";
import { claimDueEmails, claimReminders } from "@effy/edge-shared/disputes";

/** Money metrics share one namespace whichever service moved the money (`MONEY_METRIC_NAMESPACE`). */
const MONEY_METRIC_NAMESPACE = "Effy/Commerce";
import type { DisputeEmailKind } from "@effy/shared-types";

import { sendDisputeEmail } from "./mail";

export async function sendDisputeEmails(deps: {
  transact?: Transactor;
  send?: (kind: DisputeEmailKind, disputeId: string) => Promise<void>;
} = {}): Promise<{ sent: number }> {
  const transact = deps.transact ?? withTransaction;
  const due = await transact(async (tx) => [
    ...(await claimDueEmails(tx)),
    ...(await claimReminders(tx)).map((disputeId) => ({ disputeId, kind: "reminder" as const })),
  ]);
  const send = deps.send ?? ((k, id) => sendDisputeEmail(k, id));
  for (const d of due) await send(d.kind, d.disputeId);
  if (due.length > 0) emitMetric(MONEY_METRIC_NAMESPACE, "DisputeEmailsClaimed", due.length);
  return { sent: due.length };
}
