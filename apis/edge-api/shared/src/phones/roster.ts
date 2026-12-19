// "Who's driving?" (124 research R10): active drivers with work today, then those who used this phone lately. Never the
// whole driver list, and never an email, phone number or address.
import { initialsOf, OPERATING_TZ, phoneWords, shortName, type RosterPerson, type RosterResponse } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { realDriverSql, reviewSetOfDriverSql } from "../review/sql";
import { phonePausedUntil } from "./pin";
import type { VerifiedPhone } from "./signature";

export const ROSTER_RECENT_DAYS = 30;
export const ROSTER_RECENT_MAX = 12;

interface Row {
  id: string;
  name: string;
  avatar: string | null;
  has_pin: boolean;
  pin_locked: boolean;
  /** Their live route's run time today ("13:00"), "" for a demo route, or null with no live route. */
  run_time: string | null;
  last_here: Date | null;
  days_ago: number | null;
}

// A driver has work today while they have a live route (one at most: planned or started).
const PEOPLE = `
  WITH today AS (
    SELECT r.driver_id, COALESCE(to_char(dr.run_time, 'HH24:MI'), '') AS run_time
      FROM public.route r
      LEFT JOIN public.delivery_run dr ON dr.id = r.run_id
     WHERE r.status IN ('planned', 'started')
  ), here AS (
    SELECT driver_id, max(started_at) AS last_here FROM public.phone_session
     WHERE phone_id = $1 AND started_at > now() - make_interval(days => $3) GROUP BY driver_id
  )
  SELECT d.id::text AS id, d.name, d.avatar, p.pin_hash IS NOT NULL AS has_pin, p.locked_at IS NOT NULL AS pin_locked,
         today.run_time, here.last_here,
         (now() AT TIME ZONE $2)::date - (here.last_here AT TIME ZONE $2)::date AS days_ago
    FROM public.driver d
    LEFT JOIN today ON today.driver_id = d.id
    LEFT JOIN here ON here.driver_id = d.id
    LEFT JOIN public.driver_pin p ON p.driver_id = d.id
   WHERE d.status = 'active'
     -- 129 A, amendment B: a review phone offers its OWN set's drivers, always; any other phone never offers a review driver.
     AND (($4::text IS NOT NULL AND ${reviewSetOfDriverSql("d.id")} = $4::text)
          OR ($4::text IS NULL AND ${realDriverSql("d.id")} AND (today.driver_id IS NOT NULL OR here.driver_id IS NOT NULL)))
   ORDER BY today.run_time NULLS LAST, here.last_here DESC NULLS LAST, d.name, d.id`;

const weekday = (at: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: OPERATING_TZ, weekday: "long" }).format(at);
const dayMonth = (at: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: OPERATING_TZ, day: "numeric", month: "short" }).format(at);

function lineOf(r: Row): string {
  if (r.run_time !== null) return r.run_time === "" ? phoneWords("line.today") : phoneWords("line.route", { time: r.run_time });
  const days = r.days_ago ?? 0;
  if (!r.last_here || days <= 0) return phoneWords("line.today");
  if (days === 1) return phoneWords("line.yesterday");
  if (days < 7) return phoneWords("line.day", { day: weekday(r.last_here) });
  return phoneWords("line.date", { date: dayMonth(r.last_here) });
}

async function rows(db: Queryable, phone: Pick<VerifiedPhone, "id" | "reviewSet">): Promise<Row[]> {
  const res = await db.query<Row>(PEOPLE, [phone.id, OPERATING_TZ, ROSTER_RECENT_DAYS, phone.reviewSet]);
  const today = res.rows.filter((r) => r.run_time !== null);
  const recent = res.rows.filter((r) => r.run_time === null).slice(0, ROSTER_RECENT_MAX);
  return [...today, ...recent];
}

export async function roster(db: Queryable, phone: VerifiedPhone): Promise<RosterResponse> {
  const people = await rows(db, phone);
  const names = people.map((p) => p.name);
  const until = await phonePausedUntil(db, phone.id);
  return {
    phone: { id: phone.id, name: phone.name },
    pausedUntil: until?.toISOString() ?? null,
    people: people.map((r): RosterPerson => ({
      driverId: r.id,
      shortName: shortName(r.name, names),
      initials: initialsOf(r.name),
      avatar: r.avatar,
      line: lineOf(r),
      hasPin: r.has_pin,
      pinLocked: r.pin_locked,
      group: r.run_time !== null ? "today" : "recent",
    })),
  };
}

/** The driver, only if this phone offers them: a PIN cannot be tried for anyone who is not on its list. */
export async function offeredDriver(
  db: Queryable,
  phone: Pick<VerifiedPhone, "id" | "reviewSet">,
  driverId: string,
): Promise<{ id: string; sub: string } | null> {
  if (!(await rows(db, phone)).some((r) => r.id === driverId)) return null;
  const { rows: found } = await db.query<{ sub: string }>(`SELECT cognito_sub AS sub FROM public.driver WHERE id = $1 AND status = 'active'`, [driverId]);
  return found[0] ? { id: driverId, sub: found[0].sub } : null;
}
