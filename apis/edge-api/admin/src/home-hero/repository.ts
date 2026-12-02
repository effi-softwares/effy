// 126 Home hero: SQL for the slides. Every write takes its lock, checks `version`, raises it and audits in the same transaction;
// the rules are the service's. A slide's state is never stored - every read asks public.home_hero_slide_state().
import { heroPicture, query, renditionWidthsSql, withTransaction, type HeroPictureRow, type Queryable } from "@effy/edge-shared";
import {
  heroGlyph,
  heroInk,
  type AdminHomeHeroSlideDTO,
  type HomeHeroLinkKind,
  type HomeHeroSlideState,
} from "@effy/shared-types";

/** One lock for the order: a create (end of the order) and a reorder never interleave. */
const ORDER_LOCK = `SELECT pg_advisory_xact_lock(hashtext('public.home_hero_slide:order'))`;

/** A slide as the service writes it: words trimmed, the link's one column set, the colour upper-case. */
export interface SlideWrite {
  eyebrow: string | null;
  headline: string;
  supporting: string | null;
  button: string | null;
  linkKind: HomeHeroLinkKind | null;
  linkQuery: string | null;
  linkCategoryId: string | null;
  linkProductId: string | null;
  linkPromotionId: string | null;
  ground: string;
  startsAt: string | null;
  endsAt: string | null;
}

export interface PictureWrite {
  key: string;
  kind: "raster" | "vector";
  width: number;
  height: number;
}

interface SlideRow {
  id: string;
  state: HomeHeroSlideState;
  position: number;
  hidden: boolean;
  eyebrow: string | null;
  headline: string;
  supporting: string | null;
  button_label: string | null;
  link_kind: HomeHeroLinkKind | null;
  link_query: string | null;
  link_category_id: string | null;
  link_product_id: string | null;
  link_promotion_id: string | null;
  link_name: string | null;
  ground: string;
  picture_key: string | null;
  picture_kind: "raster" | "vector" | null;
  picture_width: number | null;
  picture_height: number | null;
  widths: number[] | null;
  starts_at: Date | null;
  ends_at: Date | null;
  version: number;
  updated_at: Date;
  updated_by: string;
}

const SELECT = `
  SELECT s.id::text, public.home_hero_slide_state(s) AS state, s.position, s.hidden,
         s.eyebrow, s.headline, s.supporting, s.button_label,
         s.link_kind, s.link_query, s.link_category_id::text, s.link_product_id::text, s.link_promotion_id::text,
         CASE s.link_kind
           WHEN 'category' THEN (SELECT c.name FROM public.category c WHERE c.id = s.link_category_id)
           WHEN 'product' THEN (SELECT p.name FROM public.product p WHERE p.id = s.link_product_id)
           WHEN 'promotion' THEN (SELECT pr.name FROM public.promotion pr WHERE pr.id = s.link_promotion_id)
         END AS link_name,
         s.ground, s.picture_key, s.picture_kind, s.picture_width, s.picture_height,
         ${renditionWidthsSql("s.picture_key")} AS widths,
         s.starts_at, s.ends_at, s.version, s.updated_at, s.updated_by
    FROM public.home_hero_slide s`;

/** As shoppers get it (`heroPicture`); a drawing whose copies are not made yet still tells staff one is set, with no address. */
export function pictureOf(r: HeroPictureRow) {
  if (!r.picture_key || !r.picture_kind) return null;
  return heroPicture(r) ?? { kind: r.picture_kind, url: "", widths: [], width: r.picture_width!, height: r.picture_height! };
}

function toDTO(r: SlideRow): AdminHomeHeroSlideDTO {
  return {
    id: r.id,
    state: r.state,
    position: r.position,
    hidden: r.hidden,
    eyebrow: r.eyebrow,
    headline: r.headline,
    supporting: r.supporting,
    button: r.button_label,
    link: r.link_kind
      ? {
          kind: r.link_kind,
          query: r.link_query,
          categoryId: r.link_category_id,
          productId: r.link_product_id,
          promotionId: r.link_promotion_id,
          name: r.link_kind === "search" || r.link_kind === "sale" ? null : r.link_name,
        }
      : null,
    ground: r.ground,
    ink: heroInk(r.ground),
    glyph: heroGlyph([r.eyebrow, r.headline, r.supporting].filter(Boolean).join(" ")),
    picture: pictureOf(r),
    startsAt: r.starts_at?.toISOString() ?? null,
    endsAt: r.ends_at?.toISOString() ?? null,
    version: r.version,
    updatedAt: r.updated_at.toISOString(),
    updatedBy: r.updated_by,
  };
}

async function audit(tx: Queryable, actor: string, action: string, id: string, detail: Record<string, unknown>) {
  await tx.query(
    `INSERT INTO admin.audit_log (actor_sub, action, target_type, target_id, detail) VALUES ($1, $2, 'home_hero_slide', $3, $4::jsonb)`,
    [actor, action, id, JSON.stringify(detail)],
  );
}

export async function listSlides(db: Queryable = { query }): Promise<AdminHomeHeroSlideDTO[]> {
  return (await db.query<SlideRow>(`${SELECT} ORDER BY s.position, s.created_at`)).rows.map(toDTO);
}

export async function readSlide(id: string, db: Queryable = { query }): Promise<AdminHomeHeroSlideDTO | null> {
  const r = (await db.query<SlideRow>(`${SELECT} WHERE s.id = $1`, [id])).rows[0];
  return r ? toDTO(r) : null;
}

/** Whether each linked id names something that exists (state then says whether it is still live). */
export async function destinationExists(kind: "category" | "product" | "promotion", id: string): Promise<boolean> {
  const table = { category: "public.category", product: "public.product", promotion: "public.promotion" }[kind];
  return ((await query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])).rowCount ?? 0) > 0;
}

const COLUMNS = `eyebrow, headline, supporting, button_label, link_kind, link_query, link_category_id, link_product_id,
                 link_promotion_id, ground, starts_at, ends_at`;
const values = (w: SlideWrite) => [
  w.eyebrow, w.headline, w.supporting, w.button, w.linkKind, w.linkQuery, w.linkCategoryId, w.linkProductId, w.linkPromotionId,
  w.ground, w.startsAt, w.endsAt,
];

/** At the end of the order. */
export async function insertSlide(w: SlideWrite, actor: string): Promise<string> {
  return withTransaction(async (tx) => {
    await tx.query(ORDER_LOCK);
    const id = (
      await tx.query<{ id: string }>(
        `INSERT INTO public.home_hero_slide (${COLUMNS}, position, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                 (SELECT coalesce(max(position) + 1, 0) FROM public.home_hero_slide), $13, $13)
         RETURNING id::text`,
        [...values(w), actor],
      )
    ).rows[0]!.id;
    await audit(tx, actor, "home_hero.created", id, { headline: w.headline });
    return id;
  });
}

type Outcome = "done" | "missing" | "stale";

/** Locks the row and checks the version; `run` then writes. */
async function underLock<T extends Record<string, unknown>>(
  tx: Queryable,
  id: string,
  expectedVersion: number,
): Promise<{ outcome: "missing" | "stale" } | { outcome: "ok"; row: T }> {
  const row = (await tx.query<T & { version: number }>(`SELECT * FROM public.home_hero_slide WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  if (!row) return { outcome: "missing" };
  if (row.version !== expectedVersion) return { outcome: "stale" };
  return { outcome: "ok", row };
}

const FIELD_NAMES: Record<string, string> = {
  eyebrow: "eyebrow", headline: "headline", supporting: "supporting", button_label: "button", link_kind: "destination",
  link_query: "destination", link_category_id: "destination", link_product_id: "destination", link_promotion_id: "destination",
  ground: "colour", starts_at: "schedule", ends_at: "schedule",
};

/** One spelling per value, so a column compares equal to what the service wrote. */
const norm = (column: string, v: unknown): string | null =>
  v === null || v === undefined ? null : column.endsWith("_at") ? new Date(v as string | Date).toISOString() : String(v);

export async function updateSlide(id: string, w: SlideWrite, expectedVersion: number, actor: string): Promise<Outcome> {
  return withTransaction(async (tx) => {
    const lock = await underLock<Record<string, unknown>>(tx, id, expectedVersion);
    if (lock.outcome !== "ok") return lock.outcome;
    const next = Object.fromEntries(COLUMNS.split(",").map((c, i) => [c.trim(), values(w)[i]]));
    const changed = [...new Set(Object.keys(next).filter((c) => norm(c, lock.row[c]) !== norm(c, next[c])).map((c) => FIELD_NAMES[c]!))];
    await tx.query(
      `UPDATE public.home_hero_slide
          SET (${COLUMNS}) = ($2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13),
              version = version + 1, updated_by = $14, updated_at = now()
        WHERE id = $1`,
      [id, ...values(w), actor],
    );
    await audit(tx, actor, "home_hero.updated", id, {
      changed,
      ...(changed.includes("headline") ? { headline: { from: lock.row.headline, to: w.headline } } : {}),
      ...(changed.includes("colour") ? { ground: { from: lock.row.ground, to: w.ground } } : {}),
    });
    return "done";
  });
}

export async function setHidden(id: string, hidden: boolean, expectedVersion: number, actor: string): Promise<Outcome> {
  return withTransaction(async (tx) => {
    const lock = await underLock<{ headline: string }>(tx, id, expectedVersion);
    if (lock.outcome !== "ok") return lock.outcome;
    await tx.query(`UPDATE public.home_hero_slide SET hidden = $2, version = version + 1, updated_by = $3, updated_at = now() WHERE id = $1`, [id, hidden, actor]);
    await audit(tx, actor, hidden ? "home_hero.hidden" : "home_hero.shown", id, { headline: lock.row.headline });
    return "done";
  });
}

/** Answers the picture it replaced, whose files the service then deletes. */
export async function setPicture(
  id: string,
  picture: PictureWrite | null,
  expectedVersion: number,
  actor: string,
): Promise<{ outcome: "missing" | "stale" } | { outcome: "done"; replaced: string | null }> {
  return withTransaction(async (tx) => {
    const lock = await underLock<{ picture_key: string | null }>(tx, id, expectedVersion);
    if (lock.outcome !== "ok") return { outcome: lock.outcome };
    await tx.query(
      `UPDATE public.home_hero_slide
          SET picture_key = $2, picture_kind = $3, picture_width = $4, picture_height = $5,
              version = version + 1, updated_by = $6, updated_at = now()
        WHERE id = $1`,
      [id, picture?.key ?? null, picture?.kind ?? null, picture?.width ?? null, picture?.height ?? null, actor],
    );
    await audit(tx, actor, picture ? "home_hero.picture_set" : "home_hero.picture_removed", id,
      picture ? { kind: picture.kind, width: picture.width, height: picture.height } : {});
    const replaced = lock.row.picture_key && lock.row.picture_key !== picture?.key ? lock.row.picture_key : null;
    return { outcome: "done", replaced };
  });
}

/** Answers the picture whose files the service then deletes. */
export async function deleteSlide(
  id: string,
  expectedVersion: number,
  actor: string,
): Promise<{ outcome: "missing" | "stale" } | { outcome: "done"; picture: string | null }> {
  return withTransaction(async (tx) => {
    await tx.query(ORDER_LOCK);
    const lock = await underLock<{ headline: string; picture_key: string | null }>(tx, id, expectedVersion);
    if (lock.outcome !== "ok") return { outcome: lock.outcome };
    await tx.query(`DELETE FROM public.home_hero_slide WHERE id = $1`, [id]);
    await audit(tx, actor, "home_hero.deleted", id, { headline: lock.row.headline });
    return { outcome: "done", picture: lock.row.picture_key };
  });
}

/**
 * The whole order at once: `ids` must be exactly the stored set. Positions are rewritten in one statement (the unique position
 * is checked at commit). The audit names the slide that moved furthest - what a drag moves - with its old and new place.
 */
export async function reorder(ids: string[], actor: string): Promise<"done" | "order_changed"> {
  return withTransaction(async (tx) => {
    await tx.query(ORDER_LOCK);
    const current = (await tx.query<{ id: string }>(`SELECT id::text FROM public.home_hero_slide ORDER BY position, created_at`)).rows.map((r) => r.id);
    const same = current.length === ids.length && new Set(ids).size === ids.length && ids.every((id) => current.includes(id));
    if (!same) return "order_changed";
    const moves = ids.map((id, to) => ({ id, from: current.indexOf(id), to })).filter((m) => m.from !== m.to);
    if (moves.length === 0) return "done";
    await tx.query(
      `UPDATE public.home_hero_slide s
          SET position = o.n - 1, version = version + 1, updated_by = $2, updated_at = now()
         FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n)
        WHERE s.id = o.id AND s.position <> o.n - 1`,
      [ids, actor],
    );
    const moved = moves.reduce((a, b) => (Math.abs(b.to - b.from) > Math.abs(a.to - a.from) ? b : a));
    await audit(tx, actor, "home_hero.reordered", moved.id, { from: moved.from + 1, to: moved.to + 1, of: ids.length });
    return "done";
  });
}
