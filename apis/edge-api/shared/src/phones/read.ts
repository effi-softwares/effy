// Back-office's reads of Effy phones (124): the list, one phone, and the sign-ins on it. No PIN, code or key.
import { initialsOf, type DriverPhoneSession, type ListPage, type PhoneRecord, type PhoneRow, type PhoneSessionRow } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import {
  likePattern, limitOffsetClause, listFilter, offsetListPage, orderBy, runOffsetPage,
  type ListOrder, type ListRequest, type ListSpec,
} from "../lib/list-query";

const STALE_DAYS = 7;

const PHONE_LIST = {
  mode: "offset",
  sorts: {
    name: { sql: "lower(sp.name)", dir: "asc" },
    lastSeen: { sql: "sp.last_seen_at", dir: "desc" },
    registered: { sql: "sp.registered_at", dir: "desc" },
  },
  defaultSort: "name",
  idSql: "sp.id",
} as const satisfies ListOrder<"name" | "lastSeen" | "registered">;

export const PHONE_VIEWS = ["registered", "removed"] as const;
export type PhoneView = (typeof PHONE_VIEWS)[number];
export const PHONE_SIGNED_IN = ["someone", "no_one"] as const;

interface PhoneFilters {
  view: PhoneView;
  signedIn: (typeof PHONE_SIGNED_IN)[number];
}

export const PHONE_LIST_SPEC: ListSpec<keyof typeof PHONE_LIST.sorts, PhoneFilters> = {
  ...PHONE_LIST,
  filters: { view: listFilter.oneOf(PHONE_VIEWS), signedIn: listFilter.oneOf(PHONE_SIGNED_IN) },
};
export type PhoneListRequest = ListRequest<keyof typeof PHONE_LIST.sorts, PhoneFilters>;

interface Row {
  id: string;
  name: string;
  model: string | null;
  platform: "android" | "ios";
  app_version: string | null;
  os_version: string | null;
  last_seen_at: Date;
  registered_at: Date;
  registered_by: string;
  removed_at: Date | null;
  removed_by: string | null;
  removed_reason: PhoneRecord["removedReason"];
  revision: number;
  stale: boolean;
  review: boolean;
  driver_id: string | null;
  driver_name: string | null;
  started_at: Date | null;
  method: "pin" | "email_code" | null;
}

const COLUMNS = `sp.id::text AS id, sp.name, sp.model, sp.platform, sp.app_version, sp.os_version, sp.last_seen_at, sp.registered_at,
  COALESCE(reg.name, reg.email::text) AS registered_by, sp.removed_at, COALESCE(rem.name, rem.email::text) AS removed_by,
  sp.removed_reason, sp.revision, sp.review, (sp.removed_at IS NULL AND sp.last_seen_at < now() - interval '${STALE_DAYS} days') AS stale,
  d.id::text AS driver_id, d.name AS driver_name, s.started_at, s.method`;

const FROM = `public.shared_phone sp
  JOIN admin.staff reg ON reg.id = sp.registered_by
  LEFT JOIN admin.staff rem ON rem.id = sp.removed_by
  LEFT JOIN public.phone_session s ON s.phone_id = sp.id AND s.ended_at IS NULL
  LEFT JOIN public.driver d ON d.id = s.driver_id`;

function toRow(r: Row): PhoneRow {
  return {
    id: r.id,
    name: r.name,
    model: r.model,
    platform: r.platform,
    appVersion: r.app_version,
    signedIn: r.driver_id && r.driver_name && r.started_at && r.method
      ? { driverId: r.driver_id, name: r.driver_name, initials: initialsOf(r.driver_name), since: r.started_at.toISOString(), method: r.method }
      : null,
    lastSeenAt: r.last_seen_at.toISOString(),
    registeredAt: r.registered_at.toISOString(),
    registeredBy: r.registered_by,
    removedAt: r.removed_at?.toISOString() ?? null,
    stale: r.stale,
    review: r.review,
  };
}

function where(req: Pick<PhoneListRequest, "q" | "filters">, args: unknown[], view: PhoneView): string {
  const parts = [view === "removed" ? "sp.removed_at IS NOT NULL" : "sp.removed_at IS NULL"];
  if (req.q) {
    args.push(likePattern(req.q));
    parts.push(`(sp.name ILIKE $${args.length} OR d.name ILIKE $${args.length})`);
  }
  if (req.filters.signedIn) parts.push(req.filters.signedIn === "someone" ? "s.id IS NOT NULL" : "s.id IS NULL");
  return parts.join(" AND ");
}

export async function listPhones(db: Queryable, req: PhoneListRequest): Promise<ListPage<PhoneRow>> {
  const r = await runOffsetPage(req, async (read) => {
    const args: unknown[] = [];
    const filter = where(req, args, req.filters.view ?? "registered");
    const paging = limitOffsetClause(read, args);
    const res = await db.query<Row & { full_count: string }>(
      `SELECT count(*) OVER () AS full_count, ${COLUMNS} FROM ${FROM} WHERE ${filter} ${orderBy(PHONE_LIST, req)} ${paging}`,
      args,
    );
    return res.rows;
  });
  return offsetListPage(r.rows.map(toRow), req, r);
}

/** Both views' counts for this search and filter, in one statement (103). */
export async function phoneViewCounts(db: Queryable, req: PhoneListRequest): Promise<Record<PhoneView, number>> {
  const args: unknown[] = [];
  const registered = where(req, args, "registered");
  const removed = where(req, args, "removed");
  const { rows } = await db.query<{ registered: number; removed: number }>(
    `SELECT (SELECT count(*)::int FROM ${FROM} WHERE ${registered}) AS registered,
            (SELECT count(*)::int FROM ${FROM} WHERE ${removed}) AS removed`,
    args,
  );
  return rows[0]!;
}

export async function phoneRecord(db: Queryable, phoneId: string): Promise<PhoneRecord | null> {
  const { rows } = await db.query<Row & { wrong_today: number }>(
    `SELECT ${COLUMNS},
            (SELECT count(*)::int FROM public.phone_pin_attempt a
              WHERE a.phone_id = sp.id AND a.at > now() - interval '24 hours') AS wrong_today
       FROM ${FROM} WHERE sp.id = $1`,
    [phoneId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    ...toRow(r),
    osVersion: r.os_version,
    removedBy: r.removed_by,
    removedReason: r.removed_reason,
    revision: r.revision,
    wrongPinsToday: r.wrong_today,
  };
}

const SESSION_LIST = {
  mode: "offset",
  sorts: { started: { sql: "s.started_at", dir: "desc" } },
  defaultSort: "started",
  idSql: "s.id",
} as const satisfies ListOrder<"started">;

export const PHONE_SESSION_LIST_SPEC: ListSpec<"started", Record<string, never>> = { ...SESSION_LIST, filters: {} };
export type PhoneSessionListRequest = ListRequest<"started", Record<string, never>>;

export async function listPhoneSessions(db: Queryable, phoneId: string, req: PhoneSessionListRequest): Promise<ListPage<PhoneSessionRow>> {
  const r = await runOffsetPage(req, async (read) => {
    const args: unknown[] = [phoneId];
    let filter = "s.phone_id = $1";
    if (req.q) {
      args.push(likePattern(req.q));
      filter += ` AND d.name ILIKE $${args.length}`;
    }
    const paging = limitOffsetClause(read, args);
    const res = await db.query<{
      full_count: string; id: string; driver_id: string; driver_name: string; started_at: Date; ended_at: Date | null;
      method: PhoneSessionRow["method"]; end_reason: PhoneSessionRow["endReason"];
    }>(
      `SELECT count(*) OVER () AS full_count, s.id::text AS id, d.id::text AS driver_id, d.name AS driver_name,
              s.started_at, s.ended_at, s.method, s.end_reason
         FROM public.phone_session s JOIN public.driver d ON d.id = s.driver_id
        WHERE ${filter} ${orderBy(SESSION_LIST, req)} ${paging}`,
      args,
    );
    return res.rows;
  });
  const items = r.rows.map((s): PhoneSessionRow => ({
    id: s.id,
    driver: { id: s.driver_id, name: s.driver_name, initials: initialsOf(s.driver_name) },
    startedAt: s.started_at.toISOString(),
    endedAt: s.ended_at?.toISOString() ?? null,
    method: s.method,
    endReason: s.end_reason,
  }));
  return offsetListPage(items, req, r);
}

/** Where this driver is signed in now: the newest open session on a registered phone, or null. */
export async function openPhoneSession(db: Queryable, driverId: string): Promise<DriverPhoneSession | null> {
  const { rows } = await db.query<{ phone_id: string; phone_name: string; started_at: Date }>(
    `SELECT sp.id::text AS phone_id, sp.name AS phone_name, s.started_at
       FROM public.phone_session s JOIN public.shared_phone sp ON sp.id = s.phone_id
      WHERE s.driver_id = $1 AND s.ended_at IS NULL AND sp.removed_at IS NULL ORDER BY s.started_at DESC LIMIT 1`,
    [driverId],
  );
  const r = rows[0];
  return r ? { phoneId: r.phone_id, phoneName: r.phone_name, since: r.started_at.toISOString() } : null;
}
