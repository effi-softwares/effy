import { heroPicture } from "@effy/edge-shared";
import { heroGlyph, heroInk, type HomeHeroSlideDTO, type HomeHeroTarget, type StorefrontHomeDTO, type StorefrontRailDTO } from "@effy/shared-types";

import { toCards, type CardRow, type ImageAddress } from "../lib/cards";
import type { HeroRow, HomeRepository, RailRow } from "./repository";

export const RAIL_PRODUCT_LIMIT = 12;
export const CATEGORY_RAIL_MAX = 4;

const TITLES: Record<string, string> = { featured: "Featured", on_sale: "On sale" };

/** Where a tap goes, as clients open it; null for a slide that leads nowhere (the state rule already hides a gone destination). */
function targetOf(r: HeroRow): HomeHeroTarget | null {
  switch (r.link_kind) {
    case "search":
      return { kind: "search", query: r.link_query };
    case "sale":
      return { kind: "sale" };
    case "category":
      return r.category_key ? { kind: "category", categoryKey: r.category_key } : null;
    case "product":
      return r.link_product_id ? { kind: "product", productId: r.link_product_id } : null;
    case "promotion":
      return r.link_promotion_id ? { kind: "promotion", promotionId: r.link_promotion_id } : null;
    default:
      return null;
  }
}

/**
 * 126: a showing slide as both clients draw it. The words' colour and the glyph are decided here, never by a client; a colour
 * that a later rule made unreadable keeps the slide off Home rather than showing words no one can read.
 */
export function toHeroSlide(r: HeroRow): HomeHeroSlideDTO | null {
  const ink = heroInk(r.ground);
  if (!ink) return null;
  const target = targetOf(r);
  const picture = heroPicture(r);
  return {
    id: r.id,
    eyebrow: r.eyebrow,
    headline: r.headline,
    supporting: r.supporting,
    button: target ? r.button_label : null,
    target,
    ground: r.ground,
    ink,
    glyph: heroGlyph([r.eyebrow, r.headline, r.supporting].filter(Boolean).join(" ")),
    picture: picture ? { url: picture.url, widths: picture.widths, width: picture.width, height: picture.height } : null,
  };
}

export function createHomeService(repo: HomeRepository, imageAddress?: ImageAddress) {
  /** The queries already filter on the shared rule; this catches a future rail with the wrong query. */
  const rail = async (key: string, title: string, rows: readonly CardRow[]): Promise<StorefrontRailDTO | null> => {
    const products = (await toCards(rows, imageAddress)).filter((c) => c.available);
    return products.length > 0 ? { key, title, products } : null;
  };

  return {
    /** Featured, On sale, then up to CATEGORY_RAIL_MAX category rails, in the server's fixed order. */
    async home(): Promise<StorefrontHomeDTO> {
      const rows = await repo.rails(RAIL_PRODUCT_LIMIT, CATEGORY_RAIL_MAX);

      const byRail = new Map<string, { title: string; rows: RailRow[] }>();
      for (const row of rows) {
        const entry = byRail.get(row.rail) ?? { title: TITLES[row.rail] ?? row.rail_title ?? row.rail, rows: [] };
        entry.rows.push(row);
        byRail.set(row.rail, entry);
      }
      const rails = await Promise.all([...byRail].map(([key, { title, rows }]) => rail(key, title, rows)));

      // After the rails: the pool is one connection, so the two reads queue anyway.
      const hero = (await repo.hero()).map(toHeroSlide).filter((s): s is HomeHeroSlideDTO => s !== null);

      return { rails: rails.filter((r): r is StorefrontRailDTO => r !== null), hero };
    },
  };
}

export type HomeService = ReturnType<typeof createHomeService>;
