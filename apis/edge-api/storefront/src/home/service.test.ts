import { describe, expect, it } from "vitest";

import type { CardRow } from "../lib/cards";
import type { HeroRow, HomeRepository, RailRow } from "./repository";
import { CATEGORY_RAIL_MAX, createHomeService, RAIL_PRODUCT_LIMIT } from "./service";

const card = (id: string, available = true): CardRow => ({
  id, name: id, brand: null, price_amount: "1.00", currency: "AUD", compare_at_amount: null, storage_key: null,
  alt_text: null, image_widths: null, created_at: new Date("2020-01-01"), created_at_key: "k", available, age_restricted: false,
  price_varies: false, unit_basis: null, variant_id: "v1", pack_quantity: null, pack_unit: null, variant_count: 1, 
});

const on = (rail: string, row: CardRow, title: string | null = null): RailRow => ({ ...row, rail, rail_title: title });

/** The rows the one statement returns: rail order, newest first within a rail. */
const DEFAULT_ROWS: RailRow[] = [
  on("featured", card("n1")),
  on("on_sale", card("s1")),
  on("category:dairy", card("dairy-1"), "Dairy"),
  on("category:bakery", card("bakery-1"), "Bakery"),
];

function build(rows: RailRow[] = DEFAULT_ROWS, hero: HeroRow[] = []) {
  const limits: number[][] = [];
  const repo: HomeRepository = { rails: async (l, max) => (limits.push([l, max]), rows), hero: async () => hero };
  return { svc: createHomeService(repo, async () => null), limits };
}

describe("home", () => {
  it("assembles rails in a fixed order: featured, on sale, then categories as named", async () => {
    const home = await build().svc.home();
    expect(home.rails.map((r) => [r.key, r.title])).toEqual([
      ["featured", "Featured"], ["on_sale", "On sale"], ["category:dairy", "Dairy"], ["category:bakery", "Bakery"],
    ]);
  });

  it("asks for the rail and category limits the design fixes", async () => {
    const { svc, limits } = build();
    await svc.home();
    expect(limits).toEqual([[RAIL_PRODUCT_LIMIT, CATEGORY_RAIL_MAX]]);
  });

  it("keeps each rail's products in the order the statement returned them", async () => {
    const home = await build([on("featured", card("a")), on("featured", card("b")), on("featured", card("c"))]).svc.home();
    expect(home.rails[0]?.products.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("omits a rail with no rows rather than rendering a blank section", async () => {
    const home = await build([on("featured", card("n1")), on("category:bakery", card("b"), "Bakery")]).svc.home();
    expect(home.rails.map((r) => r.key)).toEqual(["featured", "category:bakery"]);
  });

  it("a rail never offers a product that cannot be bought, and a rail left empty is dropped", async () => {
    const home = await build([
      on("featured", card("in")),
      on("featured", card("out", false)),
      on("on_sale", card("gone", false)),
    ]).svc.home();
    expect(home.rails[0]?.products.map((p) => p.id)).toEqual(["in"]);
    expect(home.rails.map((r) => r.key)).not.toContain("on_sale");
  });

  it("nothing to show is { rails: [], hero: [] }", async () => {
    const home = await build([]).svc.home();
    expect(home).toEqual({ rails: [], hero: [] });
  });
});

const slide = (over: Partial<HeroRow> = {}): HeroRow => ({
  id: "s1", eyebrow: "This week", headline: "Fresh fruit, picked this morning", supporting: null, button_label: "Shop fruit",
  link_kind: "category", link_query: null, category_key: "fruit", link_product_id: null, link_promotion_id: null, ground: "#047857",
  picture_key: null, picture_kind: null, picture_width: null, picture_height: null, widths: null, ...over,
});

describe("hero (126)", () => {
  it("lists the showing slides in the order given, with words colour, glyph and the aisle's key", async () => {
    const home = await build(DEFAULT_ROWS, [slide(), slide({ id: "s2", ground: "#F59E0B", headline: "Cheese, every way", link_kind: "sale", category_key: null, button_label: "See deals" })]).svc.home();
    expect(home.hero).toEqual([
      { id: "s1", eyebrow: "This week", headline: "Fresh fruit, picked this morning", supporting: null, button: "Shop fruit",
        target: { kind: "category", categoryKey: "fruit" }, ground: "#047857", ink: "light", glyph: "apple", picture: null },
      expect.objectContaining({ id: "s2", ink: "dark", glyph: "milk", target: { kind: "sale" }, button: "See deals" }),
    ]);
  });

  it("search words, a product and a promotion each lead where they say; no destination, no button", async () => {
    const home = await build([], [
      slide({ id: "a", link_kind: "search", link_query: "mango", category_key: null }),
      slide({ id: "b", link_kind: "search", link_query: null, category_key: null }),
      slide({ id: "c", link_kind: "product", link_product_id: "p1", category_key: null }),
      slide({ id: "d", link_kind: "promotion", link_promotion_id: "pr1", category_key: null }),
      slide({ id: "e", link_kind: null, button_label: null, category_key: null }),
    ]).svc.home();
    expect(home.hero.map((h) => [h.target, h.button])).toEqual([
      [{ kind: "search", query: "mango" }, "Shop fruit"],
      [{ kind: "search", query: null }, "Shop fruit"],
      [{ kind: "product", productId: "p1" }, "Shop fruit"],
      [{ kind: "promotion", promotionId: "pr1" }, "Shop fruit"],
      [null, null],
    ]);
  });

  it("a raster comes as its original and copies; ⚠ a drawing only as its largest copy, and nothing before copies exist", async () => {
    process.env.MEDIA_PUBLIC_BASE_URL = "https://media.example.test";
    const raster = { picture_kind: "raster" as const, picture_key: "promotions/home-hero-s1/a.png", picture_width: 1200, picture_height: 900 };
    const vector = { picture_kind: "vector" as const, picture_key: "promotions/home-hero-s1/b.svg", picture_width: 400, picture_height: 300 };
    const home = await build([], [
      slide({ id: "r", ...raster, widths: [640, 160] }),
      slide({ id: "v", ...vector, widths: [160, 320, 640, 1280] }),
      slide({ id: "w", ...vector, widths: null }),
    ]).svc.home();
    const [r, v, w] = home.hero.map((h) => h.picture);
    expect(r).toEqual({ url: expect.stringMatching(/promotions\/home-hero-s1\/a\.png$/), widths: [160, 640], width: 1200, height: 900 });
    expect(v).toEqual({ url: expect.stringMatching(/renditions\/promotions\/home-hero-s1\/b\/w1280\.webp$/), widths: [], width: 400, height: 300 });
    expect(JSON.stringify(v)).not.toContain(".svg");
    expect(w).toBeNull();
  });

  it("a colour that no longer reads keeps the slide off Home", async () => {
    expect((await build([], [slide({ ground: "#777777" })]).svc.home()).hero).toEqual([]);
  });
});
