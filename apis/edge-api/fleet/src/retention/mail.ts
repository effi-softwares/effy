// 131: the yearly reminder about a held driver's data, to the operational mailbox only (MAIL_REPLY_TO_INTERNAL, which
// Terraform derives as the approved workspace-admin@ address). Never throws.
import { sendEmail } from "@effy/emails/send";
import { logger } from "@effy/edge-shared";
import { OPERATING_TZ } from "@effy/shared-types";

const DAY = new Intl.DateTimeFormat("en-AU", { timeZone: OPERATING_TZ, day: "numeric", month: "long", year: "numeric" });

export async function remindHold(h: { driverId: string; name: string; reason: string; placedAt: Date }): Promise<void> {
  const to = process.env.MAIL_REPLY_TO_INTERNAL ?? "";
  const backOffice = process.env.BACK_OFFICE_URL ?? "";
  if (!to || !backOffice) {
    logger.error({ driverId: h.driverId }, "retention: no operational mailbox or back-office address; the hold reminder was not sent");
    return;
  }
  try {
    await sendEmail(
      "staff-driver-data-hold",
      { name: h.name, reason: h.reason, placedOn: DAY.format(h.placedAt), driverUrl: `${backOffice.replace(/\/$/, "")}/drivers/${h.driverId}` },
      { to, audience: "back-office" },
      logger,
    );
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err), driverId: h.driverId }, "retention: hold reminder not sent");
  }
}
