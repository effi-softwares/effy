import { emitMetric, HOUSEKEEPING_METRIC_NAMESPACE, logger } from "@effy/edge-shared"
import { sendEmail } from "@effy/email-kit/send"
import { deletionDate } from "@effy/shared-types"

/**
 * 122: the emails of deleting an account. Service messages, sent after the change has committed, straight to the
 * address: `notify()` would also write an inbox the account is about to lose. None of them can fail the change; a
 * failure is metered (`ClosureEmailFailed`, alarmed). Dates are `YYYY-MM-DD` on Effy's clock.
 */

/** The storefront page the closing email's button opens (signed out, it asks for a sign-in first). */
export function restoreUrl(): string {
  const base = process.env.WEB_SITE_URL
  if (!base) throw new Error("closure: WEB_SITE_URL is not set")
  return `${base}/account/restore`
}

async function send(what: string, fn: () => Promise<{ outcome: "sent" | "failed" }>): Promise<void> {
  let sent = false
  try {
    sent = (await fn()).outcome === "sent"
  } catch (err) {
    logger.error({ what, err: (err as Error)?.name }, "closure email failed")
  }
  if (!sent) emitMetric(HOUSEKEEPING_METRIC_NAMESPACE, "ClosureEmailFailed")
}

export function sendAccountClosed(to: string, closedOn: string, eraseOn: string): Promise<void> {
  return send("closed", () =>
    sendEmail(
      "account-closed",
      { closedOn: deletionDate(closedOn, closedOn), eraseOn: deletionDate(eraseOn, closedOn), restoreUrl: restoreUrl() },
      { to, audience: "customer" },
      logger,
    ),
  )
}

export function sendAccountRestored(to: string, restoredOn: string): Promise<void> {
  return send("restored", () =>
    sendEmail("account-restored", { restoredOn: deletionDate(restoredOn, restoredOn) }, { to, audience: "customer" }, logger),
  )
}

/** The last email, to an address Effy has just erased. Never retried: nothing is kept to retry with. */
export function sendAccountErased(to: string, erasedOn: string): Promise<void> {
  return send("erased", () =>
    sendEmail("account-erased", { erasedOn: deletionDate(erasedOn, erasedOn) }, { to, audience: "customer" }, logger),
  )
}
