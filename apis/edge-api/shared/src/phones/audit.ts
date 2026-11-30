// The `phone.*` and `driver.pin_*` rows of admin.audit_log. Never a PIN, a code or a key in `detail`.
import type { Queryable } from "../lib/db";

export type PhoneAuditAction =
  | "phone.code_created"
  | "phone.code_cancelled"
  | "phone.registered"
  | "phone.renamed"
  | "phone.removed"
  | "driver.pin_set"
  | "driver.pin_changed"
  | "driver.pin_cleared"
  | "driver.pin_locked"
  | "driver.pin_unlocked";

/** The platform itself: a lock after five wrong tries. Shown as "Effy" (`staffNameSql`). */
export const SYSTEM_124 = "system:124";

export async function auditPhone(
  tx: Queryable,
  actorSub: string,
  action: PhoneAuditAction,
  target: { type: "shared_phone" | "driver" | "phone_registration_code"; id: string },
  detail: Record<string, unknown> = {},
): Promise<void> {
  await tx.query(
    `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actorSub, action, target.type, target.id, JSON.stringify(detail)],
  );
}
