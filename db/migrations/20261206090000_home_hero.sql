-- 126 Home hero (specs/126-home-hero): the top of the customer Home is its own content - staff-written slides drawn always as
-- the poster - no longer promotions.
--
-- • One row per slide. Its words have fixed limits (HOME_HERO_LIMITS in @effy/shared-types, checked again here); its colour is
--   any #RRGGBB, whose readability is the admin service's (heroInk, AA on the server) - not the database's; its picture lives
--   under the public promotions/ prefix (promotions/home-hero-<id>/), an SVG only ever reaching clients as WebP copies.
-- • Where it leads mirrors 108's banners (link_kind + one id), with search words added and a promotion as a destination.
--   Deleting the aisle, product or promotion never blocks on a slide: the id goes NULL and the slide "leads nowhere".
-- • A slide's state is never stored. public.home_hero_slide_state() is the one rule; back-office lists every slide with it and
--   the storefront selects 'showing' - so the two cannot disagree, and schedules flip at read time with no job.
-- • `version` is raised by every write: an edit from a stale screen is refused (409 slide_changed), never applied.
-- • `position` is unique but checked at commit, so a reorder rewrites every row in one statement.
--
-- Additive: a new table and a function; nothing existing changes.
-- +goose Up
CREATE TABLE public.home_hero_slide (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    eyebrow text,
    headline text NOT NULL,
    supporting text,
    button_label text,
    link_kind text,
    link_query text,
    link_category_id uuid REFERENCES public.category(id) ON DELETE SET NULL,
    link_product_id uuid REFERENCES public.product(id) ON DELETE SET NULL,
    link_promotion_id uuid REFERENCES public.promotion(id) ON DELETE SET NULL,
    ground text NOT NULL,
    picture_key text,
    picture_kind text,
    picture_width integer,
    picture_height integer,
    "position" integer NOT NULL,
    hidden boolean DEFAULT false NOT NULL,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text NOT NULL,
    updated_by text NOT NULL,
    -- The words: trimmed, within HOME_HERO_LIMITS.
    CONSTRAINT home_hero_slide_eyebrow_ck CHECK (eyebrow IS NULL OR (eyebrow = btrim(eyebrow) AND char_length(eyebrow) BETWEEN 1 AND 24)),
    CONSTRAINT home_hero_slide_headline_ck CHECK (headline = btrim(headline) AND char_length(headline) BETWEEN 1 AND 40),
    CONSTRAINT home_hero_slide_supporting_ck CHECK (supporting IS NULL OR (supporting = btrim(supporting) AND char_length(supporting) BETWEEN 1 AND 80)),
    CONSTRAINT home_hero_slide_button_ck CHECK (button_label IS NULL OR (button_label = btrim(button_label) AND char_length(button_label) BETWEEN 1 AND 18)),
    -- A destination needs a button to say so; no destination, no button.
    CONSTRAINT home_hero_slide_button_link_ck CHECK ((button_label IS NULL) = (link_kind IS NULL)),
    -- Where it leads: the column its kind needs, and no other. ⚠ A CHECK passes on NULL, so every comparison with a column
    -- that may be NULL is written with coalesce/IS NOT NULL - otherwise a query or an id with no kind would be let through.
    CONSTRAINT home_hero_slide_link_kind_ck CHECK (link_kind IS NULL OR link_kind = ANY (ARRAY['search', 'sale', 'category', 'product', 'promotion'])),
    CONSTRAINT home_hero_slide_link_ck CHECK (
        (link_query IS NULL OR (coalesce(link_kind, '') = 'search' AND link_query = btrim(link_query) AND char_length(link_query) BETWEEN 1 AND 60))
        AND (link_category_id IS NULL OR coalesce(link_kind, '') = 'category')
        AND (link_product_id IS NULL OR coalesce(link_kind, '') = 'product')
        AND (link_promotion_id IS NULL OR coalesce(link_kind, '') = 'promotion')),
    CONSTRAINT home_hero_slide_ground_ck CHECK (ground ~ '^#[0-9A-F]{6}$'),
    -- The picture: all of it or none of it.
    CONSTRAINT home_hero_slide_picture_ck CHECK (
        (picture_key IS NULL AND picture_kind IS NULL AND picture_width IS NULL AND picture_height IS NULL)
        OR (picture_key IS NOT NULL AND picture_kind IS NOT NULL AND picture_kind = ANY (ARRAY['raster', 'vector'])
            AND picture_width IS NOT NULL AND picture_width > 0 AND picture_height IS NOT NULL AND picture_height > 0)),
    CONSTRAINT home_hero_slide_schedule_ck CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
    CONSTRAINT home_hero_slide_position_ck CHECK ("position" >= 0),
    CONSTRAINT home_hero_slide_version_ck CHECK (version >= 1),
    CONSTRAINT home_hero_slide_position_key UNIQUE ("position") DEFERRABLE INITIALLY DEFERRED
);

-- The one rule for a slide's state (data-model.md), first match wins. Read by back-office (every slide) and the storefront
-- (showing only). A destination counts as gone when its aisle is not active, its product is not on sale (a held product is
-- 'unavailable', 102), or its promotion is not active (public.promotion_state).
CREATE FUNCTION public.home_hero_slide_state(s public.home_hero_slide, p_at timestamp with time zone DEFAULT now()) RETURNS text
    LANGUAGE sql STABLE
    AS $$
    SELECT CASE
        WHEN s.hidden THEN 'hidden'
        WHEN (s.link_kind = 'category' AND NOT EXISTS (
                  SELECT 1 FROM public.category c WHERE c.id = s.link_category_id AND c.status = 'active'))
          OR (s.link_kind = 'product' AND NOT EXISTS (
                  SELECT 1 FROM public.product p WHERE p.id = s.link_product_id AND p.status = 'active'))
          OR (s.link_kind = 'promotion' AND (
                  s.link_promotion_id IS NULL OR public.promotion_state(s.link_promotion_id, p_at) IS DISTINCT FROM 'active'))
            THEN 'leads_nowhere'
        WHEN s.ends_at IS NOT NULL AND s.ends_at <= p_at THEN 'ended'
        WHEN s.starts_at IS NOT NULL AND s.starts_at > p_at THEN 'scheduled'
        ELSE 'showing'
    END
$$;

-- The storefront reads slides as the shopper role; nothing but the admin service writes them.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.home_hero_slide FROM effy_shopper;

-- +goose Down
DROP FUNCTION public.home_hero_slide_state(public.home_hero_slide, timestamp with time zone);
DROP TABLE public.home_hero_slide;
