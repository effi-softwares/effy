import { pooled, productAvailableSql, renditionWidthsSql, type HeroPictureRow, type Queryable } from "@effy/edge-shared";
import type { HomeHeroLinkKind } from "@effy/shared-types";

import { CARD_SELECT, type CardRow } from "../lib/cards";
import { categoryMembershipSql } from "@effy/edge-shared/catalog";

/**
 * `rail` is `featured`, `on_sale` or `category:<key>`; `rail_title` is set on category rails only.
 * Rows arrive in rail order, newest first within a rail.
 */
export interface RailRow extends CardRow {
  rail: string;
  rail_title: string | null;
}

// Rails use the full availability rule: merchandising offers only what can be bought. Search and
// product pages keep out-of-stock products visible and marked.
const RAIL_WHERE = `WHERE ${productAvailableSql("p")}`;

/** 126: a Home hero slide that is showing now, with its destination resolved to what clients open. */
export interface HeroRow extends HeroPictureRow {
  id: string;
  eyebrow: string | null;
  headline: string;
  supporting: string | null;
  button_label: string | null;
  link_kind: HomeHeroLinkKind | null;
  link_query: string | null;
  category_key: string | null;
  link_product_id: string | null;
  link_promotion_id: string | null;
  ground: string;
}

export interface HomeRepository {
  /** Every rail in one statement, because the pool is one connection. */
  rails(limit: number, categoryMax: number): Promise<RailRow[]>;
  /** 126: the slides public.home_hero_slide_state() says are showing, in order - the one rule back-office lists by too. */
  hero(): Promise<HeroRow[]>;
}

export function createHomeRepository(db: Queryable = pooled): HomeRepository {
  return {
    async hero() {
      return (
        await db.query<HeroRow>(
          `SELECT s.id::text, s.eyebrow, s.headline, s.supporting, s.button_label, s.link_kind, s.link_query,
                  c.key AS category_key, s.link_product_id::text, s.link_promotion_id::text, s.ground,
                  s.picture_key, s.picture_kind, s.picture_width, s.picture_height,
                  ${renditionWidthsSql("s.picture_key")} AS widths
             FROM public.home_hero_slide s
             LEFT JOIN public.category c ON c.id = s.link_category_id
            WHERE public.home_hero_slide_state(s) = 'showing'
            ORDER BY s.position, s.created_at`,
        )
      ).rows;
    },
    async rails(limit, categoryMax) {
      return (
        await db.query<RailRow>(
          `
WITH candidates AS (
    -- The categories that DIRECTLY hold purchasable products, most products first within the
    -- taxonomy's own order, so Home renders only non-empty category rails at any taxonomy depth.
    SELECT c.id, c.key, c.name,
           row_number() OVER (ORDER BY c."position" ASC, count(p.id) DESC, c.key ASC) AS pos
    FROM public.category c
    JOIN public.product p ON p.primary_category_id = c.id AND ${productAvailableSql("p")}
    -- availability-exempt: public.category — a retired category is hidden whatever its products hold.
    WHERE c.status = 'active'
    GROUP BY c.id, c.key, c.name, c."position"
    ORDER BY pos
    LIMIT $2
)
SELECT r.*
FROM (
    (SELECT 'featured' AS rail, NULL::text AS rail_title, 0::bigint AS rail_pos, x.*
       FROM (${CARD_SELECT}
${RAIL_WHERE}
ORDER BY p.created_at DESC
LIMIT $1) x)
    UNION ALL
    (SELECT 'on_sale', NULL::text, 1::bigint, x.*
       FROM (${CARD_SELECT}
${RAIL_WHERE}
  AND p.list_compare_at_amount IS NOT NULL
  AND p.list_compare_at_amount > p.list_price_amount
ORDER BY p.created_at DESC
LIMIT $1) x)
    UNION ALL
    -- A category rail holds products filed in the category OR anywhere under it.
    (SELECT 'category:' || c.key, c.name, 1 + c.pos, x.*
       FROM candidates c
       CROSS JOIN LATERAL (${CARD_SELECT}
${RAIL_WHERE}
  AND ${categoryMembershipSql("p", "c.id")}
ORDER BY p.created_at DESC
LIMIT $1) x)
) r
ORDER BY r.rail_pos ASC, r.created_at DESC, r.id ASC`,
          [limit, categoryMax],
        )
      ).rows;
    },
  };
}
