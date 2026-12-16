// 131: a departed driver's data - the ONE writer of `driver_erasure`, `driver_erasure_hold`, the erasure columns of
// `public.driver`, and the audit scrub (`retention.guard.test.ts`). Raw SQL. Every statement here is safe to run twice.
import type { Queryable } from "@effy/edge-shared";
import { erasePhoneDataFor } from "@effy/edge-shared/phones";
import { OPERATING_TZ, type DriverRetention } from "@effy/shared-types";

/** Personal values the audit log may hold for a driver; scrubbed at erasure (the log keeps that they changed, not to what). */
const PERSONAL_AUDIT_KEYS = [
  "contactPhone", "emergencyContactName", "emergencyContactPhone", "licenceReference", "licenceClass", "licenceExpiresOn", "notes", "avatar",
];
/** Scrubbed at anonymisation. */
const WORK_AUDIT_KEYS = ["name", "workEmail"];

/** When a leaver left: the recorded day, else the day their status last changed (a record written some other way). */
const LEFT_ON = `COALESCE(d.left_on, (d.status_changed_at AT TIME ZONE $1)::date)`;
/** Oldest leaver first - written out in full: no ORDER BY is ever spliced from a variable (103's guard). */
const TODAY = `(now() AT TIME ZONE $1)::date`;
const NO_OPEN_HOLD = `NOT EXISTS (SELECT 1 FROM public.driver_erasure_hold h WHERE h.driver_id = d.id AND h.released_at IS NULL)`;

export interface Periods {
  personalDays: number;
  workYears: number;
}

/** Departed drivers whose personal extras are due to go, and those whose work record is due to stop naming them. */
export async function due(q: Queryable, p: Periods): Promise<{ personal: string[]; anonymise: string[] }> {
  const personal = await q.query<{ id: string }>(
    `SELECT d.id::text AS id FROM public.driver d
      WHERE d.status = 'offboarded' AND d.personal_erased_at IS NULL AND ${NO_OPEN_HOLD}
        AND ${LEFT_ON} + $2::int <= ${TODAY}
      ORDER BY d.left_on NULLS FIRST, d.status_changed_at, d.id`,
    [OPERATING_TZ, p.personalDays],
  );
  const anonymise = await q.query<{ id: string }>(
    `SELECT d.id::text AS id FROM public.driver d
      WHERE d.status = 'offboarded' AND d.personal_erased_at IS NOT NULL AND d.anonymised_at IS NULL AND ${NO_OPEN_HOLD}
        AND (${LEFT_ON} + make_interval(years => $2::int))::date <= ${TODAY}
      ORDER BY d.left_on NULLS FIRST, d.status_changed_at, d.id`,
    [OPERATING_TZ, p.workYears],
  );
  return { personal: personal.rows.map((r) => r.id), anonymise: anonymise.rows.map((r) => r.id) };
}

/** Outside steps still owed (the sign-in account, analytics) for drivers whose database part is done. */
export async function pendingOutside(q: Queryable): Promise<{ driverId: string; email: string; sub: string; signinDone: boolean; analyticsDone: boolean }[]> {
  const r = await q.query<{ driver_id: string; email: string; sub: string; signin: boolean; analytics: boolean }>(
    `SELECT e.driver_id::text AS driver_id, d.work_email::text AS email, d.cognito_sub AS sub,
            e.signin_deleted_at IS NOT NULL AS signin, e.analytics_accepted_at IS NOT NULL AS analytics
       FROM public.driver_erasure e JOIN public.driver d ON d.id = e.driver_id
      WHERE e.stage = 'personal' AND e.done_at IS NULL AND d.personal_erased_at IS NOT NULL
      ORDER BY e.requested_at`,
  );
  return r.rows.map((x) => ({ driverId: x.driver_id, email: x.email, sub: x.sub, signinDone: x.signin, analyticsDone: x.analytics }));
}

/**
 * The database part of erasing a departed driver's personal extras, in the caller's transaction. False when there is
 * nothing to do (not departed, already erased, or held - an early erasure by staff passes `ignoreHold = false` too).
 */
export async function erasePersonal(tx: Queryable, driverId: string, requestedBy: string | null): Promise<boolean> {
  const d = (
    await tx.query<{ sub: string }>(
      `SELECT d.cognito_sub AS sub FROM public.driver d
        WHERE d.id = $1 AND d.status = 'offboarded' AND d.personal_erased_at IS NULL AND ${NO_OPEN_HOLD.replaceAll("d.id", "$1")}
        FOR UPDATE`,
      [driverId],
    )
  ).rows[0];
  if (!d) return false;

  await tx.query(
    `UPDATE public.driver
        SET contact_phone = NULL, emergency_contact_name = NULL, emergency_contact_phone = NULL, notes = NULL,
            licence_reference = NULL, licence_expires_on = NULL, licence_class = NULL, avatar = NULL,
            personal_erased_at = now(), updated_at = now()
      WHERE id = $1`,
    [driverId],
  );
  // The PIN and the phone sign-ins (124), through the phones module's own writer.
  await erasePhoneDataFor(tx, driverId);
  // Their notifications, push registrations and badge (109, 110, 116), keyed by the sign-in id.
  await tx.query(`DELETE FROM public.notification WHERE audience = 'driver' AND recipient_sub = $1`, [d.sub]);
  await tx.query(`DELETE FROM public.device_token WHERE audience = 'driver' AND subject_sub = $1`, [d.sub]);
  await tx.query(`DELETE FROM public.notification_badge_correction WHERE audience = 'driver' AND recipient_sub = $1`, [d.sub]);
  await scrubAudit(tx, driverId, PERSONAL_AUDIT_KEYS);

  await tx.query(
    `INSERT INTO public.driver_erasure (driver_id, stage, requested_by) VALUES ($1, 'personal', $2)
     ON CONFLICT (driver_id, stage) DO NOTHING`,
    [driverId, requestedBy],
  );
  return true;
}

/** The work record stops naming them (7 years). In the caller's transaction; false when not due or already done. */
export async function anonymise(tx: Queryable, driverId: string): Promise<boolean> {
  const d = (
    await tx.query<{ id: string }>(
      `SELECT d.id::text AS id FROM public.driver d
        WHERE d.id = $1 AND d.personal_erased_at IS NOT NULL AND d.anonymised_at IS NULL FOR UPDATE`,
      [driverId],
    )
  ).rows[0];
  if (!d) return false;
  await tx.query(
    `WITH n AS (SELECT nextval('public.driver_former_number_seq')::int AS n)
     UPDATE public.driver SET former_number = n.n, name = 'Former driver ' || n.n,
            work_email = 'former-driver-' || n.n || '@erased.invalid',
            started_on = date_trunc('year', started_on)::date,
            left_on = date_trunc('year', COALESCE(left_on, status_changed_at::date))::date,
            status_reason = NULL, anonymised_at = now(), updated_at = now()
       FROM n WHERE id = $1`,
    [driverId],
  );
  await scrubAudit(tx, driverId, WORK_AUDIT_KEYS);
  await tx.query(
    `INSERT INTO public.driver_erasure (driver_id, stage, done_at) VALUES ($1, 'anonymise', now())
     ON CONFLICT (driver_id, stage) DO UPDATE SET done_at = now()`,
    [driverId],
  );
  return true;
}

/** Removes personal values from this driver's audit rows; the log keeps what changed and who, not the old value. */
async function scrubAudit(tx: Queryable, driverId: string, keys: readonly string[]): Promise<void> {
  await tx.query(
    `UPDATE admin.audit_log
        SET detail = jsonb_set(detail, '{values}', (detail -> 'values') - $2::text[])
      WHERE target_type = 'driver' AND target_id = $1 AND jsonb_typeof(detail -> 'values') = 'object'
        AND (detail -> 'values') ?| $2::text[]`,
    [driverId, keys],
  );
  // A status change records its reason, which may name a person or a circumstance: gone with the rest.
  if (keys === PERSONAL_AUDIT_KEYS) {
    await tx.query(
      `UPDATE admin.audit_log SET detail = detail #- '{values,reason}'
        WHERE target_type = 'driver' AND target_id = $1 AND action = 'driver.status_changed' AND detail #> '{values,reason}' IS NOT NULL`,
      [driverId],
    );
  }
}

/** One outside step is done (`signin` or `analytics`); the stage is done when both are. */
export async function stampOutside(q: Queryable, driverId: string, step: "signin" | "analytics"): Promise<void> {
  const col = step === "signin" ? "signin_deleted_at" : "analytics_accepted_at";
  await q.query(
    `UPDATE public.driver_erasure SET ${col} = COALESCE(${col}, now()), last_error = NULL,
            done_at = CASE WHEN ${step === "signin" ? "analytics_accepted_at" : "signin_deleted_at"} IS NOT NULL THEN now() END
      WHERE driver_id = $1 AND stage = 'personal'`,
    [driverId],
  );
}

export async function recordFailure(q: Queryable, driverId: string, errorName: string): Promise<void> {
  await q.query(
    `UPDATE public.driver_erasure SET attempts = attempts + 1, last_error = left($2, 120) WHERE driver_id = $1 AND stage = 'personal'`,
    [driverId, errorName],
  );
}

export async function placeHold(tx: Queryable, driverId: string, reason: string, by: string): Promise<"placed" | "exists" | "not_departed"> {
  const d = (await tx.query<{ status: string }>(`SELECT status FROM public.driver WHERE id = $1 FOR UPDATE`, [driverId])).rows[0];
  if (!d || d.status !== "offboarded") return "not_departed";
  const r = await tx.query(
    `INSERT INTO public.driver_erasure_hold (driver_id, reason, placed_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
    [driverId, reason, by],
  );
  return (r.rowCount ?? 0) > 0 ? "placed" : "exists";
}

export async function releaseHold(tx: Queryable, driverId: string, by: string): Promise<boolean> {
  const r = await tx.query(
    `UPDATE public.driver_erasure_hold SET released_at = now(), released_by = $2 WHERE driver_id = $1 AND released_at IS NULL`,
    [driverId, by],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Holds that have stood a whole year since they were placed or last reminded - claimed for one reminder each. */
export async function claimHoldReminders(q: Queryable): Promise<{ driverId: string; name: string; reason: string; placedAt: Date }[]> {
  const r = await q.query<{ driver_id: string; name: string; reason: string; placed_at: Date }>(
    `UPDATE public.driver_erasure_hold h SET reminded_at = now()
       FROM public.driver d
      WHERE d.id = h.driver_id AND h.released_at IS NULL
        AND COALESCE(h.reminded_at, h.placed_at) <= now() - interval '1 year'
      RETURNING h.driver_id::text AS driver_id, d.name, h.reason, h.placed_at`,
  );
  return r.rows.map((x) => ({ driverId: x.driver_id, name: x.name, reason: x.reason, placedAt: x.placed_at }));
}

/** What back-office shows about a driver's data, or null while they have not left. */
export async function retentionOf(q: Queryable, driverId: string, p: Periods): Promise<{ retention: DriverRetention | null; personalErased: boolean }> {
  const r = (
    await q.query<{
      status: string; left_on: string; erase_on: string; anon_on: string; erased: Date | null; anonymised: Date | null;
      erasing: boolean; reason: string | null; placed_by: string | null; placed_at: Date | null;
    }>(
      `SELECT d.status, ${LEFT_ON}::text AS left_on,
              (${LEFT_ON} + $3::int)::text AS erase_on,
              (${LEFT_ON} + make_interval(years => $4::int))::date::text AS anon_on,
              d.personal_erased_at AS erased, d.anonymised_at AS anonymised,
              EXISTS (SELECT 1 FROM public.driver_erasure e WHERE e.driver_id = d.id AND e.stage = 'personal' AND e.done_at IS NULL) AS erasing,
              h.reason, h.placed_by, h.placed_at
         FROM public.driver d
         LEFT JOIN public.driver_erasure_hold h ON h.driver_id = d.id AND h.released_at IS NULL
        WHERE d.id = $2`,
      [OPERATING_TZ, driverId, p.personalDays, p.workYears],
    )
  ).rows[0];
  if (!r) return { retention: null, personalErased: false };
  const personalErased = r.erased !== null;
  if (r.status !== "offboarded") return { retention: null, personalErased };
  return {
    personalErased,
    retention: {
      leftOn: r.left_on,
      personalEraseOn: r.erase_on,
      personalErasedAt: r.erased ? r.erased.toISOString() : null,
      erasing: r.erasing,
      anonymiseOn: r.anon_on,
      anonymisedAt: r.anonymised ? r.anonymised.toISOString() : null,
      hold: r.reason && r.placed_by && r.placed_at ? { reason: r.reason, placedBy: r.placed_by, placedAt: r.placed_at.toISOString() } : null,
    },
  };
}
