// Pilot fix 29: the ONE writer of a shop's pause and closed days, for the shop console and back-office. Whether a shop is
// selling is read only through `shopSellingSql` / `shopOpenNowSql` (availability.ts).

import { SHOP_CLOSED_DAYS_AHEAD, SHOP_CLOSED_DAYS_MAX, type ShopOpeningDTO, type ShopOpeningRequest } from "@effy/shared-types";

import { OPERATING_TZ } from "./collection-deadline";
import type { Queryable } from "./db";
import { shopSellingSql } from "./availability";

export class ShopOpeningError extends Error {
  constructor(readonly code: "set_by_effy" | "validation_failed" | "not_found", message: string, readonly fields: { field: string; message: string }[] = []) {
    super(message);
  }
}

export interface OpeningActor {
  kind: "shop" | "effy";
  sub: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NOTE_MAX = 200;
const note = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, NOTE_MAX) : null);

export async function readOpening(db: Queryable, shopId: string): Promise<ShopOpeningDTO> {
  const shop = (
    await db.query<{ status: ShopOpeningDTO["status"]; paused_at: Date | null; paused_until: Date | null; paused_by: "shop" | "effy" | null; pause_note: string | null; selling: boolean }>(
      `SELECT status, paused_at, paused_until, paused_by, pause_note, ${shopSellingSql("$1::uuid")} AS selling FROM public.shop WHERE id = $1`,
      [shopId],
    )
  ).rows[0];
  if (!shop) throw new ShopOpeningError("not_found", "no such shop");
  const days = (
    await db.query<{ day: string; note: string | null; by: "shop" | "effy" }>(
      `SELECT day::text, note, created_by_kind AS by FROM public.shop_closed_day
        WHERE shop_id = $1 AND day >= (now() AT TIME ZONE '${OPERATING_TZ}')::date ORDER BY day`,
      [shopId],
    )
  ).rows;
  // A pause whose end has passed is over.
  const pausedNow = shop.paused_at !== null && (shop.paused_until === null || shop.paused_until > new Date());
  return {
    sellingNow: shop.selling,
    status: shop.status,
    pause: pausedNow
      ? { since: shop.paused_at!.toISOString(), until: shop.paused_until?.toISOString() ?? null, by: shop.paused_by!, note: shop.pause_note }
      : null,
    closedDays: days,
  };
}

/** Checks the request against today on Effy's clock; every problem at once. */
function parse(body: unknown, today: string): ShopOpeningRequest {
  const fields: { field: string; message: string }[] = [];
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  let pause: ShopOpeningRequest["pause"] = null;
  if (b.pause !== null && b.pause !== undefined) {
    const p = b.pause as Record<string, unknown>;
    const until = p.until === null || p.until === undefined ? null : typeof p.until === "string" && !Number.isNaN(Date.parse(p.until)) ? p.until : "bad";
    if (until === "bad") fields.push({ field: "pause.until", message: "must be a time" });
    else if (until !== null && Date.parse(until) <= Date.now()) fields.push({ field: "pause.until", message: "must be in the future" });
    pause = { until: until === "bad" ? null : until, note: note(p.note) };
  }
  const raw = Array.isArray(b.closedDays) ? b.closedDays : [];
  if (raw.length > SHOP_CLOSED_DAYS_MAX) fields.push({ field: "closedDays", message: `at most ${SHOP_CLOSED_DAYS_MAX} days` });
  const last = new Date(Date.parse(`${today}T12:00:00Z`) + SHOP_CLOSED_DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);
  const closedDays: ShopOpeningRequest["closedDays"] = [];
  const seen = new Set<string>();
  for (const d of raw as Record<string, unknown>[]) {
    const day = typeof d?.day === "string" ? d.day : "";
    if (!DAY.test(day) || Number.isNaN(Date.parse(day))) fields.push({ field: "closedDays", message: `${day || "a day"} is not a date` });
    else if (day < today) fields.push({ field: "closedDays", message: `${day} has passed` });
    else if (day > last) fields.push({ field: "closedDays", message: `${day} is more than a year ahead` });
    else if (!seen.has(day)) {
      seen.add(day);
      closedDays.push({ day, note: note(d.note) });
    }
  }
  if (fields.length > 0) throw new ShopOpeningError("validation_failed", "check the opening", fields);
  return { pause, closedDays };
}

/**
 * Sets the pause and the closed days from today on to exactly what is asked. The shop cannot lift or change what Effy set
 * (a pause or a day `by = 'effy'`); Effy can change anything. Days already past are history and never touched.
 */
export async function replaceOpening(tx: Queryable, shopId: string, body: unknown, actor: OpeningActor): Promise<ShopOpeningDTO> {
  const today = (await tx.query<{ d: string }>(`SELECT (now() AT TIME ZONE '${OPERATING_TZ}')::date::text AS d`)).rows[0]!.d;
  const req = parse(body, today);
  const before = await readOpening(tx, shopId);
  await tx.query(`SELECT 1 FROM public.shop WHERE id = $1 FOR UPDATE`, [shopId]);

  if (actor.kind === "shop") {
    if (before.pause?.by === "effy" && JSON.stringify(req.pause) !== JSON.stringify({ until: before.pause.until, note: before.pause.note })) {
      throw new ShopOpeningError("set_by_effy", "Effy paused this shop");
    }
    const wanted = new Set(req.closedDays.map((d) => d.day));
    if (before.closedDays.some((d) => d.by === "effy" && !wanted.has(d.day))) throw new ShopOpeningError("set_by_effy", "Effy closed this shop on a day");
  }

  const samePause = before.pause && req.pause && before.pause.until === req.pause.until && before.pause.note === req.pause.note;
  if (req.pause === null) {
    await tx.query(`UPDATE public.shop SET paused_at = NULL, paused_until = NULL, paused_by = NULL, pause_note = NULL, updated_at = now() WHERE id = $1`, [shopId]);
  } else if (!samePause) {
    await tx.query(
      `UPDATE public.shop SET paused_at = now(), paused_until = $2::timestamptz, paused_by = $3, pause_note = $4, updated_at = now() WHERE id = $1`,
      [shopId, req.pause.until, actor.kind, req.pause.note],
    );
  }

  const kept = new Map(before.closedDays.map((d) => [d.day, d]));
  const wanted = new Map(req.closedDays.map((d) => [d.day, d]));
  for (const day of kept.keys()) {
    if (!wanted.has(day)) await tx.query(`DELETE FROM public.shop_closed_day WHERE shop_id = $1 AND day = $2::date`, [shopId, day]);
  }
  for (const d of wanted.values()) {
    const had = kept.get(d.day);
    if (!had) {
      await tx.query(
        `INSERT INTO public.shop_closed_day (shop_id, day, note, created_by, created_by_kind) VALUES ($1, $2::date, $3, $4, $5)`,
        [shopId, d.day, d.note, actor.sub, actor.kind],
      );
    } else if (had.note !== d.note && (actor.kind === "effy" || had.by === "shop")) {
      await tx.query(`UPDATE public.shop_closed_day SET note = $3 WHERE shop_id = $1 AND day = $2::date`, [shopId, d.day, d.note]);
    }
  }
  return readOpening(tx, shopId);
}
