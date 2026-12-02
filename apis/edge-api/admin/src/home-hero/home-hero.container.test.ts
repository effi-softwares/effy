import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ pool: null as Pool | null, announced: [] as unknown[] }));

vi.mock("@effy/edge-shared", async (importOriginal) => {
  const query = (text: string, params?: unknown[]) => holder.pool!.query(text, params as never[]);
  return {
    ...(await importOriginal<typeof import("@effy/edge-shared")>()),
    query,
    pooled: { query },
    withTransaction: async (fn: (c: unknown) => unknown) => {
      const client = await holder.pool!.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(client);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
  };
});
vi.mock("@effy/edge-shared/live", () => ({
  announce: async (changes: unknown[]) => {
    holder.announced.push(...changes);
  },
}));
import { migrationSql } from "@effy/edge-shared/testing";

import * as svc from "./service";

/** 126 against the real schema: the checks, the one state rule, the order, the version and the audit. */
const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;
const SUB = "manager-sub";

let container: StartedPostgreSqlContainer;
let pool: Pool;

const slide = (over: Record<string, unknown> = {}) => ({ headline: "Fresh fruit", ground: "#047857", ...over });
const stateOf = async (id: string, at = "now()") =>
  (await pool.query<{ s: string }>(`SELECT public.home_hero_slide_state(h, ${at}) AS s FROM public.home_hero_slide h WHERE id = $1`, [id])).rows[0]!.s;
const insertRaw = (cols: string, vals: string) =>
  pool.query(`INSERT INTO public.home_hero_slide (${cols}, position, created_by, updated_by) VALUES (${vals}, 900, 's', 's')`);

d("126 - Home hero slides", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 6 });
    holder.pool = pool;
    await pool.query(migrationSql());
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it("the table's checks refuse what the service would never write", async () => {
    const refused = async (cols: string, vals: string) => expect(insertRaw(cols, vals)).rejects.toThrow(/home_hero_slide_\w+_ck/);
    await refused("headline, ground", `'${"x".repeat(41)}', '#047857'`);
    await refused("headline, ground", `' padded ', '#047857'`);
    await refused("headline, ground", `'Hi', '#04785a'`);
    await refused("headline, ground, link_kind", `'Hi', '#047857', 'sale'`); // a destination with no button
    await refused("headline, ground, button_label", `'Hi', '#047857', 'Go'`); // a button with no destination
    await refused("headline, ground, button_label, link_kind, link_query", `'Hi', '#047857', 'Go', 'sale', 'mango'`);
    await refused("headline, ground, picture_key", `'Hi', '#047857', 'promotions/home-hero-x/a.png'`);
    await refused("headline, ground, link_query", `'Hi', '#047857', 'mango'`); // search words with no destination
    await refused("headline, ground, starts_at, ends_at", `'Hi', '#047857', now(), now() - interval '1 day'`);
  });

  it("creates at the end of the order, audited and announced", async () => {
    const a = await svc.createSlide(slide({ headline: "First" }), SUB);
    const b = await svc.createSlide(slide({ headline: "Second", eyebrow: "This week", button: "Shop now", link: { kind: "search", query: "mango" } }), SUB);
    expect([a.position, b.position]).toEqual([0, 1]);
    expect(b).toMatchObject({ state: "showing", ink: "light", version: 1, link: { kind: "search", query: "mango", name: null } });
    const audit = await pool.query(`SELECT action FROM admin.audit_log WHERE target_type = 'home_hero_slide' AND target_id = $1`, [b.id]);
    expect(audit.rows.map((r) => r.action)).toEqual(["home_hero.created"]);
    expect(holder.announced).toContainEqual({ scope: "ops", kind: "promotions" });
  });

  it("each state, first match wins - and a destination that has gone leads nowhere", async () => {
    const cat = (await pool.query<{ id: string }>(`INSERT INTO public.category (key, name) VALUES ('hh-fruit', 'Fruit') RETURNING id::text`)).rows[0]!.id;
    const promo = (await pool.query<{ id: string }>(
      `INSERT INTO public.promotion (name, kind, trigger, value_type, percent_off, applies_to, published_at, created_by)
       VALUES ('Ten off', 'cart', 'code', 'percent', 10, 'cart', now() - interval '1 minute', 'seed') RETURNING id::text`,
    )).rows[0]!.id;
    const toAisle = await svc.createSlide(slide({ button: "Shop fruit", link: { kind: "category", categoryId: cat } }), SUB);
    const toPromo = await svc.createSlide(slide({ button: "Get 10% off", link: { kind: "promotion", promotionId: promo } }), SUB);
    expect(toAisle).toMatchObject({ state: "showing", link: { name: "Fruit" } });
    expect(toPromo.state).toBe("showing");

    await pool.query(`UPDATE public.category SET status = 'retired' WHERE id = $1`, [cat]);
    expect(await stateOf(toAisle.id)).toBe("leads_nowhere");
    await pool.query(`DELETE FROM public.promotion WHERE id = $1`, [promo]);
    expect(await svc.readSlide(toPromo.id)).toMatchObject({ state: "leads_nowhere", link: { kind: "promotion", promotionId: null } });

    const hidden = await svc.slideAction(toAisle.id, { action: "hide", version: toAisle.version }, SUB);
    expect(hidden).toMatchObject({ state: "hidden", hidden: true }); // hidden wins over leads nowhere
  });

  it("schedules turn at their boundaries with no job (scheduled → showing → ended)", async () => {
    const s = await svc.createSlide(slide({ startsAt: "2026-12-10T00:00:00+11:00", endsAt: "2026-12-20T00:00:00+11:00" }), SUB);
    expect(await stateOf(s.id, "'2026-12-09T23:59:59+11:00'")).toBe("scheduled");
    expect(await stateOf(s.id, "'2026-12-10T00:00:00+11:00'")).toBe("showing");
    expect(await stateOf(s.id, "'2026-12-19T23:59:59+11:00'")).toBe("showing");
    expect(await stateOf(s.id, "'2026-12-20T00:00:00+11:00'")).toBe("ended");
  });

  it("hide and show, each from the version seen", async () => {
    const s = await svc.createSlide(slide(), SUB);
    const hidden = await svc.slideAction(s.id, { action: "hide", version: 1 }, SUB);
    expect(hidden).toMatchObject({ state: "hidden", version: 2 });
    await expect(svc.slideAction(s.id, { action: "show", version: 1 }, SUB)).rejects.toMatchObject({ code: "slide_changed" });
    expect(await svc.slideAction(s.id, { action: "show", version: 2 }, SUB)).toMatchObject({ state: "showing", version: 3 });
  });

  it("⚠ an edit from a stale version changes nothing", async () => {
    const s = await svc.createSlide(slide(), SUB);
    await svc.updateSlide(s.id, { ...slide({ headline: "Now" }), version: 1 }, SUB);
    await expect(svc.updateSlide(s.id, { ...slide({ headline: "Lost" }), version: 1 }, SUB)).rejects.toMatchObject({ status: 409, code: "slide_changed" });
    expect(await svc.readSlide(s.id)).toMatchObject({ headline: "Now", version: 2 });
    const audit = await pool.query(`SELECT detail FROM admin.audit_log WHERE action = 'home_hero.updated' AND target_id = $1`, [s.id]);
    expect(audit.rows[0]!.detail).toMatchObject({ changed: ["headline"], headline: { from: "Fresh fruit", to: "Now" } });
  });

  it("reorders every slide at once; a different set is order_changed", async () => {
    const { slides } = await svc.listSlides();
    const ids = slides.map((s) => s.id);
    const moved = [ids.at(-1)!, ...ids.slice(0, -1)];
    const after = await svc.reorder({ ids: moved }, SUB);
    expect(after.slides.map((s) => s.id)).toEqual(moved);
    expect(after.slides.map((s) => s.position)).toEqual(moved.map((_, i) => i));
    const audit = await pool.query(`SELECT target_id::text AS id, detail FROM admin.audit_log WHERE action = 'home_hero.reordered'`);
    expect(audit.rows).toEqual([{ id: moved[0], detail: { from: ids.length, to: 1, of: ids.length } }]);
    await expect(svc.reorder({ ids: moved.slice(1) }, SUB)).rejects.toMatchObject({ code: "order_changed" });
  });

  it("deleting is from the version seen, and the activity log reads it", async () => {
    const s = await svc.createSlide(slide({ headline: "Going" }), SUB);
    await expect(svc.deleteSlide(s.id, 9, SUB)).rejects.toMatchObject({ code: "slide_changed" });
    await svc.deleteSlide(s.id, 1, SUB);
    await expect(svc.readSlide(s.id)).rejects.toMatchObject({ status: 404 });
    const { homeHeroActivitySource } = await import("./activity");
    const src = homeHeroActivitySource();
    const rows = await pool.query(`${src.sql} AND a.target_id = $1 ORDER BY at`, [s.id]);
    expect(rows.rows.map((r) => [r.kind, r.action])).toEqual([["edit", "home_hero.created"], ["edit", "home_hero.deleted"]]);
  });
});
