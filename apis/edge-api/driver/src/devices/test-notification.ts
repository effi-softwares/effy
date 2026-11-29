// A driver sends themselves a test (123 US4): the real path - the record, the worker, the phone - so it arriving proves
// the next run will. Once a minute; it expires after fifteen minutes, so it never sits in the inbox.
import type { Queryable } from "@effy/edge-shared";
import { notify } from "@effy/edge-shared/notifications";

export const TEST_LASTS_MIN = 15;

export type TestResult = "sent" | "no_phone" | "too_soon";

export async function sendTestNotification(tx: Queryable, driverSub: string, now: Date = new Date()): Promise<TestResult> {
  const { rows } = await tx.query<{ phones: number; recent: boolean }>(
    `SELECT (SELECT count(*)::int FROM public.device_token WHERE subject_sub = $1 AND audience = 'driver') AS phones,
            EXISTS (SELECT 1 FROM public.notification
                     WHERE recipient_sub = $1 AND audience = 'driver' AND type = 'driver_test'
                       AND created_at > $2::timestamptz - interval '1 minute') AS recent`,
    [driverSub, now.toISOString()],
  );
  if ((rows[0]?.phones ?? 0) === 0) return "no_phone";
  if (rows[0]!.recent) return "too_soon";
  const minute = String(Math.floor(now.getTime() / 60_000));
  const created = await notify(tx, {
    type: "driver_test",
    recipients: [{ sub: driverSub }],
    subject: { entityId: minute },
    // Two taps at once: the second creates nothing.
    dedupeScope: minute,
    channels: ["push"],
    expiresAt: new Date(now.getTime() + TEST_LASTS_MIN * 60_000),
  });
  return created > 0 ? "sent" : "too_soon";
}
