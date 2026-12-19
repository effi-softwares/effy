-- +goose Up
-- The whole schema and its reference data (136: one baseline in place of the 47 migrations before it). Shopper-facing
-- services connect as effy_shopper, a connection-limited role (DML on public only); `make db-shopper-role` gives it a
-- password. The category tree's derived tables are rebuilt by the one function that writes them.
-- +goose StatementBegin
SET LOCAL check_function_bodies = false;

DO $$
BEGIN
    -- A role belongs to the cluster, not the database, so it may already exist.
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'effy_shopper') THEN
        CREATE ROLE effy_shopper NOLOGIN CONNECTION LIMIT 40;
    END IF;
END
$$;

CREATE SCHEMA admin;

CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE FUNCTION public.courier_delivery_state() RETURNS text
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
    s public.delivery_settings%ROWTYPE;
BEGIN
    SELECT * INTO s FROM public.delivery_settings WHERE id = 1;
    IF NOT COALESCE(s.courier_offered, false) THEN
        RETURN 'courier_off';
    END IF;
    -- On, but nothing can price it: no active courier plan.
    IF NOT EXISTS (SELECT 1 FROM public.delivery_fee_plan p WHERE p.kind = 'courier' AND p.is_active) THEN
        RETURN 'courier_not_ready';
    END IF;
    RETURN 'courier_offered';
END
$$;

CREATE FUNCTION public.courier_reaches_postcode(p_postcode text) RETURNS text
    LANGUAGE plpgsql STABLE
    AS $$
BEGIN
    -- A courier cannot be sent to a place the country's place data does not know.
    IF NOT EXISTS (SELECT 1 FROM public.locality l WHERE l.postcode = p_postcode) THEN
        RETURN 'unknown_postcode';
    END IF;
    RETURN public.courier_delivery_state();
END
$$;

CREATE FUNCTION public.coverage_computed_distance_km(p_postcode text) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
    SELECT round(public.haversine_km(s.pricing_latitude, s.pricing_longitude, pp.latitude, pp.longitude), 2)
      FROM public.delivery_settings s
      CROSS JOIN LATERAL public.postcode_point(p_postcode) pp
     WHERE s.id = 1;
$$;

CREATE FUNCTION public.coverage_for_postcode(p_postcode text, p_review boolean DEFAULT false) RETURNS TABLE(kind text, reason text, distance_km numeric)
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
    v_reason text;
BEGIN
    -- 129: the demo postcode, for anyone but a review customer.
    IF NOT p_review AND EXISTS (SELECT 1 FROM public.delivery_zone_postcode zp WHERE zp.postcode = p_postcode AND zp.review_only) THEN
        RETURN QUERY SELECT 'none'::text, 'unknown_postcode'::text, NULL::numeric;
        RETURN;
    END IF;
    -- On Effy's list: delivered by Effy. Nothing else is consulted.
    RETURN QUERY
        SELECT 'effy'::text, 'listed'::text, zp.distance_km
          FROM public.delivery_zone_postcode zp
         WHERE zp.postcode = p_postcode;
    IF FOUND THEN
        RETURN;
    END IF;
    v_reason := public.courier_reaches_postcode(p_postcode);
    RETURN QUERY SELECT CASE WHEN v_reason = 'courier_offered' THEN 'courier' ELSE 'none' END, v_reason, NULL::numeric;
END
$$;

CREATE FUNCTION public.delivery_plan_activate(p_plan uuid, p_actor text, p_confirm_zero_floor boolean) RETURNS TABLE(plan_id uuid, retired_id uuid)
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_plan    public.delivery_fee_plan%ROWTYPE;
    v_gaps    jsonb;
    v_retired uuid;
BEGIN
    SELECT * INTO v_plan FROM public.delivery_fee_plan WHERE id = p_plan;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'plan_not_found';
    END IF;

    -- One activation at a time per kind. Two managers pressing Activate together queue here; the
    -- second sees the first's result.
    PERFORM pg_advisory_xact_lock(hashtext('delivery_fee_plan:' || v_plan.kind));
    SELECT * INTO v_plan FROM public.delivery_fee_plan WHERE id = p_plan;

    IF v_plan.is_active THEN
        RAISE EXCEPTION 'plan_already_active';
    END IF;
    -- A retired plan is copied to a new draft, never brought back: the record of what was in force
    -- and when stays one line per plan.
    IF v_plan.activated_at IS NOT NULL THEN
        RAISE EXCEPTION 'plan_retired';
    END IF;

    SELECT jsonb_agg(jsonb_build_object('code', g.code, 'blocking', g.blocking, 'detail', g.detail))
      INTO v_gaps
      FROM public.delivery_plan_gaps(p_plan) g
     WHERE g.blocking;
    IF v_gaps IS NOT NULL THEN
        RAISE EXCEPTION 'plan_incomplete' USING DETAIL = v_gaps::text;
    END IF;

    IF v_plan.floor_amount = 0 AND NOT COALESCE(p_confirm_zero_floor, false) THEN
        RAISE EXCEPTION 'zero_floor_unconfirmed';
    END IF;

    -- ⚠ Deactivate FIRST, as its own statement: a partial unique index is checked row by row, so one
    -- UPDATE that swaps both can fail on row order. Nobody can observe the moment in between — it is
    -- inside this function's transaction.
    UPDATE public.delivery_fee_plan f
       SET is_active = false
     WHERE f.kind = v_plan.kind AND f.is_active
    RETURNING f.id INTO v_retired;

    UPDATE public.delivery_fee_plan f
       SET is_active = true, activated_by = p_actor, activated_at = now()
     WHERE f.id = p_plan;

    RETURN QUERY SELECT p_plan, v_retired;
END
$$;

CREATE FUNCTION public.delivery_plan_gaps(p_plan uuid) RETURNS TABLE(code text, blocking boolean, detail jsonb)
    LANGUAGE plpgsql STABLE
    AS $_$
DECLARE
    v_plan public.delivery_fee_plan%ROWTYPE;
BEGIN
    SELECT * INTO v_plan FROM public.delivery_fee_plan WHERE id = p_plan;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    IF v_plan.kind = 'effy' THEN
        IF NOT EXISTS (SELECT 1 FROM public.delivery_distance_band b WHERE b.plan_id = p_plan) THEN
            RETURN QUERY SELECT 'distance_bands_missing'::text, true, '{}'::jsonb;
        ELSIF NOT EXISTS (SELECT 1 FROM public.delivery_distance_band b WHERE b.plan_id = p_plan AND b.upper_km IS NULL) THEN
            RETURN QUERY SELECT 'distance_open_band_missing'::text, true,
                jsonb_build_object('lastUpperKm', (SELECT max(b.upper_km) FROM public.delivery_distance_band b WHERE b.plan_id = p_plan));
        END IF;

        -- A farther delivery may not cost less than a nearer one (077 FR-007).
        RETURN QUERY
            SELECT 'distance_not_monotonic'::text, true,
                   jsonb_build_object('lowerKm', o.prev_km, 'lowerAmount', o.prev_amount,
                                      'upperKm', o.upper_km, 'upperAmount', o.add_amount)
              FROM (SELECT b.upper_km, b.add_amount,
                           lag(b.upper_km)   OVER w AS prev_km,
                           lag(b.add_amount) OVER w AS prev_amount
                      FROM public.delivery_distance_band b
                     WHERE b.plan_id = p_plan
                    WINDOW w AS (ORDER BY b.upper_km NULLS LAST)) o
             WHERE o.prev_amount IS NOT NULL AND o.add_amount < o.prev_amount;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.delivery_weight_band b WHERE b.plan_id = p_plan) THEN
        RETURN QUERY SELECT 'weight_bands_missing'::text, true, '{}'::jsonb;
    ELSIF v_plan.kind = 'courier'
          AND (SELECT max(b.upper_grams) FROM public.delivery_weight_band b WHERE b.plan_id = p_plan) < v_plan.max_parcel_grams THEN
        RETURN QUERY SELECT 'courier_top_band_below_parcel'::text, true,
            jsonb_build_object('topGrams', (SELECT max(b.upper_grams) FROM public.delivery_weight_band b WHERE b.plan_id = p_plan),
                               'maxParcelGrams', v_plan.max_parcel_grams);
    END IF;

    -- A heavier basket may not cost less than a lighter one.
    RETURN QUERY
        SELECT 'weight_not_monotonic'::text, true,
               jsonb_build_object('lowerGrams', o.prev_grams, 'lowerAmount', o.prev_amount,
                                  'upperGrams', o.upper_grams, 'upperAmount', o.add_amount)
          FROM (SELECT b.upper_grams, b.add_amount,
                       lag(b.upper_grams) OVER w AS prev_grams,
                       lag(b.add_amount)  OVER w AS prev_amount
                  FROM public.delivery_weight_band b
                 WHERE b.plan_id = p_plan
                WINDOW w AS (ORDER BY b.upper_grams)) o
         WHERE o.prev_amount IS NOT NULL AND o.add_amount < o.prev_amount;

    -- Not a gap in the pricing - a thing a person must have meant. Delivery can then be $0 without
    -- the free-delivery amount, so activation asks for it to be confirmed.
    IF v_plan.floor_amount = 0 THEN
        RETURN QUERY SELECT 'floor_is_zero'::text, false, '{}'::jsonb;
    END IF;
END
$_$;

CREATE FUNCTION public.haversine_km(lat1 numeric, lon1 numeric, lat2 numeric, lon2 numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
    SELECT (6371 * 2 * asin(least(1, sqrt(
        power(sin(radians((lat2 - lat1)::float8) / 2), 2)
        + cos(radians(lat1::float8)) * cos(radians(lat2::float8))
          * power(sin(radians((lon2 - lon1)::float8) / 2), 2)
    ))))::numeric;
$$;

CREATE TABLE public.home_hero_slide (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    eyebrow text,
    headline text NOT NULL,
    supporting text,
    button_label text,
    link_kind text,
    link_query text,
    link_category_id uuid,
    link_product_id uuid,
    link_promotion_id uuid,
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
    CONSTRAINT home_hero_slide_button_ck CHECK (((button_label IS NULL) OR ((button_label = btrim(button_label)) AND ((char_length(button_label) >= 1) AND (char_length(button_label) <= 18))))),
    CONSTRAINT home_hero_slide_button_link_ck CHECK (((button_label IS NULL) = (link_kind IS NULL))),
    CONSTRAINT home_hero_slide_eyebrow_ck CHECK (((eyebrow IS NULL) OR ((eyebrow = btrim(eyebrow)) AND ((char_length(eyebrow) >= 1) AND (char_length(eyebrow) <= 24))))),
    CONSTRAINT home_hero_slide_ground_ck CHECK ((ground ~ '^#[0-9A-F]{6}$'::text)),
    CONSTRAINT home_hero_slide_headline_ck CHECK (((headline = btrim(headline)) AND ((char_length(headline) >= 1) AND (char_length(headline) <= 40)))),
    CONSTRAINT home_hero_slide_link_ck CHECK ((((link_query IS NULL) OR ((COALESCE(link_kind, ''::text) = 'search'::text) AND (link_query = btrim(link_query)) AND ((char_length(link_query) >= 1) AND (char_length(link_query) <= 60)))) AND ((link_category_id IS NULL) OR (COALESCE(link_kind, ''::text) = 'category'::text)) AND ((link_product_id IS NULL) OR (COALESCE(link_kind, ''::text) = 'product'::text)) AND ((link_promotion_id IS NULL) OR (COALESCE(link_kind, ''::text) = 'promotion'::text)))),
    CONSTRAINT home_hero_slide_link_kind_ck CHECK (((link_kind IS NULL) OR (link_kind = ANY (ARRAY['search'::text, 'sale'::text, 'category'::text, 'product'::text, 'promotion'::text])))),
    CONSTRAINT home_hero_slide_picture_ck CHECK ((((picture_key IS NULL) AND (picture_kind IS NULL) AND (picture_width IS NULL) AND (picture_height IS NULL)) OR ((picture_key IS NOT NULL) AND (picture_kind IS NOT NULL) AND (picture_kind = ANY (ARRAY['raster'::text, 'vector'::text])) AND (picture_width IS NOT NULL) AND (picture_width > 0) AND (picture_height IS NOT NULL) AND (picture_height > 0)))),
    CONSTRAINT home_hero_slide_position_ck CHECK (("position" >= 0)),
    CONSTRAINT home_hero_slide_schedule_ck CHECK (((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at > starts_at))),
    CONSTRAINT home_hero_slide_supporting_ck CHECK (((supporting IS NULL) OR ((supporting = btrim(supporting)) AND ((char_length(supporting) >= 1) AND (char_length(supporting) <= 80))))),
    CONSTRAINT home_hero_slide_version_ck CHECK ((version >= 1))
);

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

CREATE FUNCTION public.new_package_code() RETURNS text
    LANGUAGE plpgsql
    AS $$
DECLARE
    alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
    candidate text;
BEGIN
    LOOP
        candidate := '';
        FOR i IN 1..6 LOOP
            candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
        END LOOP;
        IF NOT EXISTS (SELECT 1 FROM public.shop_fulfillment WHERE package_code = candidate)
           AND NOT EXISTS (SELECT 1 FROM public.package_parcel WHERE parcel_code = candidate) THEN
            RETURN candidate;
        END IF;
    END LOOP;
END
$$;

CREATE FUNCTION public.new_parcel_code() RETURNS text
    LANGUAGE sql
    AS $$ SELECT public.new_package_code() $$;

CREATE FUNCTION public.new_variant_code() RETURNS text
    LANGUAGE plpgsql
    AS $$
DECLARE
    alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
    candidate text;
BEGIN
    LOOP
        candidate := 'V';
        FOR i IN 1..6 LOOP
            candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
        END LOOP;
        IF NOT EXISTS (SELECT 1 FROM public.product_variant WHERE code = candidate) THEN
            RETURN candidate;
        END IF;
    END LOOP;
END
$$;

CREATE FUNCTION public.package_coldest_zone(p_fulfillment uuid) RETURNS text
    LANGUAGE sql STABLE
    AS $$
    SELECT CASE WHEN bool_or(oi.storage_class = 'frozen')  THEN 'frozen'
                WHEN bool_or(oi.storage_class = 'chilled') THEN 'chilled'
                ELSE 'ambient' END
      FROM public.shop_fulfillment sf
      LEFT JOIN public.order_item oi ON oi.order_id = sf.order_id AND oi.shop_id = sf.shop_id
     WHERE sf.id = p_fulfillment
$$;

CREATE FUNCTION public.points_usable(p_customer uuid, p_at timestamp with time zone, p_except_order uuid DEFAULT NULL::uuid) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
    SELECT (
        COALESCE((
            SELECT SUM(e.points - COALESCE((SELECT SUM(a.points) FROM public.points_allocation a
                                             WHERE a.credit_entry_id = e.id), 0))
              FROM public.points_entry e
             WHERE e.customer_id = p_customer
               AND e.points > 0
               AND e.expires_at > p_at
        ), 0)
        - COALESCE((
            SELECT SUM(h.points)
              FROM public.points_hold h
             WHERE h.customer_id = p_customer
               AND h.state = 'held'
               AND h.held_until > p_at
               AND h.order_id IS DISTINCT FROM p_except_order
        ), 0)
    )::int
$$;

CREATE FUNCTION public.postcode_point(p text) RETURNS TABLE(latitude numeric, longitude numeric)
    LANGUAGE sql STABLE
    AS $$
    SELECT l.latitude, l.longitude
      FROM public.locality l
     WHERE l.postcode = p AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL
     ORDER BY l.address_count DESC, l.name
     LIMIT 1
$$;

CREATE FUNCTION public.product_missing_required(p uuid) RETURNS TABLE(attribute_id uuid, attribute_name text, variant_id uuid)
    LANGUAGE sql STABLE
    AS $$
    WITH req AS (
        SELECT f.attribute_id, ad.name, f.section, f."position"
          FROM public.product pr
          JOIN public.category_form f ON f.category_id = pr.primary_category_id AND f.level = 'required'
          JOIN public.attribute_definition ad ON ad.id = f.attribute_id
         WHERE pr.id = p
    ),
    held AS (
        SELECT v.attribute_definition_id AS attribute_id, bool_or(v.variant_id IS NULL) AS whole, bool_or(v.variant_id IS NOT NULL) AS per_variant
          FROM public.product_attribute_value v
         WHERE v.product_id = p
         GROUP BY v.attribute_definition_id
    ),
    missing AS (
        SELECT r.attribute_id, r.name, NULL::uuid AS variant_id, r.section, r."position", 0 AS vpos
          FROM req r
          LEFT JOIN held h ON h.attribute_id = r.attribute_id
         WHERE h.attribute_id IS NULL
        UNION ALL
        SELECT r.attribute_id, r.name, pv.id, r.section, r."position", pv."position"
          FROM req r
          JOIN held h ON h.attribute_id = r.attribute_id AND h.per_variant AND NOT h.whole
          JOIN public.product_variant pv ON pv.product_id = p AND pv.state = 'active'
         WHERE NOT EXISTS (SELECT 1 FROM public.product_attribute_value v
                            WHERE v.product_id = p AND v.attribute_definition_id = r.attribute_id AND v.variant_id = pv.id)
        UNION ALL
        -- Pilot fix 17: every size on sale still on the assumed weight. Named per size only when there is more than one.
        SELECT NULL::uuid, 'Weight',
               CASE WHEN (SELECT count(*) FROM public.product_variant x WHERE x.product_id = p AND x.state = 'active') > 1 THEN pv.id END,
               'zz_weight', 0, pv."position"
          FROM public.product_variant pv
         WHERE pv.product_id = p AND pv.state = 'active' AND pv.weight_is_assumed
    )
    SELECT attribute_id, name, variant_id FROM missing ORDER BY section, "position", name, vpos
$$;

CREATE FUNCTION public.promotion_is_used(p_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
    SELECT EXISTS (SELECT 1 FROM public.promotion_use WHERE promotion_id = p_id AND status IN ('held', 'confirmed'))
$$;

CREATE FUNCTION public.promotion_state(p_id uuid, p_at timestamp with time zone DEFAULT now()) RETURNS text
    LANGUAGE sql STABLE
    AS $$
    SELECT CASE
        WHEN p.archived_at IS NOT NULL THEN 'archived'
        WHEN p.published_at IS NULL THEN 'draft'
        WHEN (p.ended_at IS NOT NULL AND p.ended_at <= p_at) OR (p.ends_at IS NOT NULL AND p.ends_at <= p_at) THEN 'ended'
        WHEN p.paused THEN 'paused'
        WHEN p.starts_at IS NOT NULL AND p.starts_at > p_at THEN 'scheduled'
        WHEN p.max_uses IS NOT NULL AND u.uses >= p.max_uses THEN 'used_up'
        WHEN p.budget_amount IS NOT NULL AND u.given >= p.budget_amount THEN 'out_of_budget'
        ELSE 'active'
    END
    FROM public.promotion p
    CROSS JOIN LATERAL (
        SELECT count(*) AS uses, coalesce(sum(x.goods_amount + x.delivery_amount), 0) AS given
          FROM public.promotion_use x
         WHERE x.promotion_id = p.id
           AND (x.status = 'confirmed' OR (x.status = 'held' AND x.hold_expires_at > p_at))
    ) u
    WHERE p.id = p_id
$$;

CREATE FUNCTION public.rebuild_category_derived() RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
    d smallint;
    active_count integer;
BEGIN
    TRUNCATE public.category_form, public.category_resolved, public.category_ancestor;

    INSERT INTO public.category_resolved (category_id, depth, is_leaf, path_ids, path_names, path_keys, storage, gst_status, age_restricted)
    WITH RECURSIVE walk AS (
        SELECT c.id, 1 AS depth, ARRAY[c.id] AS path_ids, ARRAY[c.name] AS path_names, ARRAY[c.key] AS path_keys,
               c.default_storage AS storage, c.default_gst_status AS gst_status, c.default_age_restricted AS age_restricted
          FROM public.category c
         WHERE c.parent_id IS NULL AND c.status = 'active'
        UNION ALL
        SELECT c.id, w.depth + 1, w.path_ids || c.id, w.path_names || c.name, w.path_keys || c.key,
               COALESCE(c.default_storage, w.storage), COALESCE(c.default_gst_status, w.gst_status),
               COALESCE(c.default_age_restricted, w.age_restricted)
          FROM walk w
          JOIN public.category c ON c.parent_id = w.id AND c.status = 'active'
         WHERE w.depth < 6
    )
    SELECT w.id, w.depth,
           NOT EXISTS (SELECT 1 FROM public.category ch WHERE ch.parent_id = w.id AND ch.status = 'active'),
           w.path_ids, w.path_names, w.path_keys, w.storage, w.gst_status, w.age_restricted
      FROM walk w;

    IF EXISTS (SELECT 1 FROM public.category_resolved WHERE depth > 5) THEN
        RAISE EXCEPTION 'category tree deeper than five levels' USING ERRCODE = 'check_violation';
    END IF;
    SELECT count(*) INTO active_count FROM public.category WHERE status = 'active';
    IF active_count <> (SELECT count(*) FROM public.category_resolved) THEN
        RAISE EXCEPTION 'an active category sits under a retired one' USING ERRCODE = 'check_violation';
    END IF;

    INSERT INTO public.category_ancestor (ancestor_id, category_id, distance)
    SELECT a.ancestor_id, r.category_id, (r.depth - a.ord)::smallint
      FROM public.category_resolved r
      CROSS JOIN LATERAL unnest(r.path_ids) WITH ORDINALITY AS a(ancestor_id, ord);

    FOR d IN 1..5 LOOP
        -- Inherit the parent's resolved form.
        INSERT INTO public.category_form (category_id, attribute_id, level, section, "position", source_category_id)
        SELECT r.category_id, f.attribute_id, f.level, f.section, f."position", f.source_category_id
          FROM public.category_resolved r
          JOIN public.category_form f ON f.category_id = r.path_ids[r.depth - 1]
         WHERE r.depth = d AND d > 1;

        -- Hide.
        DELETE FROM public.category_form f
         USING public.category_attribute ca, public.category_resolved r
         WHERE r.depth = d AND ca.category_id = r.category_id AND ca.hidden
           AND f.category_id = ca.category_id AND f.attribute_id = ca.attribute_id;

        -- Tighten or restate an inherited attribute.
        UPDATE public.category_form f
           SET level = CASE WHEN array_position(ARRAY['optional', 'recommended', 'required'], ca.level)
                              > array_position(ARRAY['optional', 'recommended', 'required'], f.level)
                            THEN ca.level ELSE f.level END,
               source_category_id = CASE WHEN array_position(ARRAY['optional', 'recommended', 'required'], ca.level)
                                           > array_position(ARRAY['optional', 'recommended', 'required'], f.level)
                                         THEN ca.category_id ELSE f.source_category_id END,
               section = COALESCE(ca.section, f.section),
               "position" = COALESCE(ca."position", f."position")
          FROM public.category_attribute ca
          JOIN public.category_resolved r ON r.category_id = ca.category_id AND r.depth = d
          JOIN public.attribute_definition ad ON ad.id = ca.attribute_id AND ad.status = 'active'
         WHERE NOT ca.hidden AND f.category_id = ca.category_id AND f.attribute_id = ca.attribute_id;

        -- Set what nothing above attached (or attaches again what an ancestor hid).
        INSERT INTO public.category_form (category_id, attribute_id, level, section, "position", source_category_id)
        SELECT ca.category_id, ca.attribute_id, ca.level, COALESCE(ca.section, 'Details'), COALESCE(ca."position", 0), ca.category_id
          FROM public.category_attribute ca
          JOIN public.category_resolved r ON r.category_id = ca.category_id AND r.depth = d
          JOIN public.attribute_definition ad ON ad.id = ca.attribute_id AND ad.status = 'active'
         WHERE NOT ca.hidden
        ON CONFLICT (category_id, attribute_id) DO NOTHING;
    END LOOP;
END
$$;

CREATE FUNCTION public.review_access_on() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT EXISTS (SELECT 1 FROM public.review_access ra WHERE ra.ends_at > now()) $$;

CREATE FUNCTION public.review_access_on(p_set text) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT COALESCE((SELECT ra.ends_at > now() FROM public.review_access ra WHERE ra.set_key = p_set), false) $$;

CREATE FUNCTION public.run_times_ok(p_times time without time zone[]) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    AS $$
    SELECT cardinality(p_times) BETWEEN 1 AND 8
       AND NOT EXISTS (SELECT 1 FROM unnest(p_times) t WHERE t IS NULL)
       AND p_times = ARRAY(SELECT DISTINCT t FROM unnest(p_times) t ORDER BY t)
$$;

CREATE FUNCTION public.shop_local_hour(ts timestamp with time zone, tz text) RETURNS timestamp with time zone
    LANGUAGE sql STABLE STRICT
    AS $$
    SELECT (date_trunc('hour', ts AT TIME ZONE tz)
            - ((ts AT TIME ZONE tz) - (ts AT TIME ZONE 'UTC'))) AT TIME ZONE 'UTC';
$$;

CREATE FUNCTION public.shop_ops_mark_dirty(p_shop_id uuid, p_at timestamp with time zone) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_tz text;
BEGIN
    SELECT timezone INTO v_tz FROM public.shop WHERE id = p_shop_id;
    IF v_tz IS NULL OR p_at IS NULL THEN
        RETURN;
    END IF;
    INSERT INTO public.insights_dirty (shop_id, bucket_start)
    VALUES (p_shop_id, public.shop_local_hour(p_at, v_tz))
    ON CONFLICT DO NOTHING;
END;
$$;

CREATE FUNCTION public.shop_ops_order_item_added() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_placed timestamptz;
BEGIN
    SELECT COALESCE(o.placed_at, o.created_at) INTO v_placed
      FROM public."order" o
     WHERE o.id = NEW.order_id;

    PERFORM public.shop_ops_mark_dirty(NEW.shop_id, v_placed);
    RETURN NULL;
END;
$$;

CREATE FUNCTION public.shop_ops_order_status_changed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_shop_id uuid;
BEGIN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NULL;
    END IF;
    FOR v_shop_id IN SELECT DISTINCT shop_id FROM public.order_item WHERE order_id = NEW.id LOOP
        PERFORM public.shop_ops_mark_dirty(v_shop_id, COALESCE(NEW.placed_at, NEW.created_at));
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE FUNCTION public.shop_ops_portion_changed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
       AND NEW.status IN ('cant_supply', 'withdrawn') THEN
        PERFORM public.shop_ops_mark_dirty(NEW.shop_id, now());
    END IF;
    RETURN NULL;
END;
$$;

CREATE FUNCTION public.shop_ops_refund_changed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_shop_id uuid;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
        RETURN NULL;
    END IF;
    FOR v_shop_id IN SELECT DISTINCT shop_id FROM public.order_item WHERE order_id = NEW.order_id LOOP
        PERFORM public.shop_ops_mark_dirty(v_shop_id, NEW.created_at);
    END LOOP;
    RETURN NULL;
END;
$$;

CREATE TABLE admin.audit_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_sub text NOT NULL,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id uuid,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE admin.role (
    key text NOT NULL,
    description text NOT NULL,
    CONSTRAINT role_key_check CHECK ((key = ANY (ARRAY['admin'::text, 'manager'::text, 'csa'::text])))
);

CREATE TABLE admin.sign_in_orphan (
    cognito_username text NOT NULL,
    cognito_sub text NOT NULL,
    email public.citext,
    enabled boolean NOT NULL,
    groups text[] NOT NULL,
    created_in_pool_at timestamp with time zone,
    found_at timestamp with time zone NOT NULL
);

CREATE TABLE admin.staff (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cognito_sub text NOT NULL,
    email public.citext NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone,
    name text,
    revision integer DEFAULT 1 NOT NULL,
    added_by_sub text,
    disabled_at timestamp with time zone,
    disabled_by_sub text,
    removed_at timestamp with time zone,
    removed_by_sub text,
    invited_at timestamp with time zone,
    invitation_message_id text,
    sign_in_issue text,
    sign_in_checked_at timestamp with time zone,
    CONSTRAINT staff_removed_has_when_check CHECK (((status <> 'removed'::text) OR (removed_at IS NOT NULL))),
    CONSTRAINT staff_sign_in_issue_check CHECK (((sign_in_issue IS NULL) OR (sign_in_issue = ANY (ARRAY['missing'::text, 'enabled_while_off'::text, 'disabled_while_on'::text, 'group_differs'::text, 'no_role'::text, 'email_differs'::text])))),
    CONSTRAINT staff_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text, 'removed'::text])))
);

CREATE TABLE admin.staff_former_subject (
    cognito_sub text NOT NULL,
    staff_id uuid NOT NULL,
    until timestamp with time zone NOT NULL
);

CREATE TABLE admin.staff_role (
    staff_id uuid NOT NULL,
    role_key text NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE admin.team_check (
    id boolean DEFAULT true NOT NULL,
    checked_at timestamp with time zone NOT NULL,
    CONSTRAINT team_check_id_check CHECK (id)
);

CREATE TABLE public.analytics_deletion (
    customer_id uuid NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    accepted_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    CONSTRAINT analytics_deletion_attempts_check CHECK ((attempts >= 0))
);

CREATE TABLE public.attribute_allowed_value (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    attribute_definition_id uuid NOT NULL,
    label text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    CONSTRAINT attribute_allowed_value_label_check CHECK (((label = btrim(label)) AND ((char_length(label) >= 1) AND (char_length(label) <= 40)))),
    CONSTRAINT attribute_allowed_value_status_check CHECK ((status = ANY (ARRAY['active'::text, 'retired'::text])))
);

CREATE TABLE public.attribute_definition (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    name text NOT NULL,
    input_type text NOT NULL,
    help_text text,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    unit_family text,
    units text[],
    min_value numeric,
    max_value numeric,
    decimals smallint,
    max_length integer,
    filterable boolean DEFAULT false NOT NULL,
    customer_visible boolean DEFAULT true NOT NULL,
    varies_by_variant boolean DEFAULT false NOT NULL,
    variant_option boolean DEFAULT false NOT NULL,
    CONSTRAINT attribute_definition_decimals_check CHECK (((decimals IS NULL) OR ((decimals >= 0) AND (decimals <= 3)))),
    CONSTRAINT attribute_definition_filterable_check CHECK (((NOT filterable) OR (input_type = ANY (ARRAY['single_select'::text, 'multi_select'::text, 'boolean'::text, 'number'::text])))),
    CONSTRAINT attribute_definition_help_text_check CHECK (((help_text IS NULL) OR (char_length(help_text) <= 200))),
    CONSTRAINT attribute_definition_input_type_check CHECK ((input_type = ANY (ARRAY['short_text'::text, 'long_text'::text, 'number'::text, 'boolean'::text, 'single_select'::text, 'multi_select'::text, 'date'::text, 'time'::text]))),
    CONSTRAINT attribute_definition_key_check CHECK ((key ~ '^[a-z0-9]+(_[a-z0-9]+)*$'::text)),
    CONSTRAINT attribute_definition_max_length_check CHECK (((max_length IS NULL) OR ((input_type = ANY (ARRAY['short_text'::text, 'long_text'::text])) AND ((max_length >= 1) AND (max_length <= 2000))))),
    CONSTRAINT attribute_definition_name_check CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 60)))),
    CONSTRAINT attribute_definition_number_limits_check CHECK (((input_type = 'number'::text) OR ((min_value IS NULL) AND (max_value IS NULL) AND (decimals IS NULL)))),
    CONSTRAINT attribute_definition_range_check CHECK (((min_value IS NULL) OR (max_value IS NULL) OR (min_value <= max_value))),
    CONSTRAINT attribute_definition_status_check CHECK ((status = ANY (ARRAY['active'::text, 'retired'::text]))),
    CONSTRAINT attribute_definition_unit_family_check CHECK (((unit_family IS NULL) OR ((input_type = 'number'::text) AND (unit_family = ANY (ARRAY['mass'::text, 'volume'::text, 'length'::text, 'area'::text, 'power'::text, 'voltage'::text, 'battery'::text, 'data'::text, 'duration'::text, 'temperature'::text, 'count'::text]))))),
    CONSTRAINT attribute_definition_units_check CHECK ((((unit_family IS NULL) = (units IS NULL)) AND ((units IS NULL) OR (cardinality(units) >= 1)) AND ((unit_family IS DISTINCT FROM 'count'::text) OR (cardinality(units) = 1)))),
    CONSTRAINT attribute_definition_variant_option_check CHECK (((NOT variant_option) OR ((input_type = 'single_select'::text) AND varies_by_variant)))
);

CREATE TABLE public.business_tax (
    id boolean DEFAULT true NOT NULL,
    legal_name text,
    abn text,
    fee_treatment text,
    invoices_enabled boolean DEFAULT false NOT NULL,
    updated_by_sub text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT business_tax_abn_check CHECK (((abn IS NULL) OR (abn ~ '^[0-9]{11}$'::text))),
    CONSTRAINT business_tax_enabled_complete CHECK (((NOT invoices_enabled) OR ((legal_name IS NOT NULL) AND (abn IS NOT NULL) AND (fee_treatment IS NOT NULL)))),
    CONSTRAINT business_tax_fee_treatment_check CHECK (((fee_treatment IS NULL) OR (fee_treatment = ANY (ARRAY['taxable'::text, 'gst_free'::text])))),
    CONSTRAINT business_tax_id_check CHECK (id),
    CONSTRAINT business_tax_legal_name_check CHECK (((legal_name IS NULL) OR ((length(btrim(legal_name)) >= 2) AND (length(btrim(legal_name)) <= 200))))
);

CREATE TABLE public.cart (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    revision bigint DEFAULT 0 NOT NULL,
    promo_applied_at timestamp with time zone,
    promotion_code_id uuid
);

CREATE TABLE public.cart_change_log (
    cart_id uuid NOT NULL,
    change_id uuid NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.cart_item (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cart_id uuid NOT NULL,
    product_id uuid NOT NULL,
    quantity integer NOT NULL,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    unit_price_at_add numeric(12,2),
    variant_id uuid NOT NULL,
    CONSTRAINT cart_item_quantity_check CHECK (((quantity > 0) AND (quantity <= 99))),
    CONSTRAINT cart_item_unit_price_at_add_check CHECK ((unit_price_at_add >= (0)::numeric))
);

CREATE TABLE public.cart_saved_item (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cart_id uuid NOT NULL,
    product_id uuid NOT NULL,
    quantity integer NOT NULL,
    unit_price_at_add numeric(12,2),
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    variant_id uuid NOT NULL,
    CONSTRAINT cart_saved_item_quantity_check CHECK (((quantity > 0) AND (quantity <= 99))),
    CONSTRAINT cart_saved_item_unit_price_at_add_check CHECK ((unit_price_at_add >= (0)::numeric))
);

CREATE TABLE public.category (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    parent_id uuid,
    key text NOT NULL,
    name text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    icon text,
    image_key text,
    synonyms text[] DEFAULT '{}'::text[] NOT NULL,
    default_storage text,
    default_gst_status text,
    default_age_restricted boolean,
    CONSTRAINT category_default_gst_status_check CHECK (((default_gst_status IS NULL) OR (default_gst_status = ANY (ARRAY['taxable'::text, 'gst_free'::text])))),
    CONSTRAINT category_default_storage_check CHECK (((default_storage IS NULL) OR (default_storage = ANY (ARRAY['frozen'::text, 'chilled'::text, 'ambient'::text])))),
    CONSTRAINT category_icon_check CHECK (((icon IS NULL) OR (icon = ANY (ARRAY['apple'::text, 'baby'::text, 'bath'::text, 'bed'::text, 'beef'::text, 'beer'::text, 'bike'::text, 'cable'::text, 'candy'::text, 'car'::text, 'carrot'::text, 'citrus'::text, 'coffee'::text, 'cookie'::text, 'cooking-pot'::text, 'croissant'::text, 'cup-soda'::text, 'drill'::text, 'dumbbell'::text, 'egg'::text, 'fish'::text, 'flower-2'::text, 'footprints'::text, 'gamepad-2'::text, 'gift'::text, 'hammer'::text, 'headphones'::text, 'heart-pulse'::text, 'ice-cream-cone'::text, 'lamp'::text, 'laptop'::text, 'leaf'::text, 'milk'::text, 'notebook'::text, 'package'::text, 'paintbrush'::text, 'party-popper'::text, 'paw-print'::text, 'pencil'::text, 'pill'::text, 'sandwich'::text, 'scroll-text'::text, 'shirt'::text, 'shopping-basket'::text, 'smartphone'::text, 'snowflake'::text, 'sofa'::text, 'soup'::text, 'sparkles'::text, 'spray-can'::text, 'sprout'::text, 'tent'::text, 'toy-brick'::text, 'tv'::text, 'utensils'::text, 'washing-machine'::text, 'watch'::text, 'wheat'::text, 'wine'::text, 'wrench'::text])))),
    CONSTRAINT category_image_key_check CHECK (((image_key IS NULL) OR (image_key ~~ 'categories/%'::text))),
    CONSTRAINT category_key_check CHECK ((key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text)),
    CONSTRAINT category_name_check CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 60)))),
    CONSTRAINT category_not_own_parent_check CHECK ((parent_id IS DISTINCT FROM id)),
    CONSTRAINT category_status_check CHECK ((status = ANY (ARRAY['active'::text, 'retired'::text]))),
    CONSTRAINT category_synonyms_check CHECK ((cardinality(synonyms) <= 30))
);

CREATE TABLE public.category_ancestor (
    ancestor_id uuid NOT NULL,
    category_id uuid NOT NULL,
    distance smallint NOT NULL
);

CREATE TABLE public.category_attribute (
    category_id uuid NOT NULL,
    attribute_id uuid NOT NULL,
    level text,
    hidden boolean DEFAULT false NOT NULL,
    section text,
    "position" integer,
    CONSTRAINT category_attribute_hidden_check CHECK ((hidden = (level IS NULL))),
    CONSTRAINT category_attribute_level_check CHECK (((level IS NULL) OR (level = ANY (ARRAY['required'::text, 'recommended'::text, 'optional'::text])))),
    CONSTRAINT category_attribute_section_check CHECK (((section IS NULL) OR ((section = btrim(section)) AND ((char_length(section) >= 1) AND (char_length(section) <= 40)))))
);

CREATE TABLE public.category_form (
    category_id uuid NOT NULL,
    attribute_id uuid NOT NULL,
    level text NOT NULL,
    section text NOT NULL,
    "position" integer NOT NULL,
    source_category_id uuid NOT NULL
);

CREATE TABLE public.category_resolved (
    category_id uuid NOT NULL,
    depth smallint NOT NULL,
    is_leaf boolean NOT NULL,
    path_ids uuid[] NOT NULL,
    path_names text[] NOT NULL,
    path_keys text[] NOT NULL,
    storage text,
    gst_status text,
    age_restricted boolean
);

CREATE TABLE public.console_tour_state (
    audience text NOT NULL,
    subject text NOT NULL,
    offer_tours boolean DEFAULT true NOT NULL,
    seen jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT console_tour_state_audience_check CHECK ((audience = ANY (ARRAY['shop'::text, 'admin'::text]))),
    CONSTRAINT console_tour_state_seen_check CHECK ((jsonb_typeof(seen) = 'object'::text))
);

CREATE TABLE public.customer (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cognito_sub text NOT NULL,
    email public.citext,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    given_name text,
    family_name text,
    has_password boolean DEFAULT false NOT NULL,
    password_updated_at timestamp with time zone,
    phone text,
    closure_state text DEFAULT 'open'::text NOT NULL,
    stripe_customer_id text,
    erased_at timestamp with time zone,
    matches_erased_barred_on date,
    email_unsubscribe_token text,
    avatar text,
    CONSTRAINT customer_avatar_ck CHECK (((avatar IS NULL) OR (avatar ~ '^[a-z][0-9]{2}$'::text))),
    CONSTRAINT customer_closure_state_check CHECK ((closure_state = ANY (ARRAY['open'::text, 'closing'::text, 'erased'::text]))),
    CONSTRAINT customer_email_unsubscribe_token_check CHECK (((email_unsubscribe_token IS NULL) OR (char_length(email_unsubscribe_token) = 43))),
    CONSTRAINT customer_erased_at_ck CHECK (((closure_state = 'erased'::text) = (erased_at IS NOT NULL))),
    CONSTRAINT customer_erased_ck CHECK ((((closure_state = 'erased'::text) = (email IS NULL)) AND ((closure_state <> 'erased'::text) OR ((given_name IS NULL) AND (family_name IS NULL) AND (phone IS NULL) AND (stripe_customer_id IS NULL))))),
    CONSTRAINT customer_status_check CHECK ((status = ANY (ARRAY['active'::text, 'barred'::text])))
);

CREATE TABLE public.customer_address (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    label text,
    recipient_name text NOT NULL,
    phone text,
    line1 text NOT NULL,
    line2 text,
    city text NOT NULL,
    region text,
    postal_code text NOT NULL,
    country character(2) DEFAULT 'AU'::bpchar NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    default_delivery_handover text,
    default_delivery_note text,
    CONSTRAINT customer_address_default_handover_check CHECK (((default_delivery_handover IS NULL) OR (default_delivery_handover = ANY (ARRAY['leave_at_door'::text, 'meet_at_door'::text])))),
    CONSTRAINT customer_address_default_note_check CHECK (((default_delivery_note IS NULL) OR ((char_length(default_delivery_note) <= 250) AND (btrim(default_delivery_note) <> ''::text))))
);

CREATE TABLE public.customer_apple_authorization (
    customer_sub text NOT NULL,
    apple_sub text NOT NULL,
    refresh_token_ciphertext bytea NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.customer_closure_request (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    erase_after timestamp with time zone NOT NULL,
    verification_method text NOT NULL,
    cancelled_at timestamp with time zone,
    cancelled_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    erased_at timestamp with time zone,
    completion_email_at timestamp with time zone,
    CONSTRAINT customer_closure_request_cancelled_reason_check CHECK ((cancelled_reason = 'restored_by_customer'::text)),
    CONSTRAINT customer_closure_request_erased_ck CHECK (((erased_at IS NULL) OR (cancelled_at IS NULL))),
    CONSTRAINT customer_closure_request_verification_method_check CHECK ((verification_method = 'email_code'::text))
);

CREATE TABLE public.customer_list (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT customer_list_name_ck CHECK (((is_default AND (name IS NULL)) OR ((NOT is_default) AND (name IS NOT NULL) AND ((char_length(name) >= 1) AND (char_length(name) <= 40)) AND (name = btrim(name)))))
);

CREATE TABLE public.customer_list_entry (
    list_id uuid NOT NULL,
    product_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    added_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.customer_marketing_consent (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    category text NOT NULL,
    granted boolean NOT NULL,
    surface text NOT NULL,
    via text NOT NULL,
    wording_version text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    channel text DEFAULT 'notifications'::text NOT NULL,
    message_id uuid,
    CONSTRAINT customer_marketing_consent_category_check CHECK ((category = ANY (ARRAY['offers'::text, 'news'::text]))),
    CONSTRAINT customer_marketing_consent_channel_check CHECK ((channel = ANY (ARRAY['notifications'::text, 'email'::text]))),
    CONSTRAINT customer_marketing_consent_surface_check CHECK ((surface = ANY (ARRAY['app'::text, 'web'::text, 'email'::text]))),
    CONSTRAINT customer_marketing_consent_via_check CHECK ((via = ANY (ARRAY['prompt'::text, 'settings'::text, 'inbox'::text, 'email_link'::text, 'one_click'::text]))),
    CONSTRAINT customer_marketing_consent_wording_check CHECK (((char_length(wording_version) >= 1) AND (char_length(wording_version) <= 64)))
);

CREATE TABLE public.customer_notification_choice (
    customer_id uuid NOT NULL,
    category text NOT NULL,
    channel text NOT NULL,
    enabled boolean NOT NULL,
    surface text NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT customer_notification_choice_category_check CHECK ((category = ANY (ARRAY['orders'::text, 'points'::text, 'offers'::text, 'news'::text]))),
    CONSTRAINT customer_notification_choice_channel_check CHECK ((channel = ANY (ARRAY['push'::text, 'email'::text]))),
    CONSTRAINT customer_notification_choice_surface_check CHECK ((surface = ANY (ARRAY['app'::text, 'web'::text, 'email'::text])))
);

CREATE TABLE public.customer_saved_item (
    customer_id uuid NOT NULL,
    product_id uuid NOT NULL,
    saved_price_amount numeric(12,2) NOT NULL,
    saved_currency text NOT NULL,
    saved_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    variant_id uuid
);

CREATE TABLE public.delivery_attempt (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    stop_id uuid NOT NULL,
    driver_id uuid NOT NULL,
    reason text NOT NULL,
    note text,
    photo_key text,
    note_erased_at timestamp with time zone,
    photo_removed_at timestamp with time zone,
    failed_at timestamp with time zone NOT NULL,
    change_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_attempt_note_check CHECK (((note IS NULL) OR ((btrim(note) <> ''::text) AND (char_length(note) <= 500)))),
    CONSTRAINT delivery_attempt_other_note_ck CHECK (((reason <> 'other'::text) OR (note IS NOT NULL) OR (note_erased_at IS NOT NULL))),
    CONSTRAINT delivery_attempt_photo_ck CHECK (((reason = 'other'::text) OR (photo_key IS NOT NULL) OR (photo_removed_at IS NOT NULL))),
    CONSTRAINT delivery_attempt_photo_removed_ck CHECK (((photo_removed_at IS NULL) OR (photo_key IS NULL))),
    CONSTRAINT delivery_attempt_reason_check CHECK ((reason = ANY (ARRAY['nobody_home'::text, 'wrong_address'::text, 'customer_refused'::text, 'access_blocked'::text, 'other'::text])))
);

CREATE TABLE public.delivery_closed_date (
    day date NOT NULL,
    note text,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_closed_date_note_ck CHECK (((note IS NULL) OR ((btrim(note) <> ''::text) AND (char_length(note) <= 200))))
);

CREATE TABLE public.delivery_distance_band (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    upper_km numeric(7,2),
    add_amount numeric(12,2) NOT NULL,
    CONSTRAINT delivery_distance_band_add_amount_check CHECK ((add_amount >= (0)::numeric)),
    CONSTRAINT delivery_distance_band_upper_km_check CHECK ((upper_km > (0)::numeric))
);

CREATE TABLE public.delivery_fee_plan (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    is_active boolean DEFAULT false NOT NULL,
    rounding_step numeric(12,2) DEFAULT 0.50 NOT NULL,
    floor_amount numeric(12,2) NOT NULL,
    cap_amount numeric(12,2) NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    activated_by text,
    activated_at timestamp with time zone,
    kind text DEFAULT 'effy'::text NOT NULL,
    base_amount numeric(12,2) DEFAULT 0 NOT NULL,
    free_over_amount numeric(12,2),
    small_order_under_amount numeric(12,2),
    small_order_fee_amount numeric(12,2),
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    max_parcel_grams integer,
    CONSTRAINT delivery_fee_plan_base_ck CHECK ((base_amount >= (0)::numeric)),
    CONSTRAINT delivery_fee_plan_cap_amount_check CHECK ((cap_amount > (0)::numeric)),
    CONSTRAINT delivery_fee_plan_cap_floor_ck CHECK ((cap_amount >= floor_amount)),
    CONSTRAINT delivery_fee_plan_cap_step_ck CHECK ((mod(cap_amount, rounding_step) = (0)::numeric)),
    CONSTRAINT delivery_fee_plan_courier_shape_ck CHECK ((((kind = 'effy'::text) AND (max_parcel_grams IS NULL)) OR ((kind = 'courier'::text) AND (max_parcel_grams IS NOT NULL) AND (small_order_under_amount IS NULL) AND (small_order_fee_amount IS NULL)))),
    CONSTRAINT delivery_fee_plan_floor_amount_check CHECK ((floor_amount >= (0)::numeric)),
    CONSTRAINT delivery_fee_plan_floor_step_ck CHECK ((mod(floor_amount, rounding_step) = (0)::numeric)),
    CONSTRAINT delivery_fee_plan_free_over_ck CHECK ((free_over_amount > (0)::numeric)),
    CONSTRAINT delivery_fee_plan_kind_ck CHECK ((kind = ANY (ARRAY['effy'::text, 'courier'::text]))),
    CONSTRAINT delivery_fee_plan_parcel_ck CHECK (((max_parcel_grams IS NULL) OR ((max_parcel_grams >= 1) AND (max_parcel_grams <= 100000)))),
    CONSTRAINT delivery_fee_plan_rounding_step_check CHECK ((rounding_step > (0)::numeric)),
    CONSTRAINT delivery_fee_plan_small_below_free_ck CHECK (((small_order_under_amount IS NULL) OR (free_over_amount IS NULL) OR (small_order_under_amount < free_over_amount))),
    CONSTRAINT delivery_fee_plan_small_fee_ck CHECK ((small_order_fee_amount > (0)::numeric)),
    CONSTRAINT delivery_fee_plan_small_fee_step_ck CHECK (((small_order_fee_amount IS NULL) OR (mod(small_order_fee_amount, rounding_step) = (0)::numeric))),
    CONSTRAINT delivery_fee_plan_small_pair_ck CHECK (((small_order_under_amount IS NULL) = (small_order_fee_amount IS NULL))),
    CONSTRAINT delivery_fee_plan_small_under_ck CHECK ((small_order_under_amount > (0)::numeric))
);

CREATE TABLE public.delivery_proof (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    stop_id uuid NOT NULL,
    method text NOT NULL,
    media_key text,
    note text,
    captured_by_driver_id uuid NOT NULL,
    captured_at timestamp with time zone NOT NULL,
    change_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    media_removed_at timestamp with time zone,
    CONSTRAINT delivery_proof_media_ck CHECK (((method <> ALL (ARRAY['photo'::text, 'signature'::text])) OR (media_key IS NOT NULL) OR (media_removed_at IS NOT NULL))),
    CONSTRAINT delivery_proof_method_check CHECK ((method = ANY (ARRAY['photo'::text, 'signature'::text, 'code'::text, 'contactless'::text]))),
    CONSTRAINT delivery_proof_note_check CHECK (((note IS NULL) OR (char_length(note) <= 500))),
    CONSTRAINT delivery_proof_removed_ck CHECK (((media_removed_at IS NULL) OR (media_key IS NULL)))
);

CREATE TABLE public.delivery_run (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_date date NOT NULL,
    run_time time without time zone NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    planned_at timestamp with time zone,
    late boolean DEFAULT false NOT NULL,
    reason text,
    planned_by_sub text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_run_planned_ck CHECK (((status = 'planned'::text) = (planned_at IS NOT NULL))),
    CONSTRAINT delivery_run_reason_check CHECK ((reason = ANY (ARRAY['quarters_not_set'::text, 'settings_missing'::text, 'failed'::text, 'missed'::text]))),
    CONSTRAINT delivery_run_reason_ck CHECK (((status = 'could_not_plan'::text) = (reason IS NOT NULL))),
    CONSTRAINT delivery_run_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'planned'::text, 'could_not_plan'::text])))
);

CREATE TABLE public.delivery_run_waiting (
    run_id uuid NOT NULL,
    order_id uuid NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_run_waiting_reason_check CHECK ((reason = ANY (ARRAY['waiting_for_rest'::text, 'no_driver'::text, 'no_van_can_carry'::text, 'too_many_stops'::text, 'shift_time'::text, 'no_location'::text])))
);

CREATE TABLE public.delivery_settings (
    id integer DEFAULT 1 NOT NULL,
    updated_by text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_weekdays smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    courier_offered boolean DEFAULT false NOT NULL,
    vehicle_check_required boolean DEFAULT false NOT NULL,
    cutoff_time time without time zone DEFAULT '11:00:00'::time without time zone NOT NULL,
    daily_order_limit integer DEFAULT 1000 NOT NULL,
    days_ahead integer DEFAULT 7 NOT NULL,
    attempts_limit integer DEFAULT 3 NOT NULL,
    courier_estimate text DEFAULT 'usually 3-5 business days'::text NOT NULL,
    pricing_latitude numeric(9,6) NOT NULL,
    pricing_longitude numeric(9,6) NOT NULL,
    cost_driver_per_hour numeric(12,2) DEFAULT 36.00 NOT NULL,
    cost_van_per_hour numeric(12,2) DEFAULT 18.00 NOT NULL,
    cost_drops_per_hour numeric(6,2) DEFAULT 5 NOT NULL,
    run_times time without time zone[] DEFAULT '{13:00:00,15:00:00}'::time without time zone[] NOT NULL,
    quarters_address text,
    quarters_latitude numeric(9,6),
    quarters_longitude numeric(9,6),
    max_stops_per_route integer DEFAULT 25 NOT NULL,
    average_speed_kmh numeric(5,1) DEFAULT 30 NOT NULL,
    minutes_per_pickup numeric(4,1) DEFAULT 5 NOT NULL,
    minutes_per_drop numeric(4,1) DEFAULT 4 NOT NULL,
    road_factor numeric(3,2) DEFAULT 1.30 NOT NULL,
    balance_weight numeric(4,2) DEFAULT 0.50 NOT NULL,
    exceptions_alert_threshold integer DEFAULT 10 NOT NULL,
    location_fresh_minutes integer DEFAULT 15 NOT NULL,
    CONSTRAINT delivery_settings_attempts_ck CHECK (((attempts_limit >= 1) AND (attempts_limit <= 10))),
    CONSTRAINT delivery_settings_closed_weekdays_ck CHECK (((closed_weekdays <@ ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint, (7)::smallint]) AND (NOT (closed_weekdays @> ARRAY[(1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint, (7)::smallint])))),
    CONSTRAINT delivery_settings_cost_model_ck CHECK (((cost_driver_per_hour >= (0)::numeric) AND (cost_van_per_hour >= (0)::numeric) AND (cost_drops_per_hour > (0)::numeric))),
    CONSTRAINT delivery_settings_courier_estimate_ck CHECK (((btrim(courier_estimate) = courier_estimate) AND (courier_estimate <> ''::text) AND (char_length(courier_estimate) <= 80))),
    CONSTRAINT delivery_settings_daily_limit_ck CHECK (((daily_order_limit >= 1) AND (daily_order_limit <= 100000))),
    CONSTRAINT delivery_settings_days_ahead_ck CHECK (((days_ahead >= 0) AND (days_ahead <= 30))),
    CONSTRAINT delivery_settings_id_check CHECK ((id = 1)),
    CONSTRAINT delivery_settings_pricing_point_ck CHECK ((((pricing_latitude >= ('-90'::integer)::numeric) AND (pricing_latitude <= (90)::numeric)) AND ((pricing_longitude >= ('-180'::integer)::numeric) AND (pricing_longitude <= (180)::numeric)))),
    CONSTRAINT delivery_settings_quarters_address_ck CHECK (((quarters_address IS NULL) OR ((btrim(quarters_address) <> ''::text) AND (char_length(quarters_address) <= 200)))),
    CONSTRAINT delivery_settings_quarters_au_ck CHECK (((quarters_latitude IS NULL) OR (((quarters_latitude >= ('-44'::integer)::numeric) AND (quarters_latitude <= ('-10'::integer)::numeric)) AND ((quarters_longitude >= (112)::numeric) AND (quarters_longitude <= (154)::numeric))))),
    CONSTRAINT delivery_settings_quarters_pair_ck CHECK (((quarters_latitude IS NULL) = (quarters_longitude IS NULL))),
    CONSTRAINT delivery_settings_routing_ck CHECK ((((max_stops_per_route >= 1) AND (max_stops_per_route <= 100)) AND ((average_speed_kmh >= (5)::numeric) AND (average_speed_kmh <= (120)::numeric)) AND ((minutes_per_pickup >= (0)::numeric) AND (minutes_per_pickup <= (60)::numeric)) AND ((minutes_per_drop >= (0)::numeric) AND (minutes_per_drop <= (60)::numeric)) AND ((road_factor >= 1.00) AND (road_factor <= 3.00)) AND ((balance_weight >= (0)::numeric) AND (balance_weight <= (10)::numeric)) AND ((exceptions_alert_threshold >= 0) AND (exceptions_alert_threshold <= 1000)) AND ((location_fresh_minutes >= 1) AND (location_fresh_minutes <= 120)))),
    CONSTRAINT delivery_settings_run_times_ck CHECK (public.run_times_ok(run_times))
);

CREATE TABLE public.delivery_weight_band (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plan_id uuid NOT NULL,
    upper_grams integer NOT NULL,
    add_amount numeric(12,2) NOT NULL,
    CONSTRAINT delivery_weight_band_add_amount_check CHECK ((add_amount >= (0)::numeric)),
    CONSTRAINT delivery_weight_band_upper_grams_check CHECK ((upper_grams > 0))
);

CREATE TABLE public.delivery_zone_postcode (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    postcode text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    distance_km numeric(7,2) NOT NULL,
    distance_source text NOT NULL,
    distance_review boolean DEFAULT false NOT NULL,
    added_by text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    review_only boolean DEFAULT false NOT NULL,
    CONSTRAINT delivery_zone_postcode_distance_ck CHECK (((distance_km >= (0)::numeric) AND (distance_km <= (5000)::numeric))),
    CONSTRAINT delivery_zone_postcode_postcode_check CHECK ((postcode ~ '^[0-9]{4}$'::text)),
    CONSTRAINT delivery_zone_postcode_source_ck CHECK ((distance_source = ANY (ARRAY['computed'::text, 'manual'::text])))
);

CREATE TABLE public.device_token (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    subject_sub text NOT NULL,
    audience text NOT NULL,
    platform text NOT NULL,
    fcm_token text NOT NULL,
    app_version text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    muted_types text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT device_token_audience_check CHECK ((audience = ANY (ARRAY['customer'::text, 'shop'::text, 'driver'::text]))),
    CONSTRAINT device_token_platform_check CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text, 'web'::text])))
);

CREATE TABLE public.driver (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cognito_sub text NOT NULL,
    name text NOT NULL,
    work_email public.citext NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    status_reason text,
    status_changed_at timestamp with time zone DEFAULT now() NOT NULL,
    contact_phone text,
    started_on date,
    emergency_contact_name text,
    emergency_contact_phone text,
    notes text,
    licence_reference text,
    licence_expires_on date,
    licence_class text,
    signed_out_before timestamp with time zone,
    avatar text,
    left_on date,
    personal_erased_at timestamp with time zone,
    anonymised_at timestamp with time zone,
    former_number integer,
    CONSTRAINT driver_anonymised_after_erased_ck CHECK (((anonymised_at IS NULL) OR (personal_erased_at IS NOT NULL))),
    CONSTRAINT driver_avatar_ck CHECK (((avatar IS NULL) OR (avatar ~ '^[a-z][0-9]{2}$'::text))),
    CONSTRAINT driver_erased_fields_ck CHECK (((personal_erased_at IS NULL) OR ((contact_phone IS NULL) AND (emergency_contact_name IS NULL) AND (emergency_contact_phone IS NULL) AND (notes IS NULL) AND (licence_reference IS NULL) AND (licence_expires_on IS NULL) AND (licence_class IS NULL) AND (avatar IS NULL)))),
    CONSTRAINT driver_erased_left_ck CHECK (((personal_erased_at IS NULL) OR (status = 'offboarded'::text))),
    CONSTRAINT driver_licence_class_check CHECK ((licence_class = ANY (ARRAY['C'::text, 'LR'::text, 'MR'::text, 'HR'::text]))),
    CONSTRAINT driver_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text, 'offboarded'::text])))
);

CREATE TABLE public.driver_duty_session (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    driver_id uuid NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone,
    expected_end_at timestamp with time zone
);

CREATE TABLE public.driver_erasure (
    driver_id uuid NOT NULL,
    stage text NOT NULL,
    requested_by text,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    signin_deleted_at timestamp with time zone,
    analytics_accepted_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    done_at timestamp with time zone,
    CONSTRAINT driver_erasure_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT driver_erasure_last_error_check CHECK (((last_error IS NULL) OR (length(last_error) <= 120))),
    CONSTRAINT driver_erasure_stage_check CHECK ((stage = ANY (ARRAY['personal'::text, 'anonymise'::text])))
);

CREATE TABLE public.driver_erasure_hold (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    driver_id uuid NOT NULL,
    reason text NOT NULL,
    placed_by text NOT NULL,
    placed_at timestamp with time zone DEFAULT now() NOT NULL,
    released_by text,
    released_at timestamp with time zone,
    reminded_at timestamp with time zone,
    CONSTRAINT driver_erasure_hold_check CHECK (((released_at IS NULL) = (released_by IS NULL))),
    CONSTRAINT driver_erasure_hold_reason_check CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))
);

CREATE SEQUENCE public.driver_former_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

CREATE TABLE public.driver_location (
    driver_id uuid NOT NULL,
    latitude numeric(9,6) NOT NULL,
    longitude numeric(9,6) NOT NULL,
    accuracy_m integer,
    recorded_at timestamp with time zone NOT NULL,
    CONSTRAINT driver_location_accuracy_m_check CHECK (((accuracy_m IS NULL) OR (accuracy_m >= 0))),
    CONSTRAINT driver_location_latitude_check CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))),
    CONSTRAINT driver_location_longitude_check CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))
);

CREATE TABLE public.driver_pin (
    driver_id uuid NOT NULL,
    pin_hash bytea,
    pin_salt bytea,
    changed_at timestamp with time zone,
    failed_count integer DEFAULT 0 NOT NULL,
    locked_at timestamp with time zone,
    locked_phone_id uuid,
    CONSTRAINT driver_pin_failed_ck CHECK ((failed_count >= 0)),
    CONSTRAINT driver_pin_hash_ck CHECK (((pin_hash IS NULL) = (pin_salt IS NULL)))
);

CREATE TABLE public.email_delivery_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    address public.citext NOT NULL,
    raw_address text NOT NULL,
    event_type text NOT NULL,
    sub_type text,
    reason text,
    message_id text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    template_id text,
    CONSTRAINT email_delivery_event_event_type_check CHECK ((event_type = ANY (ARRAY['bounce'::text, 'complaint'::text, 'delivery'::text, 'reject'::text, 'delivery_delay'::text])))
);

CREATE TABLE public.email_delivery_status (
    address public.citext NOT NULL,
    raw_address text NOT NULL,
    state text DEFAULT 'reachable'::text NOT NULL,
    reason text,
    diagnostic text,
    last_event_at timestamp with time zone NOT NULL,
    last_message_id text,
    bounce_count integer DEFAULT 0 NOT NULL,
    complaint_count integer DEFAULT 0 NOT NULL,
    repaired_at timestamp with time zone,
    repaired_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_delivery_status_state_check CHECK ((state = ANY (ARRAY['reachable'::text, 'soft_failing'::text, 'undeliverable'::text, 'complained'::text])))
);

CREATE TABLE public.erased_barred_fingerprint (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    digest bytea NOT NULL,
    erased_at date NOT NULL,
    CONSTRAINT erased_barred_fingerprint_kind_check CHECK ((kind = ANY (ARRAY['email'::text, 'phone'::text])))
);

CREATE TABLE public.feedback_note (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    submission_id uuid NOT NULL,
    body text NOT NULL,
    staff_sub text NOT NULL,
    staff_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feedback_note_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 2000)))
);

CREATE TABLE public.feedback_reply (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    submission_id uuid NOT NULL,
    body text NOT NULL,
    staff_sub text NOT NULL,
    staff_name text,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feedback_reply_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 5000)))
);

CREATE TABLE public.feedback_submission (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    reference_code text NOT NULL,
    category text NOT NULL,
    message text NOT NULL,
    rating smallint,
    submitter_name text,
    submitter_email public.citext,
    email_verified boolean DEFAULT false NOT NULL,
    customer_id uuid,
    source text DEFAULT 'general'::text NOT NULL,
    platform text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    source_key text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feedback_submission_category_check CHECK ((category = ANY (ARRAY['bug'::text, 'suggestion'::text, 'complaint'::text, 'compliment'::text, 'other'::text]))),
    CONSTRAINT feedback_submission_message_check CHECK (((char_length(btrim(message)) >= 1) AND (char_length(btrim(message)) <= 5000))),
    CONSTRAINT feedback_submission_platform_check CHECK ((platform = ANY (ARRAY['web'::text, 'ios'::text, 'android'::text]))),
    CONSTRAINT feedback_submission_rating_check CHECK (((rating >= 1) AND (rating <= 5))),
    CONSTRAINT feedback_submission_source_check CHECK ((source = ANY (ARRAY['checkout'::text, 'general'::text, 'other'::text]))),
    CONSTRAINT feedback_submission_status_check CHECK ((status = ANY (ARRAY['new'::text, 'in_review'::text, 'replied'::text, 'resolved'::text, 'archived'::text, 'spam'::text])))
);

CREATE TABLE public.fulfillment_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_fulfillment_id uuid NOT NULL,
    actor_staff_id uuid,
    event_type text NOT NULL,
    from_status text,
    to_status text,
    order_item_id uuid,
    quantity integer,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    detail text,
    CONSTRAINT fulfillment_event_event_type_check CHECK ((event_type = ANY (ARRAY['state_changed'::text, 'item_gathered'::text, 'note_added'::text, 'tags_changed'::text, 'cant_supply'::text, 'courier_sent'::text, 'tracking_changed'::text, 'bag_returned'::text, 'bag_missing'::text, 'picked_up'::text])))
);

CREATE TABLE public.fulfillment_item (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_fulfillment_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    ordered_quantity integer NOT NULL,
    gathered_quantity integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    pick_note text,
    CONSTRAINT fulfillment_item_accounted_ck CHECK ((gathered_quantity <= ordered_quantity)),
    CONSTRAINT fulfillment_item_gathered_quantity_check CHECK ((gathered_quantity >= 0)),
    CONSTRAINT fulfillment_item_ordered_quantity_check CHECK ((ordered_quantity >= 1)),
    CONSTRAINT fulfillment_item_pick_note_check CHECK (((pick_note IS NULL) OR ((btrim(pick_note) <> ''::text) AND (char_length(pick_note) <= 500))))
);

CREATE TABLE public.fulfillment_note (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_fulfillment_id uuid NOT NULL,
    body text NOT NULL,
    author_staff_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fulfillment_note_body_check CHECK (((btrim(body) <> ''::text) AND (char_length(body) <= 2000)))
);

CREATE TABLE public.fulfillment_tag (
    shop_fulfillment_id uuid NOT NULL,
    tag text NOT NULL,
    created_by_staff_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fulfillment_tag_tag_check CHECK (((btrim(tag) <> ''::text) AND (char_length(tag) <= 32)))
);

CREATE TABLE public.housekeeping_run (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    job text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone NOT NULL,
    outcome text NOT NULL,
    counts jsonb DEFAULT '{}'::jsonb NOT NULL,
    problem text,
    CONSTRAINT housekeeping_run_counts_ck CHECK ((jsonb_typeof(counts) = 'object'::text)),
    CONSTRAINT housekeeping_run_job_check CHECK ((job = ANY (ARRAY['unpaid_orders'::text, 'account_erasure'::text, 'phone_registrations'::text]))),
    CONSTRAINT housekeeping_run_outcome_check CHECK ((outcome = ANY (ARRAY['ok'::text, 'partial'::text, 'failed'::text]))),
    CONSTRAINT housekeeping_run_problem_ck CHECK (((outcome = 'ok'::text) = (problem IS NULL))),
    CONSTRAINT housekeeping_run_times_ck CHECK ((finished_at >= started_at))
);

CREATE TABLE public.housekeeping_settings (
    id integer DEFAULT 1 NOT NULL,
    abandon_after_min integer DEFAULT 1440 NOT NULL,
    updated_by text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT housekeeping_settings_abandon_check CHECK (((abandon_after_min >= 60) AND (abandon_after_min <= 10080))),
    CONSTRAINT housekeeping_settings_id_check CHECK ((id = 1))
);

CREATE TABLE public.housekeeping_settings_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    field text NOT NULL,
    old_value text NOT NULL,
    new_value text NOT NULL,
    changed_by text NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.insights_dirty (
    shop_id uuid NOT NULL,
    bucket_start timestamp with time zone NOT NULL,
    marked_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.insights_state (
    shop_id uuid NOT NULL,
    timezone text NOT NULL,
    computed_at timestamp with time zone NOT NULL
);

CREATE TABLE public.label_print (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    parcel_id uuid NOT NULL,
    shop_staff_id uuid,
    layout text NOT NULL,
    path text NOT NULL,
    change_id uuid NOT NULL,
    printed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT label_print_layout_check CHECK ((layout = ANY (ARRAY['a6'::text, 'a4x4'::text, 'roll62'::text]))),
    CONSTRAINT label_print_path_check CHECK ((path = ANY (ARRAY['browser'::text, 'zpl'::text])))
);

CREATE TABLE public.label_read (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_read_id uuid NOT NULL,
    actor_kind text NOT NULL,
    driver_id uuid,
    shop_staff_id uuid,
    admin_sub text,
    surface text NOT NULL,
    step text NOT NULL,
    raw text NOT NULL,
    read_method text NOT NULL,
    client_outcome text,
    server_outcome text NOT NULL,
    parcel_id uuid,
    route_id uuid,
    device_id text,
    app_version text,
    device_at timestamp with time zone,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT label_read_actor_check CHECK ((((actor_kind = 'driver'::text) AND (driver_id IS NOT NULL)) OR ((actor_kind = 'shop_staff'::text) AND (shop_staff_id IS NOT NULL)) OR ((actor_kind = 'admin_staff'::text) AND (admin_sub IS NOT NULL)))),
    CONSTRAINT label_read_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['driver'::text, 'shop_staff'::text, 'admin_staff'::text]))),
    CONSTRAINT label_read_app_version_check CHECK (((app_version IS NULL) OR (length(app_version) <= 32))),
    CONSTRAINT label_read_device_id_check CHECK (((device_id IS NULL) OR (length(device_id) <= 64))),
    CONSTRAINT label_read_outcome_check CHECK (((server_outcome = ANY (ARRAY['accepted'::text, 'already_counted'::text, 'belongs_elsewhere'::text, 'not_on_this_work'::text, 'voided'::text, 'cancelled'::text, 'not_a_label'::text, 'not_found'::text])) AND ((client_outcome IS NULL) OR (client_outcome = ANY (ARRAY['accepted'::text, 'already_counted'::text, 'belongs_elsewhere'::text, 'not_on_this_work'::text, 'voided'::text, 'cancelled'::text, 'not_a_label'::text, 'not_found'::text]))))),
    CONSTRAINT label_read_raw_check CHECK (((length(raw) >= 1) AND (length(raw) <= 64))),
    CONSTRAINT label_read_read_method_check CHECK ((read_method = ANY (ARRAY['scan'::text, 'typed'::text]))),
    CONSTRAINT label_read_step_check CHECK ((step = ANY (ARRAY['pack'::text, 'pickup'::text, 'deliver'::text, 'return'::text, 'lookup'::text]))),
    CONSTRAINT label_read_surface_check CHECK ((surface = ANY (ARRAY['driver_app'::text, 'shop_web'::text, 'back_office'::text])))
);

CREATE TABLE public.locality (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    state text NOT NULL,
    postcode text NOT NULL,
    latitude numeric(9,6),
    longitude numeric(9,6),
    address_count integer DEFAULT 0 NOT NULL,
    CONSTRAINT locality_address_count_check CHECK ((address_count >= 0)),
    CONSTRAINT locality_postcode_check CHECK ((postcode ~ '^[0-9]{4}$'::text)),
    CONSTRAINT locality_state_check CHECK ((state = ANY (ARRAY['ACT'::text, 'NSW'::text, 'NT'::text, 'QLD'::text, 'SA'::text, 'TAS'::text, 'VIC'::text, 'WA'::text])))
);

CREATE VIEW public.marketing_consent_current AS
 SELECT DISTINCT ON (customer_id, category) customer_id,
    category,
    granted,
    surface,
    via,
    wording_version,
    created_at
   FROM public.customer_marketing_consent
  WHERE (channel = 'notifications'::text)
  ORDER BY customer_id, category, created_at DESC, id DESC;

CREATE TABLE public.media_rendition (
    storage_key text NOT NULL,
    status text NOT NULL,
    widths integer[] DEFAULT '{}'::integer[] NOT NULL,
    source_width integer,
    source_height integer,
    failure text,
    rendered_at timestamp with time zone DEFAULT now() NOT NULL,
    email_copy boolean DEFAULT false NOT NULL,
    CONSTRAINT media_rendition_email_copy_ck CHECK (((status = 'ready'::text) OR (NOT email_copy))),
    CONSTRAINT media_rendition_failed_empty_ck CHECK (((status = 'ready'::text) OR (cardinality(widths) = 0))),
    CONSTRAINT media_rendition_failure_ck CHECK ((((status = 'failed'::text) AND (failure = ANY (ARRAY['unsupported'::text, 'corrupt'::text, 'too_large'::text]))) OR ((status = 'ready'::text) AND (failure IS NULL)))),
    CONSTRAINT media_rendition_key_ck CHECK (((storage_key ~~ 'products/%'::text) OR (storage_key ~~ 'promotions/%'::text))),
    CONSTRAINT media_rendition_status_ck CHECK ((status = ANY (ARRAY['ready'::text, 'failed'::text]))),
    CONSTRAINT media_rendition_widths_ck CHECK (((1 <= ALL (widths)) AND (1280 >= ALL (widths)) AND (array_position(widths, NULL::integer) IS NULL)))
);

CREATE TABLE public.message (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    picture_key text,
    push boolean DEFAULT true NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    send_at timestamp with time zone,
    ends_at timestamp with time zone,
    sent_at timestamp with time zone,
    cursor_audience text,
    cursor_sub text,
    not_sent_reason text,
    withdrawn_at timestamp with time zone,
    withdraw_announced_at timestamp with time zone,
    duplicated_from uuid,
    version integer DEFAULT 1 NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    email boolean DEFAULT false NOT NULL,
    name_fallback text DEFAULT 'there'::text NOT NULL,
    automation_id uuid,
    CONSTRAINT message_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 500))),
    CONSTRAINT message_cursor_audience_check CHECK (((cursor_audience IS NULL) OR (cursor_audience = ANY (ARRAY['customer'::text, 'driver'::text, 'shop'::text])))),
    CONSTRAINT message_direct_push_ck CHECK (((kind <> 'direct'::text) OR push)),
    CONSTRAINT message_ends_check CHECK (((ends_at IS NULL) OR (send_at IS NULL) OR (ends_at > send_at))),
    CONSTRAINT message_fallback_check CHECK ((((char_length(name_fallback) >= 1) AND (char_length(name_fallback) <= 20)) AND (name_fallback !~ '[{}]'::text))),
    CONSTRAINT message_kind_check CHECK ((kind = ANY (ARRAY['announcement'::text, 'important'::text, 'offer'::text, 'news'::text, 'direct'::text]))),
    CONSTRAINT message_not_sent_reason_check CHECK (((not_sent_reason IS NULL) OR (not_sent_reason = 'too_many_recipients'::text))),
    CONSTRAINT message_picture_check CHECK (((picture_key IS NULL) OR (picture_key ~~ 'promotions/messages-%'::text))),
    CONSTRAINT message_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'scheduled'::text, 'sending'::text, 'sent'::text, 'stopped'::text, 'cancelled'::text, 'withdrawn'::text, 'not_sent'::text]))),
    CONSTRAINT message_status_fields_ck CHECK ((((status <> 'scheduled'::text) OR (send_at IS NOT NULL)) AND ((status = 'withdrawn'::text) = (withdrawn_at IS NOT NULL)) AND ((status = 'not_sent'::text) = (not_sent_reason IS NOT NULL)))),
    CONSTRAINT message_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 60))),
    CONSTRAINT message_title_name_check CHECK ((title !~~* '%{first name%'::text)),
    CONSTRAINT message_version_check CHECK ((version >= 1))
);

CREATE TABLE public.message_audience (
    message_id uuid NOT NULL,
    audience text NOT NULL,
    filter jsonb DEFAULT '{}'::jsonb NOT NULL,
    destination jsonb NOT NULL,
    matched_count integer DEFAULT 0 NOT NULL,
    report jsonb,
    report_frozen_at timestamp with time zone,
    CONSTRAINT message_audience_audience_check CHECK ((audience = ANY (ARRAY['customer'::text, 'driver'::text, 'shop'::text]))),
    CONSTRAINT message_audience_destination_check CHECK (((jsonb_typeof(destination) = 'object'::text) AND (destination ? 'kind'::text))),
    CONSTRAINT message_audience_filter_check CHECK ((jsonb_typeof(filter) = 'object'::text)),
    CONSTRAINT message_audience_frozen_check CHECK (((report IS NULL) = (report_frozen_at IS NULL))),
    CONSTRAINT message_audience_matched_check CHECK ((matched_count >= 0))
);

CREATE TABLE public.message_automation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    audience text NOT NULL,
    filter jsonb DEFAULT '{}'::jsonb NOT NULL,
    destination jsonb NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    picture_key text,
    push boolean DEFAULT true NOT NULL,
    email boolean DEFAULT false NOT NULL,
    name_fallback text DEFAULT 'there'::text NOT NULL,
    mode text NOT NULL,
    trigger_kind text,
    trigger_value integer,
    repeat_every text,
    repeat_days integer[],
    repeat_date integer,
    repeat_time time without time zone,
    starts_on date,
    ends_on date,
    status text DEFAULT 'active'::text NOT NULL,
    next_run_at timestamp with time zone,
    activated_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT message_automation_audience_check CHECK ((audience = ANY (ARRAY['customer'::text, 'driver'::text, 'shop'::text]))),
    CONSTRAINT message_automation_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 500))),
    CONSTRAINT message_automation_destination_check CHECK (((jsonb_typeof(destination) = 'object'::text) AND (destination ? 'kind'::text))),
    CONSTRAINT message_automation_email_check CHECK (((NOT email) OR (audience = 'customer'::text))),
    CONSTRAINT message_automation_fallback_check CHECK ((((char_length(name_fallback) >= 1) AND (char_length(name_fallback) <= 20)) AND (name_fallback !~ '[{}]'::text))),
    CONSTRAINT message_automation_filter_check CHECK ((jsonb_typeof(filter) = 'object'::text)),
    CONSTRAINT message_automation_kind_check CHECK ((kind = ANY (ARRAY['announcement'::text, 'important'::text, 'offer'::text, 'news'::text]))),
    CONSTRAINT message_automation_mode_check CHECK ((mode = ANY (ARRAY['trigger'::text, 'repeat'::text]))),
    CONSTRAINT message_automation_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 80))),
    CONSTRAINT message_automation_next_run_ck CHECK (((status = 'active'::text) OR (next_run_at IS NULL))),
    CONSTRAINT message_automation_picture_check CHECK (((picture_key IS NULL) OR (picture_key ~~ 'promotions/messages-%'::text))),
    CONSTRAINT message_automation_repeat_ck CHECK ((((mode = 'repeat'::text) = ((repeat_every IS NOT NULL) AND (repeat_time IS NOT NULL) AND (starts_on IS NOT NULL))) AND ((repeat_every IS NULL) OR (repeat_every = ANY (ARRAY['day'::text, 'week'::text, 'month'::text]))) AND ((repeat_every IS DISTINCT FROM 'week'::text) OR ((repeat_days IS NOT NULL) AND ((cardinality(repeat_days) >= 1) AND (cardinality(repeat_days) <= 7)) AND (repeat_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]))) AND ((repeat_every IS DISTINCT FROM 'month'::text) OR ((repeat_date >= 1) AND (repeat_date <= 28))) AND ((ends_on IS NULL) OR ((starts_on IS NOT NULL) AND (ends_on >= starts_on))))),
    CONSTRAINT message_automation_status_check CHECK ((status = ANY (ARRAY['active'::text, 'paused'::text, 'finished'::text]))),
    CONSTRAINT message_automation_title_check CHECK ((((char_length(title) >= 1) AND (char_length(title) <= 60)) AND (title !~~* '%{first name%'::text))),
    CONSTRAINT message_automation_trigger_ck CHECK ((((mode = 'trigger'::text) = ((trigger_kind IS NOT NULL) AND (trigger_value IS NOT NULL))) AND ((trigger_kind IS NULL) OR ((audience = 'customer'::text) AND (kind = ANY (ARRAY['offer'::text, 'news'::text])) AND (((trigger_kind = 'not_ordered_days'::text) AND ((trigger_value >= 7) AND (trigger_value <= 365))) OR ((trigger_kind = 'cart_left_hours'::text) AND ((trigger_value >= 1) AND (trigger_value <= 72)))))))),
    CONSTRAINT message_automation_version_check CHECK ((version >= 1))
);

CREATE TABLE public.message_automation_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    automation_id uuid NOT NULL,
    kind text NOT NULL,
    actor_sub text NOT NULL,
    facts jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT message_automation_event_facts_check CHECK ((jsonb_typeof(facts) = 'object'::text)),
    CONSTRAINT message_automation_event_kind_check CHECK ((kind = ANY (ARRAY['created'::text, 'edited'::text, 'paused'::text, 'resumed'::text, 'ended'::text, 'finished'::text])))
);

CREATE TABLE public.message_automation_recipient (
    automation_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    occurrence_key text NOT NULL,
    run_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.message_automation_run (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    automation_id uuid NOT NULL,
    ran_at timestamp with time zone DEFAULT now() NOT NULL,
    matched integer DEFAULT 0 NOT NULL,
    message_id uuid,
    outcome text NOT NULL,
    CONSTRAINT message_automation_run_matched_check CHECK ((matched >= 0)),
    CONSTRAINT message_automation_run_message_ck CHECK (((outcome = 'sent_to_message'::text) = (message_id IS NOT NULL))),
    CONSTRAINT message_automation_run_outcome_check CHECK ((outcome = ANY (ARRAY['sent_to_message'::text, 'nobody'::text, 'waited'::text])))
);

CREATE TABLE public.message_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id uuid NOT NULL,
    event text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    actor text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT message_event_detail_check CHECK ((jsonb_typeof(detail) = 'object'::text)),
    CONSTRAINT message_event_event_check CHECK ((event = ANY (ARRAY['created'::text, 'duplicated'::text, 'edited'::text, 'test_sent'::text, 'scheduled'::text, 'sending'::text, 'sent'::text, 'stopped'::text, 'cancelled'::text, 'withdrawn'::text, 'not_sent'::text])))
);

CREATE TABLE public.newsletter_subscriber (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email public.citext NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    confirm_token_hash text,
    confirm_sent_at timestamp with time zone,
    confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT newsletter_subscriber_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'unsubscribed'::text])))
);

CREATE TABLE public.notification (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    recipient_sub text NOT NULL,
    audience text NOT NULL,
    type text NOT NULL,
    category text NOT NULL,
    importance text DEFAULT 'normal'::text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    entity_id text,
    destination jsonb NOT NULL,
    source text DEFAULT 'system'::text NOT NULL,
    seen_at timestamp with time zone,
    read_at timestamp with time zone,
    archived_at timestamp with time zone,
    expires_at timestamp with time zone,
    dedupe_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    pinned_until timestamp with time zone,
    message_id uuid,
    image_url text,
    CONSTRAINT notification_audience_check CHECK ((audience = ANY (ARRAY['customer'::text, 'driver'::text, 'shop'::text]))),
    CONSTRAINT notification_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 500))),
    CONSTRAINT notification_category_check CHECK ((category = ANY (ARRAY['orders'::text, 'points'::text, 'work'::text, 'stock'::text, 'products'::text, 'offers'::text, 'news'::text, 'important'::text, 'support'::text, 'announcements'::text]))),
    CONSTRAINT notification_destination_check CHECK (((jsonb_typeof(destination) = 'object'::text) AND (destination ? 'kind'::text))),
    CONSTRAINT notification_image_message_ck CHECK (((image_url IS NULL) OR (source <> 'system'::text))),
    CONSTRAINT notification_importance_check CHECK ((importance = ANY (ARRAY['normal'::text, 'important'::text]))),
    CONSTRAINT notification_message_type_ck CHECK (((type = ANY (ARRAY['customer_message'::text, 'driver_message'::text, 'shop_message'::text])) = (source <> 'system'::text))),
    CONSTRAINT notification_pinned_important_ck CHECK (((pinned_until IS NULL) OR (importance = 'important'::text))),
    CONSTRAINT notification_read_seen_ck CHECK (((read_at IS NULL) OR (seen_at IS NOT NULL))),
    CONSTRAINT notification_source_check CHECK ((source = ANY (ARRAY['system'::text, 'campaign'::text, 'direct'::text]))),
    CONSTRAINT notification_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 120))),
    CONSTRAINT notification_type_check CHECK ((type = ANY (ARRAY['order_paid'::text, 'order_ready'::text, 'order_out_for_delivery'::text, 'order_delivered'::text, 'shop_new_order'::text, 'shop_awaiting_pick'::text, 'shop_out_of_stock'::text, 'shop_low_stock'::text, 'shop_product_approved'::text, 'shop_product_sent_back'::text, 'points_credited'::text, 'points_expiring'::text, 'order_delivery_changed'::text, 'shop_product_held'::text, 'shop_product_released'::text, 'shop_product_added_by_effy'::text, 'shop_products_imported'::text, 'customer_message'::text, 'driver_message'::text, 'shop_message'::text, 'vehicle_cleared'::text, 'vehicle_changed'::text, 'duty_ended'::text, 'driver_test'::text, 'order_refunded'::text, 'order_cancelled'::text, 'order_delivery_failed'::text, 'order_running_late'::text, 'driver_pin_set'::text, 'driver_pin_changed'::text, 'driver_pin_cleared'::text, 'order_not_supplied'::text, 'order_sent_by_courier'::text, 'shop_order_cancelled'::text, 'route_assigned'::text, 'route_changed'::text, 'route_withdrawn'::text, 'driver_routes_today'::text, 'order_not_delivered'::text, 'shop_bag_missing'::text])))
);

CREATE TABLE public.notification_badge_correction (
    recipient_sub text NOT NULL,
    audience text NOT NULL,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notification_badge_correction_audience_check CHECK ((audience = ANY (ARRAY['customer'::text, 'driver'::text])))
);

CREATE TABLE public.notification_badge_sweep (
    id smallint NOT NULL,
    swept_to timestamp with time zone NOT NULL,
    CONSTRAINT notification_badge_sweep_one_row CHECK ((id = 1))
);

CREATE TABLE public.notification_delivery (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    notification_id uuid NOT NULL,
    channel text NOT NULL,
    recipient_email text,
    status text DEFAULT 'pending'::text NOT NULL,
    priority smallint DEFAULT 0 NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    not_before timestamp with time zone,
    CONSTRAINT notification_delivery_channel_check CHECK ((channel = ANY (ARRAY['push'::text, 'email'::text]))),
    CONSTRAINT notification_delivery_email_addressed CHECK (((channel <> 'email'::text) OR (recipient_email IS NOT NULL))),
    CONSTRAINT notification_delivery_not_before_ck CHECK (((not_before IS NULL) OR (channel = ANY (ARRAY['push'::text, 'email'::text])))),
    CONSTRAINT notification_delivery_priority_check CHECK ((priority = ANY (ARRAY[0, 1]))),
    CONSTRAINT notification_delivery_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'no_device'::text, 'muted'::text, 'failed'::text, 'expired'::text, 'skipped'::text, 'capped'::text])))
);

CREATE TABLE public.notification_settings (
    id smallint DEFAULT 1 NOT NULL,
    promo_push_per_day integer DEFAULT 1 NOT NULL,
    promo_push_per_week integer DEFAULT 3 NOT NULL,
    updated_by text DEFAULT 'migration'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    max_recipients_per_message integer DEFAULT 20000 NOT NULL,
    CONSTRAINT notification_settings_day_check CHECK (((promo_push_per_day >= 0) AND (promo_push_per_day <= 20))),
    CONSTRAINT notification_settings_id_check CHECK ((id = 1)),
    CONSTRAINT notification_settings_max_recipients_check CHECK (((max_recipients_per_message >= 1) AND (max_recipients_per_message <= 200000))),
    CONSTRAINT notification_settings_week_check CHECK (((promo_push_per_week >= promo_push_per_day) AND (promo_push_per_week <= 100)))
);

CREATE TABLE public.notification_settings_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    field text NOT NULL,
    old_value text NOT NULL,
    new_value text NOT NULL,
    changed_by text NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."order" (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    order_number text NOT NULL,
    status text DEFAULT 'pending_payment'::text NOT NULL,
    currency character(3) DEFAULT 'AUD'::bpchar NOT NULL,
    item_subtotal_amount numeric(12,2) NOT NULL,
    grand_total_amount numeric(12,2) NOT NULL,
    delivery_address jsonb NOT NULL,
    placed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    billing_address jsonb,
    discount_amount numeric(12,2) DEFAULT 0 NOT NULL,
    promo_code text,
    delivery_fee_amount numeric(12,2),
    delivery_handover text,
    delivery_note text,
    points_used integer DEFAULT 0 NOT NULL,
    points_cents_per_point integer,
    points_value_amount numeric(12,2) DEFAULT 0 NOT NULL,
    points_shortfall_amount numeric(12,2) DEFAULT 0 NOT NULL,
    delivery_fee_breakdown jsonb,
    delivery_type text,
    courier_estimate text,
    delivery_discount_amount numeric(12,2) DEFAULT 0 NOT NULL,
    review text,
    delivery_date date,
    delivery_choice text,
    could_not_deliver_at timestamp with time zone,
    CONSTRAINT order_courier_estimate_ck CHECK (((NOT (delivery_type IS DISTINCT FROM 'courier'::text)) = (courier_estimate IS NOT NULL))),
    CONSTRAINT order_courier_no_day_ck CHECK (((delivery_type IS DISTINCT FROM 'courier'::text) OR (delivery_date IS NULL))),
    CONSTRAINT order_delivery_choice_ck CHECK ((((delivery_choice IS NULL) OR (delivery_choice = ANY (ARRAY['next'::text, 'chosen'::text]))) AND ((delivery_date IS NULL) = (delivery_choice IS NULL)))),
    CONSTRAINT order_delivery_discount_amount_check CHECK ((delivery_discount_amount >= (0)::numeric)),
    CONSTRAINT order_delivery_fee_amount_check CHECK ((delivery_fee_amount >= (0)::numeric)),
    CONSTRAINT order_delivery_handover_check CHECK (((delivery_handover IS NULL) OR (delivery_handover = ANY (ARRAY['leave_at_door'::text, 'meet_at_door'::text])))),
    CONSTRAINT order_delivery_note_check CHECK (((delivery_note IS NULL) OR ((char_length(delivery_note) <= 250) AND (btrim(delivery_note) <> ''::text)))),
    CONSTRAINT order_delivery_type_ck CHECK ((delivery_type = ANY (ARRAY['effy'::text, 'courier'::text]))),
    CONSTRAINT order_discount_amount_check CHECK ((discount_amount >= (0)::numeric)),
    CONSTRAINT order_grand_total_amount_check CHECK ((grand_total_amount >= (0)::numeric)),
    CONSTRAINT order_item_subtotal_amount_check CHECK ((item_subtotal_amount >= (0)::numeric)),
    CONSTRAINT order_paid_delivery_type_ck CHECK (((status <> 'paid'::text) OR (delivery_type IS NOT NULL))),
    CONSTRAINT order_paid_effy_day_ck CHECK (((NOT ((status = 'paid'::text) AND (delivery_type = 'effy'::text))) OR (delivery_date IS NOT NULL))),
    CONSTRAINT order_points_cents_per_point_check CHECK ((points_cents_per_point > 0)),
    CONSTRAINT order_points_shortfall_amount_check CHECK ((points_shortfall_amount >= (0)::numeric)),
    CONSTRAINT order_points_used_check CHECK ((points_used >= 0)),
    CONSTRAINT order_points_value_amount_check CHECK ((points_value_amount >= (0)::numeric)),
    CONSTRAINT order_review_ck CHECK ((review = ANY (ARRAY['order'::text, 'history'::text, 'demo_work'::text]))),
    CONSTRAINT order_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'paid'::text, 'failed'::text, 'canceled'::text, 'abandoned'::text])))
);

CREATE TABLE public.order_business_identity (
    order_id uuid NOT NULL,
    business_name text,
    abn text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_business_identity_abn_check CHECK (((abn IS NULL) OR (abn ~ '^[0-9]{11}$'::text))),
    CONSTRAINT order_business_identity_business_name_check CHECK (((business_name IS NULL) OR ((length(btrim(business_name)) >= 2) AND (length(btrim(business_name)) <= 200))))
);

CREATE TABLE public.order_delivery_day_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    from_date date NOT NULL,
    to_date date NOT NULL,
    actor_kind text NOT NULL,
    actor_sub text,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_delivery_day_change_actor_ck CHECK ((((actor_kind = 'staff'::text) AND (actor_sub IS NOT NULL) AND (reason IS NOT NULL) AND (btrim(reason) <> ''::text) AND (char_length(reason) <= 500)) OR ((actor_kind = ANY (ARRAY['checkout'::text, 'retry'::text])) AND (actor_sub IS NULL) AND (reason IS NULL)))),
    CONSTRAINT order_delivery_day_change_moves_ck CHECK ((from_date <> to_date))
);

CREATE TABLE public.order_delivery_details_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    actor_sub text NOT NULL,
    reason text NOT NULL,
    before jsonb NOT NULL,
    after jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_delivery_details_change_reason_ck CHECK (((btrim(reason) <> ''::text) AND (char_length(reason) <= 500)))
);

CREATE TABLE public.order_item (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    product_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    product_name text NOT NULL,
    unit_price_amount numeric(12,2) NOT NULL,
    quantity integer NOT NULL,
    line_subtotal_amount numeric(12,2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    storage_class text DEFAULT 'ambient'::text NOT NULL,
    shop_unit_price_amount numeric(12,2) NOT NULL,
    shop_line_subtotal_amount numeric(12,2) NOT NULL,
    discount_amount numeric(12,2) DEFAULT 0 NOT NULL,
    gst_status text,
    variant_id uuid NOT NULL,
    variant_label text,
    sku text,
    gtin text,
    variant_code text,
    to_buy_quantity integer,
    CONSTRAINT order_item_check CHECK (((discount_amount >= (0)::numeric) AND (discount_amount <= (unit_price_amount * (quantity)::numeric)))),
    CONSTRAINT order_item_gst_status_check CHECK (((gst_status IS NULL) OR (gst_status = ANY (ARRAY['taxable'::text, 'gst_free'::text])))),
    CONSTRAINT order_item_line_subtotal_amount_check CHECK ((line_subtotal_amount >= (0)::numeric)),
    CONSTRAINT order_item_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT order_item_shop_line_subtotal_amount_check CHECK (((shop_line_subtotal_amount IS NULL) OR (shop_line_subtotal_amount >= (0)::numeric))),
    CONSTRAINT order_item_shop_unit_price_amount_check CHECK (((shop_unit_price_amount IS NULL) OR (shop_unit_price_amount >= (0)::numeric))),
    CONSTRAINT order_item_storage_class_check CHECK ((storage_class = ANY (ARRAY['frozen'::text, 'chilled'::text, 'ambient'::text]))),
    CONSTRAINT order_item_to_buy_ck CHECK (((to_buy_quantity IS NULL) OR ((to_buy_quantity >= 0) AND (to_buy_quantity <= quantity)))),
    CONSTRAINT order_item_unit_price_amount_check CHECK ((unit_price_amount >= (0)::numeric)),
    CONSTRAINT order_item_variant_label_check CHECK (((variant_label IS NULL) OR (variant_label <> ''::text)))
);

CREATE TABLE public.order_policy (
    singleton boolean DEFAULT true NOT NULL,
    minimum_subtotal_amount numeric(12,2) DEFAULT 0 NOT NULL,
    currency character(3) DEFAULT 'AUD'::bpchar NOT NULL,
    max_line_quantity integer DEFAULT 99 NOT NULL,
    max_distinct_items integer DEFAULT 100 NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_policy_max_distinct_items_check CHECK (((max_distinct_items >= 1) AND (max_distinct_items <= 500))),
    CONSTRAINT order_policy_max_line_quantity_check CHECK (((max_line_quantity >= 1) AND (max_line_quantity <= 99))),
    CONSTRAINT order_policy_minimum_subtotal_amount_check CHECK ((minimum_subtotal_amount >= (0)::numeric)),
    CONSTRAINT order_policy_singleton_check CHECK (singleton)
);

CREATE TABLE public.order_promotion (
    order_id uuid NOT NULL,
    promotion_id uuid NOT NULL,
    code_id uuid,
    code_text text,
    name text NOT NULL,
    headline text,
    kind text NOT NULL,
    goods_amount numeric(12,2) DEFAULT 0 NOT NULL,
    delivery_amount numeric(12,2) DEFAULT 0 NOT NULL,
    CONSTRAINT order_promotion_delivery_amount_check CHECK ((delivery_amount >= (0)::numeric)),
    CONSTRAINT order_promotion_goods_amount_check CHECK ((goods_amount >= (0)::numeric)),
    CONSTRAINT order_promotion_kind_check CHECK ((kind = ANY (ARRAY['cart'::text, 'item'::text, 'bxgy'::text, 'delivery'::text])))
);

CREATE TABLE public.package_handover (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_fulfillment_id uuid NOT NULL,
    route_id uuid,
    driver_id uuid,
    step text NOT NULL,
    handover_method text NOT NULL,
    change_id uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    parcel_id uuid NOT NULL,
    actor_kind text NOT NULL,
    shop_staff_id uuid,
    admin_sub text,
    device_at timestamp with time zone,
    CONSTRAINT package_handover_actor_check CHECK ((((actor_kind = 'driver'::text) AND (driver_id IS NOT NULL)) OR ((actor_kind = 'shop_staff'::text) AND (shop_staff_id IS NOT NULL)) OR ((actor_kind = 'admin_staff'::text) AND (admin_sub IS NOT NULL)))),
    CONSTRAINT package_handover_handover_method_check CHECK ((handover_method = ANY (ARRAY['scan'::text, 'typed'::text, 'manual'::text]))),
    CONSTRAINT package_handover_step_check CHECK ((step = ANY (ARRAY['pack'::text, 'pickup'::text, 'courier_handover'::text, 'deliver'::text, 'return'::text])))
);

CREATE TABLE public.package_parcel (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_fulfillment_id uuid NOT NULL,
    parcel_code text NOT NULL,
    seq integer NOT NULL,
    zone text NOT NULL,
    declared boolean DEFAULT false NOT NULL,
    voided_at timestamp with time zone,
    voided_by_staff_id uuid,
    pack_scanned_at timestamp with time zone,
    pack_scanned_by_staff_id uuid,
    numbered_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT package_parcel_code_check CHECK ((parcel_code ~ '^[2-9A-HJKMNP-TV-Z]{6}$'::text)),
    CONSTRAINT package_parcel_first_never_voided CHECK (((seq <> 1) OR (voided_at IS NULL))),
    CONSTRAINT package_parcel_seq_check CHECK (((seq >= 1) AND (seq <= 50))),
    CONSTRAINT package_parcel_zone_check CHECK ((zone = ANY (ARRAY['ambient'::text, 'chilled'::text, 'frozen'::text])))
);

CREATE TABLE public.payment (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    provider text DEFAULT 'stripe'::text NOT NULL,
    stripe_payment_intent_id text,
    amount numeric(12,2) NOT NULL,
    currency character(3) DEFAULT 'AUD'::bpchar NOT NULL,
    status text DEFAULT 'requires_payment'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    method_type text,
    method_brand text,
    method_last4 text,
    CONSTRAINT payment_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT payment_status_check CHECK ((status = ANY (ARRAY['requires_payment'::text, 'requires_action'::text, 'succeeded'::text, 'failed'::text, 'canceled'::text])))
);

CREATE TABLE public.payment_dispute (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider_dispute_id text NOT NULL,
    payment_intent_id text NOT NULL,
    payment_id uuid,
    order_id uuid,
    amount numeric(12,2) NOT NULL,
    currency character(3) NOT NULL,
    reason text NOT NULL,
    status text NOT NULL,
    evidence_due_by timestamp with time zone,
    evidence_submitted boolean DEFAULT false NOT NULL,
    livemode boolean NOT NULL,
    opened_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    last_event_at timestamp with time zone NOT NULL,
    warning_emailed_at timestamp with time zone,
    opened_emailed_at timestamp with time zone,
    reminded_3d_at timestamp with time zone,
    reminded_1d_at timestamp with time zone,
    outcome_emailed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payment_dispute_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT payment_dispute_currency_ck CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT payment_dispute_ended_ck CHECK (((ended_at IS NOT NULL) = (status = ANY (ARRAY['warning_closed'::text, 'won'::text, 'lost'::text, 'prevented'::text])))),
    CONSTRAINT payment_dispute_reason_ck CHECK (((length(reason) >= 1) AND (length(reason) <= 64))),
    CONSTRAINT payment_dispute_status_ck CHECK ((status = ANY (ARRAY['warning_needs_response'::text, 'warning_under_review'::text, 'warning_closed'::text, 'needs_response'::text, 'under_review'::text, 'won'::text, 'lost'::text, 'prevented'::text])))
);

CREATE TABLE public.payment_dispute_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    dispute_id uuid NOT NULL,
    provider_event_id text NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    from_status text,
    to_status text NOT NULL,
    evidence_submitted boolean NOT NULL
);

CREATE TABLE public.payment_dispute_movement (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    dispute_id uuid NOT NULL,
    provider_txn_id text NOT NULL,
    direction text NOT NULL,
    amount numeric(12,2) NOT NULL,
    fee numeric(12,2) NOT NULL,
    currency character(3) NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    CONSTRAINT payment_dispute_movement_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT payment_dispute_movement_direction_check CHECK ((direction = ANY (ARRAY['taken'::text, 'returned'::text]))),
    CONSTRAINT payment_dispute_movement_fee_check CHECK ((fee >= (0)::numeric))
);

CREATE TABLE public.phone_pin_attempt (
    id bigint NOT NULL,
    phone_id uuid NOT NULL,
    driver_id uuid,
    at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.phone_pin_attempt ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.phone_pin_attempt_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.phone_pin_grant (
    id bigint NOT NULL,
    driver_id uuid NOT NULL,
    phone_id uuid NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.phone_pin_grant ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.phone_pin_grant_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.phone_registration_code (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phone_name text NOT NULL,
    code_digest bytea NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    phone_id uuid,
    cancelled_at timestamp with time zone,
    CONSTRAINT phone_registration_code_name_ck CHECK (((phone_name = btrim(phone_name)) AND ((char_length(phone_name) >= 1) AND (char_length(phone_name) <= 40)))),
    CONSTRAINT phone_registration_code_one_end_ck CHECK (((used_at IS NULL) OR (cancelled_at IS NULL))),
    CONSTRAINT phone_registration_code_used_ck CHECK (((used_at IS NULL) = (phone_id IS NULL)))
);

CREATE TABLE public.phone_request_nonce (
    phone_key_digest bytea NOT NULL,
    nonce text NOT NULL,
    seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT phone_request_nonce_ck CHECK (((char_length(nonce) >= 16) AND (char_length(nonce) <= 64)))
);

CREATE TABLE public.phone_session (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    phone_id uuid NOT NULL,
    driver_id uuid NOT NULL,
    method text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    ended_at timestamp with time zone,
    end_reason text,
    CONSTRAINT phone_session_end_ck CHECK (((ended_at IS NULL) = (end_reason IS NULL))),
    CONSTRAINT phone_session_method_ck CHECK ((method = ANY (ARRAY['pin'::text, 'email_code'::text]))),
    CONSTRAINT phone_session_reason_ck CHECK (((end_reason IS NULL) OR (end_reason = ANY (ARRAY['end_shift'::text, 'switch_driver'::text, 'overnight'::text, 'phone_removed'::text, 'driver_suspended'::text, 'pin_tries'::text]))))
);

CREATE TABLE public.points_account (
    customer_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.points_allocation (
    debit_entry_id uuid NOT NULL,
    credit_entry_id uuid NOT NULL,
    points integer NOT NULL,
    CONSTRAINT points_allocation_points_check CHECK ((points > 0))
);

CREATE TABLE public.points_entry (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    kind text NOT NULL,
    points integer NOT NULL,
    reason text NOT NULL,
    note text,
    order_id uuid,
    refund_id uuid,
    author_kind text NOT NULL,
    author_sub text,
    author_flow text,
    dedupe_key text,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT points_entry_author_ck CHECK ((((author_kind = 'system'::text) AND (author_flow IS NOT NULL)) OR ((author_kind = ANY (ARRAY['staff'::text, 'customer'::text])) AND (author_sub IS NOT NULL)))),
    CONSTRAINT points_entry_author_kind_check CHECK ((author_kind = ANY (ARRAY['staff'::text, 'system'::text, 'customer'::text]))),
    CONSTRAINT points_entry_kind_check CHECK ((kind = ANY (ARRAY['staff_credit'::text, 'auto_credit'::text, 'returned'::text, 'staff_debit'::text, 'spent'::text, 'expired'::text, 'forfeited'::text]))),
    CONSTRAINT points_entry_note_ck CHECK (((reason <> 'other'::text) OR ((note IS NOT NULL) AND (btrim(note) <> ''::text)))),
    CONSTRAINT points_entry_reason_check CHECK ((reason = ANY (ARRAY['late_delivery'::text, 'missing_item'::text, 'quality_issue'::text, 'goodwill'::text, 'correction'::text, 'other'::text, 'credited_in_error'::text, 'spent'::text, 'returned'::text, 'expired'::text, 'forfeited'::text, 'review_top_up'::text]))),
    CONSTRAINT points_entry_refund_ck CHECK (((kind = 'returned'::text) = (refund_id IS NOT NULL))),
    CONSTRAINT points_entry_sign_ck CHECK ((((kind = ANY (ARRAY['staff_credit'::text, 'auto_credit'::text, 'returned'::text])) AND (points > 0) AND (expires_at IS NOT NULL)) OR ((kind = ANY (ARRAY['staff_debit'::text, 'spent'::text, 'expired'::text, 'forfeited'::text])) AND (points < 0) AND (expires_at IS NULL))))
);

CREATE TABLE public.points_expiry_notice (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    expiry_date date NOT NULL,
    points integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT points_expiry_notice_points_check CHECK ((points > 0))
);

CREATE TABLE public.points_hold (
    order_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    points integer NOT NULL,
    state text NOT NULL,
    held_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT points_hold_points_check CHECK ((points > 0)),
    CONSTRAINT points_hold_state_check CHECK ((state = ANY (ARRAY['held'::text, 'spent'::text, 'released'::text]))),
    CONSTRAINT points_hold_until_ck CHECK (((state = 'held'::text) = (held_until IS NOT NULL)))
);

CREATE TABLE public.points_settings (
    id smallint DEFAULT 1 NOT NULL,
    cents_per_point integer DEFAULT 1 NOT NULL,
    expiry_months integer DEFAULT 12 NOT NULL,
    csa_credit_limit_points integer DEFAULT 2000 NOT NULL,
    warning_days integer DEFAULT 30 NOT NULL,
    hold_minutes integer DEFAULT 30 NOT NULL,
    updated_by text DEFAULT 'migration'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT points_settings_cents_per_point_check CHECK ((cents_per_point > 0)),
    CONSTRAINT points_settings_csa_credit_limit_points_check CHECK ((csa_credit_limit_points >= 0)),
    CONSTRAINT points_settings_expiry_months_check CHECK (((expiry_months >= 1) AND (expiry_months <= 120))),
    CONSTRAINT points_settings_hold_minutes_check CHECK (((hold_minutes >= 5) AND (hold_minutes <= 240))),
    CONSTRAINT points_settings_id_check CHECK ((id = 1)),
    CONSTRAINT points_settings_warning_days_check CHECK (((warning_days >= 1) AND (warning_days <= 365)))
);

CREATE TABLE public.points_settings_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    field text NOT NULL,
    old_value text NOT NULL,
    new_value text NOT NULL,
    changed_by text NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.product (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_id uuid NOT NULL,
    primary_category_id uuid NOT NULL,
    name text NOT NULL,
    brand text,
    currency character(3) DEFAULT 'AUD'::bpchar NOT NULL,
    short_description text NOT NULL,
    long_description text,
    status text DEFAULT 'draft'::text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    margin_kind text,
    margin_value numeric(12,4),
    approved_at timestamp with time zone,
    review_state text DEFAULT 'none'::text NOT NULL,
    review_reason text,
    submitted_at timestamp with time zone,
    gst_status text NOT NULL,
    unit_basis text,
    list_price_amount numeric(12,2),
    list_compare_at_amount numeric(12,2),
    price_varies boolean DEFAULT false NOT NULL,
    storage text NOT NULL,
    age_restricted boolean NOT NULL,
    held_at timestamp with time zone,
    held_by text,
    held_reason text,
    held_prior_status text,
    content_owner text DEFAULT 'shop'::text NOT NULL,
    created_via text DEFAULT 'shop'::text NOT NULL,
    import_id uuid,
    CONSTRAINT product_active_requires_approval_check CHECK (((status <> 'active'::text) OR (approved_at IS NOT NULL))),
    CONSTRAINT product_content_owner_ck CHECK ((content_owner = ANY (ARRAY['shop'::text, 'effy'::text]))),
    CONSTRAINT product_created_via_ck CHECK ((created_via = ANY (ARRAY['shop'::text, 'effy'::text, 'import'::text]))),
    CONSTRAINT product_effy_owned_draft_ck CHECK (((content_owner = 'shop'::text) OR ((approved_at IS NULL) AND (review_state = 'none'::text) AND (margin_kind IS NOT NULL)))),
    CONSTRAINT product_gst_status_check CHECK (((gst_status IS NULL) OR (gst_status = ANY (ARRAY['taxable'::text, 'gst_free'::text])))),
    CONSTRAINT product_held_not_active_ck CHECK (((held_at IS NULL) OR (status <> 'active'::text))),
    CONSTRAINT product_held_not_archived_ck CHECK (((held_at IS NULL) OR (status <> 'archived'::text))),
    CONSTRAINT product_held_prior_status_ck CHECK (((held_prior_status IS NULL) OR (held_prior_status = ANY (ARRAY['draft'::text, 'active'::text, 'unavailable'::text])))),
    CONSTRAINT product_held_reason_ck CHECK (((held_reason IS NULL) OR ((char_length(btrim(held_reason)) >= 1) AND (char_length(btrim(held_reason)) <= 500)))),
    CONSTRAINT product_hold_shape_ck CHECK ((((held_at IS NULL) = (held_by IS NULL)) AND ((held_at IS NULL) = (held_reason IS NULL)) AND ((held_at IS NULL) = (held_prior_status IS NULL)))),
    CONSTRAINT product_import_origin_ck CHECK (((created_via = 'import'::text) = (import_id IS NOT NULL))),
    CONSTRAINT product_in_review_has_submitted_at_check CHECK (((review_state <> 'in_review'::text) OR (submitted_at IS NOT NULL))),
    CONSTRAINT product_list_compare_at_amount_check CHECK (((list_compare_at_amount IS NULL) OR (list_compare_at_amount >= (0)::numeric))),
    CONSTRAINT product_list_price_amount_check CHECK (((list_price_amount IS NULL) OR (list_price_amount >= (0)::numeric))),
    CONSTRAINT product_margin_kind_check CHECK (((margin_kind IS NULL) OR (margin_kind = ANY (ARRAY['percent'::text, 'amount'::text])))),
    CONSTRAINT product_margin_pair_check CHECK (((margin_kind IS NULL) = (margin_value IS NULL))),
    CONSTRAINT product_margin_value_check CHECK (((margin_value IS NULL) OR (margin_value >= (0)::numeric))),
    CONSTRAINT product_review_state_check CHECK ((review_state = ANY (ARRAY['none'::text, 'in_review'::text, 'sent_back'::text]))),
    CONSTRAINT product_review_state_only_before_approval_check CHECK (((review_state = 'none'::text) OR (approved_at IS NULL))),
    CONSTRAINT product_sent_back_has_reason_check CHECK (((review_state <> 'sent_back'::text) OR (review_reason IS NOT NULL))),
    CONSTRAINT product_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'unavailable'::text, 'archived'::text]))),
    CONSTRAINT product_storage_check CHECK ((storage = ANY (ARRAY['frozen'::text, 'chilled'::text, 'ambient'::text]))),
    CONSTRAINT product_unit_basis_check CHECK (((unit_basis IS NULL) OR (unit_basis = ANY (ARRAY['per_10g'::text, 'per_100g'::text, 'per_kg'::text, 'per_10ml'::text, 'per_100ml'::text, 'per_l'::text, 'per_m'::text, 'per_m2'::text, 'per_100_sheets'::text, 'each'::text]))))
);

CREATE TABLE public.product_attribute_value (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    attribute_definition_id uuid NOT NULL,
    value_text text,
    value_number numeric,
    value_boolean boolean,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    variant_id uuid,
    value_unit text,
    value_base numeric,
    value_date date,
    value_time time without time zone,
    allowed_value_ids uuid[],
    CONSTRAINT product_attribute_value_number_check CHECK ((((value_number IS NULL) = (value_base IS NULL)) AND ((value_unit IS NULL) OR (value_number IS NOT NULL)))),
    CONSTRAINT product_attribute_value_one_value_check CHECK ((num_nonnulls(value_text, value_number, value_boolean, allowed_value_ids, value_date, value_time) = 1)),
    CONSTRAINT product_attribute_value_options_check CHECK (((allowed_value_ids IS NULL) OR (cardinality(allowed_value_ids) >= 1)))
);

CREATE TABLE public.product_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    proposed jsonb DEFAULT '{}'::jsonb NOT NULL,
    media_changed boolean DEFAULT false NOT NULL,
    state text DEFAULT 'in_review'::text NOT NULL,
    reason text,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_change_proposed_is_object_check CHECK ((jsonb_typeof(proposed) = 'object'::text)),
    CONSTRAINT product_change_sent_back_has_reason_check CHECK (((state <> 'sent_back'::text) OR (reason IS NOT NULL))),
    CONSTRAINT product_change_state_check CHECK ((state = ANY (ARRAY['in_review'::text, 'sent_back'::text])))
);

CREATE TABLE public.product_change_media (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    change_id uuid NOT NULL,
    storage_key text NOT NULL,
    source_media_id uuid,
    is_primary boolean DEFAULT false NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    alt_text text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.product_gst_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    from_status text,
    to_status text NOT NULL,
    actor_kind text NOT NULL,
    shop_staff_id uuid,
    admin_sub text,
    via text NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_gst_change_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['shop_staff'::text, 'admin_staff'::text]))),
    CONSTRAINT product_gst_change_to_status_check CHECK ((to_status = ANY (ARRAY['taxable'::text, 'gst_free'::text]))),
    CONSTRAINT product_gst_change_via_check CHECK ((via = ANY (ARRAY['create'::text, 'review'::text, 'direct'::text, 'bulk'::text])))
);

CREATE TABLE public.product_import (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_id uuid NOT NULL,
    file_name text NOT NULL,
    file_sha256 text NOT NULL,
    columns jsonb NOT NULL,
    margin_kind text NOT NULL,
    margin_value numeric(12,4) NOT NULL,
    state text DEFAULT 'checking'::text NOT NULL,
    row_count integer DEFAULT 0 NOT NULL,
    ready_count integer DEFAULT 0 NOT NULL,
    created_count integer DEFAULT 0 NOT NULL,
    left_out_count integer DEFAULT 0 NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    checked_at timestamp with time zone,
    finished_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT product_import_columns_check CHECK ((jsonb_typeof(columns) = 'array'::text)),
    CONSTRAINT product_import_counts_check CHECK (((row_count >= 0) AND (ready_count >= 0) AND (created_count >= 0) AND (left_out_count >= 0))),
    CONSTRAINT product_import_margin_kind_check CHECK ((margin_kind = ANY (ARRAY['percent'::text, 'amount'::text]))),
    CONSTRAINT product_import_margin_value_check CHECK ((margin_value >= (0)::numeric)),
    CONSTRAINT product_import_sha_check CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT product_import_state_check CHECK ((state = ANY (ARRAY['checking'::text, 'checked'::text, 'creating'::text, 'done'::text, 'failed'::text])))
);

CREATE TABLE public.product_import_row (
    import_id uuid NOT NULL,
    row_number integer NOT NULL,
    product_key text NOT NULL,
    cells jsonb NOT NULL,
    result text DEFAULT 'pending'::text NOT NULL,
    problems jsonb DEFAULT '[]'::jsonb NOT NULL,
    staged_media jsonb DEFAULT '[]'::jsonb NOT NULL,
    product_id uuid,
    CONSTRAINT product_import_row_cells_check CHECK ((jsonb_typeof(cells) = 'array'::text)),
    CONSTRAINT product_import_row_media_check CHECK ((jsonb_typeof(staged_media) = 'array'::text)),
    CONSTRAINT product_import_row_number_check CHECK ((row_number >= 2)),
    CONSTRAINT product_import_row_problems_check CHECK ((jsonb_typeof(problems) = 'array'::text)),
    CONSTRAINT product_import_row_result_check CHECK ((result = ANY (ARRAY['pending'::text, 'ready'::text, 'not_ready'::text, 'created'::text, 'left_out'::text])))
);

CREATE TABLE public.product_media (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    storage_key text NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    alt_text text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.product_option (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    "position" smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attribute_id uuid NOT NULL,
    CONSTRAINT product_option_position_check CHECK (("position" = ANY (ARRAY[1, 2])))
);

CREATE TABLE public.product_option_value (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    option_id uuid NOT NULL,
    value text NOT NULL,
    "position" smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    allowed_value_id uuid NOT NULL,
    CONSTRAINT product_option_value_position_check CHECK ((("position" >= 0) AND ("position" <= 19))),
    CONSTRAINT product_option_value_value_check CHECK (((value = btrim(value)) AND ((char_length(value) >= 1) AND (char_length(value) <= 40))))
);

CREATE TABLE public.product_placement (
    product_id uuid NOT NULL,
    category_id uuid NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.product_section (
    product_id uuid NOT NULL,
    shop_section_id uuid NOT NULL
);

CREATE TABLE public.product_variant (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    option1_value_id uuid,
    option2_value_id uuid,
    "position" smallint DEFAULT 0 NOT NULL,
    sku text,
    gtin text,
    shop_price_amount numeric(12,2) NOT NULL,
    shop_compare_at_amount numeric(12,2),
    price_amount numeric(12,2),
    compare_at_amount numeric(12,2),
    weight_grams integer DEFAULT 500 NOT NULL,
    weight_is_assumed boolean DEFAULT true NOT NULL,
    pack_quantity numeric(10,3),
    pack_unit text,
    media_id uuid,
    stock_tracked boolean DEFAULT false NOT NULL,
    stock_on_hand integer,
    low_stock_threshold integer,
    state text DEFAULT 'active'::text NOT NULL,
    removed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    code text DEFAULT public.new_variant_code() NOT NULL,
    CONSTRAINT product_variant_code_check CHECK ((code ~ '^V[2-9A-HJKMNP-TV-Z]{6}$'::text)),
    CONSTRAINT product_variant_compare_at_amount_check CHECK (((compare_at_amount IS NULL) OR (compare_at_amount >= (0)::numeric))),
    CONSTRAINT product_variant_gtin_check CHECK (((gtin IS NULL) OR ((gtin = btrim(gtin)) AND (gtin <> ''::text)))),
    CONSTRAINT product_variant_low_stock_threshold_check CHECK (((low_stock_threshold IS NULL) OR (low_stock_threshold >= 0))),
    CONSTRAINT product_variant_pack_pair_ck CHECK (((pack_quantity IS NULL) = (pack_unit IS NULL))),
    CONSTRAINT product_variant_pack_quantity_check CHECK (((pack_quantity IS NULL) OR (pack_quantity > (0)::numeric))),
    CONSTRAINT product_variant_pack_unit_check CHECK (((pack_unit IS NULL) OR (pack_unit = ANY (ARRAY['g'::text, 'kg'::text, 'ml'::text, 'l'::text, 'm'::text, 'm2'::text, 'sheets'::text, 'each'::text])))),
    CONSTRAINT product_variant_position_check CHECK ((("position" >= 0) AND ("position" <= 49))),
    CONSTRAINT product_variant_price_amount_check CHECK (((price_amount IS NULL) OR (price_amount >= (0)::numeric))),
    CONSTRAINT product_variant_removed_at_ck CHECK (((state = 'removed'::text) = (removed_at IS NOT NULL))),
    CONSTRAINT product_variant_shop_compare_at_amount_check CHECK (((shop_compare_at_amount IS NULL) OR (shop_compare_at_amount >= (0)::numeric))),
    CONSTRAINT product_variant_shop_price_amount_check CHECK ((shop_price_amount >= (0)::numeric)),
    CONSTRAINT product_variant_sku_check CHECK (((sku IS NULL) OR ((sku = btrim(sku)) AND (sku <> ''::text)))),
    CONSTRAINT product_variant_state_check CHECK ((state = ANY (ARRAY['active'::text, 'inactive'::text, 'removed'::text]))),
    CONSTRAINT product_variant_stock_on_hand_check CHECK (((stock_on_hand IS NULL) OR (stock_on_hand >= 0))),
    CONSTRAINT product_variant_tracked_needs_count_ck CHECK (((NOT stock_tracked) OR (stock_on_hand IS NOT NULL))),
    CONSTRAINT product_variant_weight_grams_check CHECK ((weight_grams > 0))
);

CREATE TABLE public.promotion (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    trigger text,
    value_type text,
    percent_off numeric(5,2),
    amount_off numeric(12,2),
    max_discount_amount numeric(12,2),
    bxgy_buy_qty integer,
    bxgy_get_qty integer,
    bxgy_max_per_order integer,
    applies_to text,
    delivery_types text[] DEFAULT ARRAY['effy'::text, 'courier'::text] NOT NULL,
    audience text DEFAULT 'everyone'::text NOT NULL,
    min_subtotal_amount numeric(12,2) DEFAULT 0 NOT NULL,
    min_quantity integer,
    starts_at timestamp with time zone,
    ends_at timestamp with time zone,
    days_of_week integer[],
    time_from time without time zone,
    time_to time without time zone,
    max_uses integer,
    max_uses_per_customer integer,
    budget_amount numeric(12,2),
    combinable boolean DEFAULT false NOT NULL,
    published_at timestamp with time zone,
    paused boolean DEFAULT false NOT NULL,
    ended_at timestamp with time zone,
    archived_at timestamp with time zone,
    headline text,
    supporting_line text,
    label text,
    created_by text NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    link_kind text,
    link_category_id uuid,
    link_product_id uuid,
    CONSTRAINT promotion_amount_off_check CHECK ((amount_off > (0)::numeric)),
    CONSTRAINT promotion_applies_to_check CHECK ((applies_to = ANY (ARRAY['cart'::text, 'products'::text, 'categories'::text, 'brands'::text]))),
    CONSTRAINT promotion_applies_to_chk CHECK (((kind = 'banner'::text) OR ((kind = ANY (ARRAY['cart'::text, 'delivery'::text])) = (applies_to = 'cart'::text)))),
    CONSTRAINT promotion_audience_check CHECK ((audience = ANY (ARRAY['everyone'::text, 'first_order'::text, 'new_customers'::text, 'chosen'::text]))),
    CONSTRAINT promotion_banner_shape_ck CHECK (
CASE
    WHEN (kind = 'banner'::text) THEN ((trigger IS NULL) AND (value_type IS NULL) AND (applies_to IS NULL) AND (percent_off IS NULL) AND (amount_off IS NULL) AND (max_discount_amount IS NULL) AND (bxgy_buy_qty IS NULL) AND (bxgy_get_qty IS NULL) AND (bxgy_max_per_order IS NULL) AND (audience = 'everyone'::text) AND (min_subtotal_amount = (0)::numeric) AND (min_quantity IS NULL) AND (max_uses IS NULL) AND (max_uses_per_customer IS NULL) AND (budget_amount IS NULL) AND (NOT combinable))
    ELSE ((trigger IS NOT NULL) AND (value_type IS NOT NULL) AND (applies_to IS NOT NULL))
END),
    CONSTRAINT promotion_budget_amount_check CHECK ((budget_amount > (0)::numeric)),
    CONSTRAINT promotion_bxgy_buy_qty_check CHECK ((bxgy_buy_qty > 0)),
    CONSTRAINT promotion_bxgy_chk CHECK ((((kind = 'bxgy'::text) = ((bxgy_buy_qty IS NOT NULL) AND (bxgy_get_qty IS NOT NULL))) AND ((kind = 'bxgy'::text) OR (bxgy_max_per_order IS NULL)))),
    CONSTRAINT promotion_bxgy_get_qty_check CHECK ((bxgy_get_qty > 0)),
    CONSTRAINT promotion_bxgy_max_per_order_check CHECK ((bxgy_max_per_order > 0)),
    CONSTRAINT promotion_days_of_week_check CHECK (((days_of_week IS NULL) OR ((cardinality(days_of_week) > 0) AND (days_of_week <@ ARRAY[1, 2, 3, 4, 5, 6, 7])))),
    CONSTRAINT promotion_delivery_types_check CHECK (((cardinality(delivery_types) > 0) AND (delivery_types <@ ARRAY['effy'::text, 'courier'::text]))),
    CONSTRAINT promotion_headline_check CHECK (((headline IS NULL) OR ((length(btrim(headline)) >= 1) AND (length(btrim(headline)) <= 80)))),
    CONSTRAINT promotion_hours_chk CHECK ((((time_from IS NULL) = (time_to IS NULL)) AND ((time_from IS NULL) OR (time_to > time_from)))),
    CONSTRAINT promotion_kind_check CHECK ((kind = ANY (ARRAY['cart'::text, 'item'::text, 'bxgy'::text, 'delivery'::text, 'banner'::text]))),
    CONSTRAINT promotion_label_check CHECK (((label IS NULL) OR (length(label) <= 24))),
    CONSTRAINT promotion_link_ck CHECK ((((kind = 'banner'::text) = (link_kind IS NOT NULL)) AND ((link_category_id IS NULL) OR (link_kind = 'category'::text)) AND ((link_product_id IS NULL) OR (link_kind = 'product'::text)))),
    CONSTRAINT promotion_link_kind_check CHECK (((link_kind IS NULL) OR (link_kind = ANY (ARRAY['search'::text, 'sale'::text, 'category'::text, 'product'::text])))),
    CONSTRAINT promotion_max_discount_amount_check CHECK ((max_discount_amount > (0)::numeric)),
    CONSTRAINT promotion_max_uses_check CHECK ((max_uses > 0)),
    CONSTRAINT promotion_max_uses_per_customer_check CHECK ((max_uses_per_customer > 0)),
    CONSTRAINT promotion_min_quantity_check CHECK ((min_quantity > 0)),
    CONSTRAINT promotion_min_subtotal_amount_check CHECK ((min_subtotal_amount >= (0)::numeric)),
    CONSTRAINT promotion_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120))),
    CONSTRAINT promotion_percent_off_check CHECK (((percent_off > (0)::numeric) AND (percent_off <= (100)::numeric))),
    CONSTRAINT promotion_supporting_line_check CHECK (((supporting_line IS NULL) OR (length(supporting_line) <= 160))),
    CONSTRAINT promotion_trigger_check CHECK ((trigger = ANY (ARRAY['automatic'::text, 'code'::text]))),
    CONSTRAINT promotion_value_chk CHECK (((kind = 'banner'::text) OR ((value_type = 'percent'::text) AND (percent_off IS NOT NULL) AND (amount_off IS NULL)) OR ((value_type = 'amount'::text) AND (amount_off IS NOT NULL) AND (percent_off IS NULL) AND (max_discount_amount IS NULL)) OR ((value_type = 'free'::text) AND (percent_off IS NULL) AND (amount_off IS NULL) AND (max_discount_amount IS NULL) AND (kind = ANY (ARRAY['delivery'::text, 'bxgy'::text]))))),
    CONSTRAINT promotion_value_type_check CHECK ((value_type = ANY (ARRAY['percent'::text, 'amount'::text, 'free'::text]))),
    CONSTRAINT promotion_window_chk CHECK (((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at > starts_at)))
);

CREATE TABLE public.promotion_code (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    promotion_id uuid NOT NULL,
    code text NOT NULL,
    single_use boolean DEFAULT false NOT NULL,
    batch_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT promotion_code_batch_chk CHECK ((single_use = (batch_id IS NOT NULL))),
    CONSTRAINT promotion_code_code_check CHECK (((length(btrim(code)) >= 1) AND (length(btrim(code)) <= 64)))
);

CREATE TABLE public.promotion_customer (
    promotion_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    added_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.promotion_group (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    name text NOT NULL,
    description text,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    size text NOT NULL,
    default_skin_id uuid NOT NULL,
    default_code_skin_id uuid,
    CONSTRAINT promotion_group_description_check CHECK (((description IS NULL) OR (length(description) <= 240))),
    CONSTRAINT promotion_group_key_check CHECK (((key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(key) <= 40))),
    CONSTRAINT promotion_group_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80))),
    CONSTRAINT promotion_group_size_check CHECK ((size = ANY (ARRAY['large'::text, 'medium'::text, 'small'::text, 'strip'::text])))
);

CREATE TABLE public.promotion_group_member (
    group_id uuid NOT NULL,
    promotion_id uuid NOT NULL,
    "position" integer NOT NULL,
    skin_id uuid,
    image_id uuid,
    CONSTRAINT promotion_group_member_position_check CHECK (("position" >= 0))
);

CREATE TABLE public.promotion_image (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    promotion_id uuid NOT NULL,
    storage_key text NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    alt text NOT NULL,
    focus_x numeric(4,3) DEFAULT 0.5 NOT NULL,
    focus_y numeric(4,3) DEFAULT 0.5 NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT promotion_image_alt_check CHECK (((length(btrim(alt)) >= 1) AND (length(btrim(alt)) <= 150))),
    CONSTRAINT promotion_image_focus_x_check CHECK (((focus_x >= (0)::numeric) AND (focus_x <= (1)::numeric))),
    CONSTRAINT promotion_image_focus_y_check CHECK (((focus_y >= (0)::numeric) AND (focus_y <= (1)::numeric))),
    CONSTRAINT promotion_image_height_check CHECK ((height > 0)),
    CONSTRAINT promotion_image_position_check CHECK (("position" >= 0)),
    CONSTRAINT promotion_image_storage_key_check CHECK ((storage_key ~~ 'promotions/%'::text)),
    CONSTRAINT promotion_image_width_check CHECK ((width > 0))
);

CREATE TABLE public.promotion_skin (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    layout text NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_by text NOT NULL,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT promotion_skin_layout_check CHECK ((layout = ANY (ARRAY['classic'::text, 'panel'::text, 'header_card'::text, 'full_picture'::text, 'picture_beside'::text, 'tile'::text, 'strip'::text]))),
    CONSTRAINT promotion_skin_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 60))),
    CONSTRAINT promotion_skin_settings_check CHECK ((jsonb_typeof(settings) = 'object'::text)),
    CONSTRAINT promotion_skin_version_check CHECK ((version >= 1))
);

CREATE TABLE public.promotion_target (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    promotion_id uuid NOT NULL,
    target_type text NOT NULL,
    product_id uuid,
    category_id uuid,
    brand text,
    CONSTRAINT promotion_target_brand_check CHECK (((brand IS NULL) OR ((length(btrim(brand)) >= 1) AND (length(btrim(brand)) <= 120)))),
    CONSTRAINT promotion_target_one_chk CHECK ((((target_type = 'product'::text) AND (product_id IS NOT NULL) AND (category_id IS NULL) AND (brand IS NULL)) OR ((target_type = 'category'::text) AND (category_id IS NOT NULL) AND (product_id IS NULL) AND (brand IS NULL)) OR ((target_type = 'brand'::text) AND (brand IS NOT NULL) AND (product_id IS NULL) AND (category_id IS NULL)))),
    CONSTRAINT promotion_target_target_type_check CHECK ((target_type = ANY (ARRAY['product'::text, 'category'::text, 'brand'::text])))
);

CREATE TABLE public.promotion_use (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    promotion_id uuid NOT NULL,
    code_id uuid,
    single_use boolean DEFAULT false NOT NULL,
    customer_id uuid NOT NULL,
    order_id uuid NOT NULL,
    goods_amount numeric(12,2) DEFAULT 0 NOT NULL,
    delivery_amount numeric(12,2) DEFAULT 0 NOT NULL,
    status text NOT NULL,
    hold_expires_at timestamp with time zone,
    release_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    confirmed_at timestamp with time zone,
    released_at timestamp with time zone,
    CONSTRAINT promotion_use_delivery_amount_check CHECK ((delivery_amount >= (0)::numeric)),
    CONSTRAINT promotion_use_goods_amount_check CHECK ((goods_amount >= (0)::numeric)),
    CONSTRAINT promotion_use_release_reason_check CHECK ((release_reason = ANY (ARRAY['payment_failed'::text, 'expired'::text, 'superseded'::text, 'cancelled'::text]))),
    CONSTRAINT promotion_use_status_check CHECK ((status = ANY (ARRAY['held'::text, 'confirmed'::text, 'released'::text]))),
    CONSTRAINT promotion_use_status_chk CHECK ((((status = 'held'::text) AND (hold_expires_at IS NOT NULL) AND (released_at IS NULL)) OR ((status = 'confirmed'::text) AND (confirmed_at IS NOT NULL) AND (released_at IS NULL)) OR ((status = 'released'::text) AND (released_at IS NOT NULL) AND (release_reason IS NOT NULL))))
);

CREATE TABLE public.receipt_dispatch (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    reason text NOT NULL,
    recipient public.citext NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    message_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    CONSTRAINT receipt_dispatch_reason_check CHECK ((reason = ANY (ARRAY['order_paid'::text, 'customer_request'::text]))),
    CONSTRAINT receipt_dispatch_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'skipped'::text])))
);

CREATE TABLE public.refund (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    kind text NOT NULL,
    amount numeric(12,2) NOT NULL,
    currency character(3) DEFAULT 'AUD'::bpchar NOT NULL,
    reason text NOT NULL,
    note text,
    status text DEFAULT 'submitting'::text NOT NULL,
    failure_reason text,
    provider_refund_id text,
    idempotency_key text NOT NULL,
    actor_kind text NOT NULL,
    actor_sub text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    card_amount numeric(12,2),
    points_returned integer DEFAULT 0 NOT NULL,
    points_value_amount numeric(12,2) DEFAULT 0 NOT NULL,
    CONSTRAINT refund_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['back_office'::text, 'customer'::text, 'shop'::text, 'system'::text]))),
    CONSTRAINT refund_actor_sub_ck CHECK (((actor_kind = 'system'::text) = (actor_sub IS NULL))),
    CONSTRAINT refund_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT refund_cancellation_reason_ck CHECK (((kind <> 'cancellation'::text) OR (reason = 'order_cancelled'::text))),
    CONSTRAINT refund_card_amount_check CHECK ((card_amount >= (0)::numeric)),
    CONSTRAINT refund_could_not_deliver_ck CHECK (((reason <> 'could_not_deliver'::text) OR ((kind = 'item'::text) AND (actor_kind = 'system'::text)))),
    CONSTRAINT refund_external_needs_note_ck CHECK (((kind <> 'external'::text) OR ((note IS NOT NULL) AND (btrim(note) <> ''::text)))),
    CONSTRAINT refund_failure_has_reason_ck CHECK (((status <> 'failed'::text) OR (failure_reason IS NOT NULL))),
    CONSTRAINT refund_goodwill_needs_note_ck CHECK (((kind <> 'goodwill'::text) OR ((note IS NOT NULL) AND (btrim(note) <> ''::text)))),
    CONSTRAINT refund_goodwill_reason_ck CHECK (((kind = 'goodwill'::text) OR (reason <> 'goodwill'::text))),
    CONSTRAINT refund_kind_check CHECK ((kind = ANY (ARRAY['item'::text, 'goodwill'::text, 'cancellation'::text, 'external'::text, 'unplaced'::text]))),
    CONSTRAINT refund_points_returned_check CHECK ((points_returned >= 0)),
    CONSTRAINT refund_points_split_ck CHECK (((card_amount IS NULL) OR ((card_amount + points_value_amount) = amount))),
    CONSTRAINT refund_points_value_amount_check CHECK ((points_value_amount >= (0)::numeric)),
    CONSTRAINT refund_reason_check CHECK ((reason = ANY (ARRAY['item_not_supplied'::text, 'item_unusable'::text, 'order_cancelled'::text, 'goodwill'::text, 'external'::text, 'order_abandoned'::text, 'could_not_deliver'::text]))),
    CONSTRAINT refund_status_check CHECK ((status = ANY (ARRAY['submitting'::text, 'submitted'::text, 'succeeded'::text, 'failed'::text, 'refused'::text, 'held'::text]))),
    CONSTRAINT refund_unplaced_ck CHECK ((((kind = 'unplaced'::text) = (reason = 'order_abandoned'::text)) AND ((kind <> 'unplaced'::text) OR (actor_kind = 'system'::text))))
);

CREATE TABLE public.refund_line (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    refund_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    quantity integer NOT NULL,
    amount numeric(12,2) NOT NULL,
    CONSTRAINT refund_line_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT refund_line_quantity_check CHECK ((quantity > 0))
);

CREATE TABLE public.refund_request (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    message text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    outcome_note text,
    decided_by text,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refund_request_message_check CHECK ((btrim(message) <> ''::text)),
    CONSTRAINT refund_request_status_check CHECK ((status = ANY (ARRAY['open'::text, 'refunded'::text, 'declined'::text])))
);

CREATE TABLE public.refund_request_item (
    request_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    quantity integer NOT NULL,
    CONSTRAINT refund_request_item_quantity_check CHECK ((quantity > 0))
);

CREATE TABLE public.review_access (
    ends_at timestamp with time zone,
    turned_on_at timestamp with time zone,
    turned_on_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    set_key text NOT NULL,
    end_noted_at timestamp with time zone,
    CONSTRAINT review_access_end_ck CHECK (((ends_at IS NULL) OR (ends_at <= (turned_on_at + '31 days'::interval)))),
    CONSTRAINT review_access_pair_ck CHECK ((((ends_at IS NULL) = (turned_on_at IS NULL)) AND ((ends_at IS NULL) = (turned_on_by IS NULL)))),
    CONSTRAINT review_access_set_ck CHECK ((set_key = ANY (ARRAY['apple'::text, 'google'::text])))
);

CREATE TABLE public.review_access_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    actor_sub text,
    kind text NOT NULL,
    slot text,
    ends_at timestamp with time zone,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    set_key text,
    CONSTRAINT review_access_change_actor_ck CHECK (((actor_sub IS NOT NULL) OR (kind = ANY (ARRAY['ended_by_date'::text, 'phones_removed'::text])))),
    CONSTRAINT review_access_change_kind_ck CHECK ((kind = ANY (ARRAY['turned_on'::text, 'end_changed'::text, 'turned_off'::text, 'ended_by_date'::text, 'marked'::text, 'unmarked'::text, 'code_set'::text, 'demo_reset'::text, 'history_reset'::text, 'phone_code_set'::text, 'phones_removed'::text]))),
    CONSTRAINT review_access_change_set_ck CHECK (((set_key IS NULL) OR (set_key = ANY (ARRAY['apple'::text, 'google'::text])))),
    CONSTRAINT review_access_change_slot_ck CHECK (((slot IS NULL) OR (slot = ANY (ARRAY['apple-customer'::text, 'apple-driver-1'::text, 'apple-driver-2'::text, 'google-customer'::text, 'google-driver-1'::text, 'google-driver-2'::text]))))
);

CREATE TABLE public.review_account (
    slot text NOT NULL,
    customer_id uuid,
    driver_id uuid,
    marked_at timestamp with time zone DEFAULT now() NOT NULL,
    marked_by text NOT NULL,
    set_key text GENERATED ALWAYS AS (split_part(slot, '-'::text, 1)) STORED,
    CONSTRAINT review_account_slot_ck CHECK ((slot = ANY (ARRAY['apple-customer'::text, 'apple-driver-1'::text, 'apple-driver-2'::text, 'google-customer'::text, 'google-driver-1'::text, 'google-driver-2'::text]))),
    CONSTRAINT review_account_target_ck CHECK ((((slot ~~ '%-customer'::text) AND (customer_id IS NOT NULL) AND (driver_id IS NULL)) OR ((slot ~~ '%-driver-_'::text) AND (driver_id IS NOT NULL) AND (customer_id IS NULL))))
);

CREATE TABLE public.review_demo_set (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    driver_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_touched_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone,
    end_reason text,
    route_id uuid,
    CONSTRAINT review_demo_set_end_ck CHECK (((ended_at IS NULL) = (end_reason IS NULL))),
    CONSTRAINT review_demo_set_reason_ck CHECK (((end_reason IS NULL) OR (end_reason = ANY (ARRAY['finished'::text, 'idle'::text, 'reset'::text, 'unmarked'::text, 'access_off'::text]))))
);

CREATE TABLE public.review_driver_code (
    digest text NOT NULL,
    set_at timestamp with time zone DEFAULT now() NOT NULL,
    set_by text NOT NULL,
    set_key text NOT NULL,
    CONSTRAINT review_driver_code_digest_ck CHECK ((digest ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT review_driver_code_set_ck CHECK ((set_key = ANY (ARRAY['apple'::text, 'google'::text])))
);

CREATE TABLE public.review_phone_code (
    code_digest bytea NOT NULL,
    set_at timestamp with time zone DEFAULT now() NOT NULL,
    set_by text NOT NULL,
    staff_id uuid NOT NULL,
    set_key text NOT NULL,
    CONSTRAINT review_phone_code_set_ck CHECK ((set_key = ANY (ARRAY['apple'::text, 'google'::text])))
);

CREATE TABLE public.review_upkeep_state (
    id smallint DEFAULT 1 NOT NULL,
    last_pass_at timestamp with time zone,
    last_daily_at timestamp with time zone,
    last_outcome jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT review_upkeep_state_one_ck CHECK ((id = 1))
);

CREATE TABLE public.route (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid,
    number integer NOT NULL,
    driver_id uuid NOT NULL,
    vehicle_id uuid NOT NULL,
    status text DEFAULT 'planned'::text NOT NULL,
    start_kind text NOT NULL,
    start_latitude numeric(9,6) NOT NULL,
    start_longitude numeric(9,6) NOT NULL,
    length_km numeric(7,2) NOT NULL,
    minutes integer NOT NULL,
    grams integer NOT NULL,
    chilled boolean DEFAULT false NOT NULL,
    frozen boolean DEFAULT false NOT NULL,
    review_set text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    ended_at timestamp with time zone,
    ended_reason text,
    ended_by_sub text,
    CONSTRAINT route_ended_ck CHECK ((((status = 'ended'::text) = (ended_at IS NOT NULL)) AND ((status <> 'ended'::text) OR ((ended_reason IS NOT NULL) AND (btrim(ended_reason) <> ''::text) AND (char_length(ended_reason) <= 300))))),
    CONSTRAINT route_finished_ck CHECK (((status = 'finished'::text) = (finished_at IS NOT NULL))),
    CONSTRAINT route_grams_check CHECK ((grams >= 0)),
    CONSTRAINT route_length_km_check CHECK ((length_km >= (0)::numeric)),
    CONSTRAINT route_minutes_check CHECK ((minutes >= 0)),
    CONSTRAINT route_number_check CHECK ((number >= 1)),
    CONSTRAINT route_review_set_check CHECK ((review_set = ANY (ARRAY['apple'::text, 'google'::text]))),
    CONSTRAINT route_run_or_review_ck CHECK (((run_id IS NOT NULL) OR (review_set IS NOT NULL))),
    CONSTRAINT route_start_kind_check CHECK ((start_kind = ANY (ARRAY['quarters'::text, 'location'::text, 'last_stop'::text]))),
    CONSTRAINT route_started_ck CHECK (((status = 'planned'::text) OR (status = 'ended'::text) OR (started_at IS NOT NULL))),
    CONSTRAINT route_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'started'::text, 'finished'::text, 'ended'::text])))
);

CREATE TABLE public.route_stop (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    route_id uuid NOT NULL,
    seq integer NOT NULL,
    kind text NOT NULL,
    shop_id uuid,
    order_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    removed_reason text,
    arrived_at timestamp with time zone,
    finished_at timestamp with time zone,
    change_id uuid,
    CONSTRAINT route_stop_failed_ck CHECK (((status <> 'failed'::text) OR (kind = 'drop'::text))),
    CONSTRAINT route_stop_kind_check CHECK ((kind = ANY (ARRAY['pickup'::text, 'drop'::text, 'return'::text]))),
    CONSTRAINT route_stop_removed_ck CHECK ((((status = 'removed'::text) = (removed_reason IS NOT NULL)) AND ((status <> 'removed'::text) OR (kind = ANY (ARRAY['drop'::text, 'pickup'::text]))))),
    CONSTRAINT route_stop_removed_reason_check CHECK ((removed_reason = ANY (ARRAY['reopened'::text, 'cancelled'::text, 'day_changed'::text, 'moved'::text, 'bag_missing'::text, 'route_ended'::text, 'driver_off_duty'::text, 'day_over'::text]))),
    CONSTRAINT route_stop_seq_check CHECK ((seq >= 1)),
    CONSTRAINT route_stop_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'arrived'::text, 'done'::text, 'failed'::text, 'removed'::text]))),
    CONSTRAINT route_stop_target_ck CHECK ((((kind = 'drop'::text) AND (order_id IS NOT NULL) AND (shop_id IS NULL)) OR ((kind = ANY (ARRAY['pickup'::text, 'return'::text])) AND (shop_id IS NOT NULL) AND (order_id IS NULL))))
);

CREATE TABLE public.shared_phone (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    public_key bytea NOT NULL,
    platform text NOT NULL,
    model text,
    os_version text,
    app_version text,
    registered_at timestamp with time zone DEFAULT now() NOT NULL,
    registered_by uuid NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    removed_at timestamp with time zone,
    removed_by uuid,
    removed_reason text,
    revision integer DEFAULT 1 NOT NULL,
    review_set text,
    review boolean GENERATED ALWAYS AS ((review_set IS NOT NULL)) STORED,
    CONSTRAINT shared_phone_name_ck CHECK (((name = btrim(name)) AND ((char_length(name) >= 1) AND (char_length(name) <= 40)))),
    CONSTRAINT shared_phone_platform_ck CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text]))),
    CONSTRAINT shared_phone_removed_ck CHECK ((((removed_at IS NULL) AND (removed_by IS NULL) AND (removed_reason IS NULL)) OR ((removed_at IS NOT NULL) AND (removed_by IS NOT NULL) AND (removed_reason IS NOT NULL)))),
    CONSTRAINT shared_phone_removed_reason_ck CHECK (((removed_reason IS NULL) OR (removed_reason = ANY (ARRAY['lost'::text, 'retired'::text, 'other'::text])))),
    CONSTRAINT shared_phone_review_set_ck CHECK (((review_set IS NULL) OR (review_set = ANY (ARRAY['apple'::text, 'google'::text]))))
);

CREATE TABLE public.shop (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    contact_phone text,
    notes text,
    timezone text DEFAULT 'Australia/Melbourne'::text NOT NULL,
    address_line1 text,
    address_line2 text,
    suburb text,
    postcode text,
    state text,
    pack_scan_required boolean DEFAULT false NOT NULL,
    paused_at timestamp with time zone,
    paused_until timestamp with time zone,
    paused_by text,
    pause_note text,
    review_set text,
    is_demo boolean GENERATED ALWAYS AS ((review_set IS NOT NULL)) STORED,
    latitude numeric(9,6),
    longitude numeric(9,6),
    CONSTRAINT shop_active_location_ck CHECK (((status <> 'active'::text) OR (latitude IS NOT NULL))),
    CONSTRAINT shop_location_au_ck CHECK (((latitude IS NULL) OR (((latitude >= ('-44'::integer)::numeric) AND (latitude <= ('-10'::integer)::numeric)) AND ((longitude >= (112)::numeric) AND (longitude <= (154)::numeric))))),
    CONSTRAINT shop_location_pair_ck CHECK (((latitude IS NULL) = (longitude IS NULL))),
    CONSTRAINT shop_pause_ck CHECK ((((paused_at IS NULL) AND (paused_until IS NULL) AND (paused_by IS NULL) AND (pause_note IS NULL)) OR ((paused_at IS NOT NULL) AND (paused_by = ANY (ARRAY['shop'::text, 'effy'::text])) AND ((paused_until IS NULL) OR (paused_until > paused_at)) AND ((pause_note IS NULL) OR (char_length(pause_note) <= 200))))),
    CONSTRAINT shop_postcode_check CHECK ((postcode ~ '^[0-9]{4}$'::text)),
    CONSTRAINT shop_review_set_ck CHECK (((review_set IS NULL) OR (review_set = ANY (ARRAY['apple'::text, 'google'::text])))),
    CONSTRAINT shop_state_check CHECK ((state = ANY (ARRAY['ACT'::text, 'NSW'::text, 'NT'::text, 'QLD'::text, 'SA'::text, 'TAS'::text, 'VIC'::text, 'WA'::text]))),
    CONSTRAINT shop_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text, 'disabled'::text])))
);

CREATE TABLE public.shop_attention_state (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_id uuid NOT NULL,
    kind text NOT NULL,
    subject_key text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    notified_at timestamp with time zone,
    CONSTRAINT shop_attention_state_kind_check CHECK ((kind = ANY (ARRAY['awaiting_pick'::text, 'out_of_stock'::text, 'low_stock'::text])))
);

CREATE TABLE public.shop_closed_day (
    shop_id uuid NOT NULL,
    day date NOT NULL,
    note text,
    created_by text NOT NULL,
    created_by_kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT shop_closed_day_kind_ck CHECK ((created_by_kind = ANY (ARRAY['shop'::text, 'effy'::text]))),
    CONSTRAINT shop_closed_day_note_ck CHECK (((note IS NULL) OR (char_length(note) <= 200)))
);

CREATE TABLE public.shop_fulfillment (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    item_count integer NOT NULL,
    subtotal_amount numeric(12,2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    state_changed_at timestamp with time zone DEFAULT now() NOT NULL,
    cant_supply_reason text,
    shop_subtotal_amount numeric(12,2),
    package_code text DEFAULT public.new_package_code() NOT NULL,
    cant_supply_note text,
    cant_supply_by_staff_id uuid,
    courier_sent_at timestamp with time zone,
    courier_sent_by_staff_id uuid,
    courier_tracking_url text,
    CONSTRAINT shop_fulfillment_cant_supply_ck CHECK ((((status = 'cant_supply'::text) = (cant_supply_reason IS NOT NULL)) AND ((cant_supply_reason IS NULL) OR (cant_supply_reason = ANY (ARRAY['supplier_out'::text, 'damaged'::text, 'discontinued'::text, 'other'::text]))) AND ((cant_supply_reason IS DISTINCT FROM 'other'::text) OR (cant_supply_note IS NOT NULL)))),
    CONSTRAINT shop_fulfillment_cant_supply_note_ck CHECK (((cant_supply_note IS NULL) OR ((btrim(cant_supply_note) <> ''::text) AND (char_length(cant_supply_note) <= 300)))),
    CONSTRAINT shop_fulfillment_item_count_check CHECK ((item_count >= 1)),
    CONSTRAINT shop_fulfillment_package_code_check CHECK ((package_code ~ '^[2-9A-HJKMNP-TV-Z]{6}$'::text)),
    CONSTRAINT shop_fulfillment_sent_ck CHECK (((status <> 'sent_by_courier'::text) OR (courier_sent_at IS NOT NULL))),
    CONSTRAINT shop_fulfillment_shop_subtotal_amount_check CHECK (((shop_subtotal_amount IS NULL) OR (shop_subtotal_amount >= (0)::numeric))),
    CONSTRAINT shop_fulfillment_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'received'::text, 'picking'::text, 'ready_for_pickup'::text, 'returned'::text, 'with_driver'::text, 'delivered'::text, 'returning'::text, 'could_not_deliver'::text, 'sent_by_courier'::text, 'cant_supply'::text, 'withdrawn'::text]))),
    CONSTRAINT shop_fulfillment_subtotal_amount_check CHECK ((subtotal_amount >= (0)::numeric)),
    CONSTRAINT shop_fulfillment_tracking_url_ck CHECK (((courier_tracking_url IS NULL) OR ((courier_tracking_url ~ '^https://'::text) AND (char_length(courier_tracking_url) <= 500))))
);

CREATE TABLE public.shop_picker_day (
    shop_id uuid NOT NULL,
    local_date date NOT NULL,
    staff_id uuid NOT NULL,
    orders integer NOT NULL,
    ready_orders integer NOT NULL,
    ready_seconds bigint NOT NULL,
    CONSTRAINT shop_picker_day_counts_check CHECK (((orders >= 0) AND (ready_orders >= 0) AND (ready_seconds >= 0)))
);

CREATE TABLE public.shop_product_pair_day (
    shop_id uuid NOT NULL,
    local_date date NOT NULL,
    product_a uuid NOT NULL,
    product_b uuid NOT NULL,
    orders integer NOT NULL,
    CONSTRAINT shop_product_pair_day_order_check CHECK ((product_a < product_b)),
    CONSTRAINT shop_product_pair_day_orders_check CHECK ((orders > 0))
);

CREATE TABLE public.shop_product_sales_day (
    shop_id uuid NOT NULL,
    local_date date NOT NULL,
    product_id uuid NOT NULL,
    units integer NOT NULL,
    gross_goods numeric(12,2) NOT NULL,
    CONSTRAINT shop_product_sales_day_gross_goods_check CHECK ((gross_goods >= (0)::numeric)),
    CONSTRAINT shop_product_sales_day_units_check CHECK ((units >= 0))
);

CREATE TABLE public.shop_role (
    key text NOT NULL,
    description text NOT NULL,
    CONSTRAINT shop_role_key_check CHECK ((key = ANY (ARRAY['shop_manager'::text, 'shop_staff'::text])))
);

CREATE TABLE public.shop_sales_hour (
    shop_id uuid NOT NULL,
    bucket_start timestamp with time zone NOT NULL,
    gross_goods numeric(12,2) DEFAULT 0 NOT NULL,
    refunds numeric(12,2) DEFAULT 0 NOT NULL,
    refunded_orders integer DEFAULT 0 NOT NULL,
    orders integer DEFAULT 0 NOT NULL,
    units integer DEFAULT 0 NOT NULL,
    cant_supply integer DEFAULT 0 NOT NULL,
    cancelled integer DEFAULT 0 NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_orders integer DEFAULT 0 NOT NULL,
    finished_units_ordered integer DEFAULT 0 NOT NULL,
    finished_units_supplied integer DEFAULT 0 NOT NULL,
    ready_orders integer DEFAULT 0 NOT NULL,
    ready_seconds bigint DEFAULT 0 NOT NULL,
    ready_spread integer[] DEFAULT '{0,0,0,0,0,0}'::integer[] NOT NULL,
    effy_orders integer DEFAULT 0 NOT NULL,
    courier_orders integer DEFAULT 0 NOT NULL,
    returning_orders integer DEFAULT 0 NOT NULL,
    size_spread integer[] DEFAULT '{0,0,0,0,0}'::integer[] NOT NULL,
    CONSTRAINT shop_sales_hour_cancelled_check CHECK ((cancelled >= 0)),
    CONSTRAINT shop_sales_hour_cant_supply_check CHECK ((cant_supply >= 0)),
    CONSTRAINT shop_sales_hour_courier_orders_check CHECK ((courier_orders >= 0)),
    CONSTRAINT shop_sales_hour_effy_orders_check CHECK ((effy_orders >= 0)),
    CONSTRAINT shop_sales_hour_finished_orders_check CHECK ((finished_orders >= 0)),
    CONSTRAINT shop_sales_hour_finished_units_ordered_check CHECK ((finished_units_ordered >= 0)),
    CONSTRAINT shop_sales_hour_finished_units_supplied_check CHECK (((finished_units_supplied >= 0) AND (finished_units_supplied <= finished_units_ordered))),
    CONSTRAINT shop_sales_hour_gross_goods_check CHECK ((gross_goods >= (0)::numeric)),
    CONSTRAINT shop_sales_hour_orders_check CHECK ((orders >= 0)),
    CONSTRAINT shop_sales_hour_ready_orders_check CHECK ((ready_orders >= 0)),
    CONSTRAINT shop_sales_hour_ready_seconds_check CHECK ((ready_seconds >= 0)),
    CONSTRAINT shop_sales_hour_ready_spread_check CHECK ((cardinality(ready_spread) = 6)),
    CONSTRAINT shop_sales_hour_refunded_orders_check CHECK ((refunded_orders >= 0)),
    CONSTRAINT shop_sales_hour_refunds_check CHECK ((refunds >= (0)::numeric)),
    CONSTRAINT shop_sales_hour_returning_orders_check CHECK ((returning_orders >= 0)),
    CONSTRAINT shop_sales_hour_size_spread_check CHECK ((cardinality(size_spread) = 5)),
    CONSTRAINT shop_sales_hour_units_check CHECK ((units >= 0))
);

CREATE TABLE public.shop_section (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_id uuid NOT NULL,
    name text NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.shop_staff (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cognito_sub text NOT NULL,
    email text,
    name text,
    status text DEFAULT 'active'::text NOT NULL,
    shop_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone,
    CONSTRAINT shop_staff_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))
);

CREATE TABLE public.shop_staff_role (
    staff_id uuid NOT NULL,
    role_key text NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.shop_stock_settings (
    shop_id uuid NOT NULL,
    default_low_stock_threshold integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text NOT NULL,
    CONSTRAINT shop_stock_settings_default_low_stock_threshold_check CHECK (((default_low_stock_threshold IS NULL) OR (default_low_stock_threshold >= 0)))
);

CREATE TABLE public.stock_movement (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    quantity_delta integer NOT NULL,
    quantity_before integer NOT NULL,
    quantity_after integer NOT NULL,
    reason text NOT NULL,
    actor_kind text NOT NULL,
    actor_sub text,
    order_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    variant_id uuid NOT NULL,
    CONSTRAINT stock_movement_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['shop'::text, 'back_office'::text, 'system'::text]))),
    CONSTRAINT stock_movement_quantity_after_check CHECK ((quantity_after >= 0)),
    CONSTRAINT stock_movement_quantity_before_check CHECK ((quantity_before >= 0)),
    CONSTRAINT stock_movement_reason_check CHECK ((reason = ANY (ARRAY['received'::text, 'correction'::text, 'damage'::text, 'expiry'::text, 'order_paid'::text, 'refund'::text, 'tracking_enabled'::text, 'tracking_disabled'::text]))),
    CONSTRAINT stock_movement_system_is_anonymous_ck CHECK (((actor_kind <> 'system'::text) OR (actor_sub IS NULL)))
);

CREATE TABLE public.stripe_event (
    event_id text NOT NULL,
    type text NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.tax_document (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    order_id uuid NOT NULL,
    refund_id uuid,
    number text NOT NULL,
    issued_at timestamp with time zone DEFAULT now() NOT NULL,
    snapshot jsonb NOT NULL,
    issuer jsonb NOT NULL,
    CONSTRAINT tax_document_kind_check CHECK ((kind = ANY (ARRAY['invoice'::text, 'adjustment'::text]))),
    CONSTRAINT tax_document_refund_kind CHECK (((kind = 'adjustment'::text) = (refund_id IS NOT NULL)))
);

CREATE SEQUENCE public.tax_document_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

CREATE TABLE public.vehicle (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    registration_plate text NOT NULL,
    make text NOT NULL,
    model text NOT NULL,
    year integer,
    body_type text NOT NULL,
    fuel_type text,
    ownership text DEFAULT 'effy_owned'::text NOT NULL,
    payload_kg integer,
    load_volume_litres integer,
    crate_capacity integer,
    can_carry_chilled boolean DEFAULT false NOT NULL,
    can_carry_frozen boolean DEFAULT false NOT NULL,
    registration_expires_on date,
    insurance_policy_reference text,
    insurance_expires_on date,
    roadworthy_expires_on date,
    odometer_km integer,
    status text DEFAULT 'active'::text NOT NULL,
    status_reason text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    review_set text,
    CONSTRAINT vehicle_body_type_check CHECK ((body_type = ANY (ARRAY['van'::text, 'ute'::text, 'truck_light'::text, 'car'::text, 'motorcycle'::text, 'bicycle'::text]))),
    CONSTRAINT vehicle_crate_capacity_check CHECK ((crate_capacity >= 0)),
    CONSTRAINT vehicle_fuel_type_check CHECK ((fuel_type = ANY (ARRAY['petrol'::text, 'diesel'::text, 'hybrid'::text, 'electric'::text, 'none'::text]))),
    CONSTRAINT vehicle_load_volume_litres_check CHECK ((load_volume_litres > 0)),
    CONSTRAINT vehicle_make_check CHECK ((btrim(make) <> ''::text)),
    CONSTRAINT vehicle_model_check CHECK ((btrim(model) <> ''::text)),
    CONSTRAINT vehicle_odometer_km_check CHECK ((odometer_km >= 0)),
    CONSTRAINT vehicle_ownership_check CHECK ((ownership = ANY (ARRAY['effy_owned'::text, 'driver_owned'::text]))),
    CONSTRAINT vehicle_payload_kg_check CHECK ((payload_kg > 0)),
    CONSTRAINT vehicle_registration_plate_check CHECK ((btrim(registration_plate) <> ''::text)),
    CONSTRAINT vehicle_review_set_ck CHECK (((review_set IS NULL) OR (review_set = ANY (ARRAY['apple'::text, 'google'::text])))),
    CONSTRAINT vehicle_status_check CHECK ((status = ANY (ARRAY['active'::text, 'off_road'::text, 'retired'::text]))),
    CONSTRAINT vehicle_year_check CHECK (((year >= 1950) AND (year <= 2100)))
);

CREATE TABLE public.vehicle_check (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    driver_id uuid NOT NULL,
    vehicle_id uuid NOT NULL,
    local_date date NOT NULL,
    answers jsonb NOT NULL,
    unsafe boolean NOT NULL,
    minor boolean NOT NULL,
    change_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cleared_by_sub text,
    cleared_at timestamp with time zone,
    clear_note text,
    CONSTRAINT vehicle_check_cleared CHECK (((cleared_at IS NULL) = (cleared_by_sub IS NULL)))
);

CREATE TABLE public.vehicle_holding (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vehicle_id uuid NOT NULL,
    driver_id uuid NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone,
    odometer_start_km integer,
    odometer_end_km integer,
    issued_by_sub text,
    returned_by_sub text,
    note text,
    CONSTRAINT vehicle_holding_odo_ck CHECK (((odometer_end_km IS NULL) OR (odometer_start_km IS NULL) OR (odometer_end_km >= odometer_start_km))),
    CONSTRAINT vehicle_holding_odometer_end_km_check CHECK ((odometer_end_km >= 0)),
    CONSTRAINT vehicle_holding_odometer_start_km_check CHECK ((odometer_start_km >= 0)),
    CONSTRAINT vehicle_holding_period_ck CHECK (((ended_at IS NULL) OR (ended_at >= started_at)))
);

ALTER TABLE ONLY admin.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);

ALTER TABLE ONLY admin.role
    ADD CONSTRAINT role_pkey PRIMARY KEY (key);

ALTER TABLE ONLY admin.sign_in_orphan
    ADD CONSTRAINT sign_in_orphan_pkey PRIMARY KEY (cognito_username);

ALTER TABLE ONLY admin.staff
    ADD CONSTRAINT staff_cognito_sub_key UNIQUE (cognito_sub);

ALTER TABLE ONLY admin.staff
    ADD CONSTRAINT staff_email_key UNIQUE (email);

ALTER TABLE ONLY admin.staff_former_subject
    ADD CONSTRAINT staff_former_subject_pkey PRIMARY KEY (cognito_sub);

ALTER TABLE ONLY admin.staff
    ADD CONSTRAINT staff_pkey PRIMARY KEY (id);

ALTER TABLE ONLY admin.staff_role
    ADD CONSTRAINT staff_role_one_per_staff UNIQUE (staff_id);

ALTER TABLE ONLY admin.staff_role
    ADD CONSTRAINT staff_role_pkey PRIMARY KEY (staff_id, role_key);

ALTER TABLE ONLY admin.team_check
    ADD CONSTRAINT team_check_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.analytics_deletion
    ADD CONSTRAINT analytics_deletion_pkey PRIMARY KEY (customer_id);

ALTER TABLE ONLY public.attribute_allowed_value
    ADD CONSTRAINT attribute_allowed_value_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.attribute_definition
    ADD CONSTRAINT attribute_definition_key_key UNIQUE (key);

ALTER TABLE ONLY public.attribute_definition
    ADD CONSTRAINT attribute_definition_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.business_tax
    ADD CONSTRAINT business_tax_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.cart_change_log
    ADD CONSTRAINT cart_change_log_pkey PRIMARY KEY (cart_id, change_id);

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_customer_id_key UNIQUE (customer_id);

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_variant_uq UNIQUE (cart_id, variant_id);

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.cart_saved_item
    ADD CONSTRAINT cart_saved_item_cart_variant_uq UNIQUE (cart_id, variant_id);

ALTER TABLE ONLY public.cart_saved_item
    ADD CONSTRAINT cart_saved_item_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.category_ancestor
    ADD CONSTRAINT category_ancestor_pkey PRIMARY KEY (ancestor_id, category_id);

ALTER TABLE ONLY public.category_attribute
    ADD CONSTRAINT category_attribute_pkey PRIMARY KEY (category_id, attribute_id);

ALTER TABLE ONLY public.category_form
    ADD CONSTRAINT category_form_pkey PRIMARY KEY (category_id, attribute_id);

ALTER TABLE ONLY public.category
    ADD CONSTRAINT category_key_key UNIQUE (key);

ALTER TABLE ONLY public.category
    ADD CONSTRAINT category_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.category_resolved
    ADD CONSTRAINT category_resolved_pkey PRIMARY KEY (category_id);

ALTER TABLE ONLY public.console_tour_state
    ADD CONSTRAINT console_tour_state_pkey PRIMARY KEY (audience, subject);

ALTER TABLE ONLY public.customer_address
    ADD CONSTRAINT customer_address_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer_apple_authorization
    ADD CONSTRAINT customer_apple_authorization_pkey PRIMARY KEY (customer_sub);

ALTER TABLE ONLY public.customer_closure_request
    ADD CONSTRAINT customer_closure_request_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer
    ADD CONSTRAINT customer_cognito_sub_key UNIQUE (cognito_sub);

ALTER TABLE ONLY public.customer
    ADD CONSTRAINT customer_email_key UNIQUE (email);

ALTER TABLE ONLY public.customer
    ADD CONSTRAINT customer_email_unsubscribe_token_key UNIQUE (email_unsubscribe_token);

ALTER TABLE ONLY public.customer_list_entry
    ADD CONSTRAINT customer_list_entry_pkey PRIMARY KEY (list_id, product_id);

ALTER TABLE ONLY public.customer_list
    ADD CONSTRAINT customer_list_owner_uq UNIQUE (id, customer_id);

ALTER TABLE ONLY public.customer_list
    ADD CONSTRAINT customer_list_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer_marketing_consent
    ADD CONSTRAINT customer_marketing_consent_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer_notification_choice
    ADD CONSTRAINT customer_notification_choice_pkey PRIMARY KEY (customer_id, category, channel);

ALTER TABLE ONLY public.customer
    ADD CONSTRAINT customer_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer_saved_item
    ADD CONSTRAINT customer_saved_item_pkey PRIMARY KEY (customer_id, product_id);

ALTER TABLE ONLY public.customer
    ADD CONSTRAINT customer_stripe_customer_id_key UNIQUE (stripe_customer_id);

ALTER TABLE ONLY public.delivery_attempt
    ADD CONSTRAINT delivery_attempt_change_uq UNIQUE (change_id);

ALTER TABLE ONLY public.delivery_attempt
    ADD CONSTRAINT delivery_attempt_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_attempt
    ADD CONSTRAINT delivery_attempt_stop_uq UNIQUE (stop_id);

ALTER TABLE ONLY public.delivery_closed_date
    ADD CONSTRAINT delivery_closed_date_pkey PRIMARY KEY (day);

ALTER TABLE ONLY public.delivery_distance_band
    ADD CONSTRAINT delivery_distance_band_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_distance_band
    ADD CONSTRAINT delivery_distance_band_uq UNIQUE (plan_id, upper_km);

ALTER TABLE ONLY public.delivery_fee_plan
    ADD CONSTRAINT delivery_fee_plan_name_key UNIQUE (name);

ALTER TABLE ONLY public.delivery_fee_plan
    ADD CONSTRAINT delivery_fee_plan_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_proof
    ADD CONSTRAINT delivery_proof_change_uq UNIQUE (change_id);

ALTER TABLE ONLY public.delivery_proof
    ADD CONSTRAINT delivery_proof_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_proof
    ADD CONSTRAINT delivery_proof_stop_uq UNIQUE (stop_id);

ALTER TABLE ONLY public.delivery_run
    ADD CONSTRAINT delivery_run_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_run
    ADD CONSTRAINT delivery_run_slot_uq UNIQUE (run_date, run_time);

ALTER TABLE ONLY public.delivery_run_waiting
    ADD CONSTRAINT delivery_run_waiting_pkey PRIMARY KEY (run_id, order_id);

ALTER TABLE ONLY public.delivery_settings
    ADD CONSTRAINT delivery_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_weight_band
    ADD CONSTRAINT delivery_weight_band_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_weight_band
    ADD CONSTRAINT delivery_weight_band_uq UNIQUE (plan_id, upper_grams);

ALTER TABLE ONLY public.delivery_zone_postcode
    ADD CONSTRAINT delivery_zone_postcode_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.delivery_zone_postcode
    ADD CONSTRAINT delivery_zone_postcode_postcode_key UNIQUE (postcode);

ALTER TABLE ONLY public.device_token
    ADD CONSTRAINT device_token_fcm_token_key UNIQUE (fcm_token);

ALTER TABLE ONLY public.device_token
    ADD CONSTRAINT device_token_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.driver
    ADD CONSTRAINT driver_cognito_sub_key UNIQUE (cognito_sub);

ALTER TABLE ONLY public.driver_duty_session
    ADD CONSTRAINT driver_duty_session_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.driver_erasure_hold
    ADD CONSTRAINT driver_erasure_hold_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.driver_erasure
    ADD CONSTRAINT driver_erasure_pkey PRIMARY KEY (driver_id, stage);

ALTER TABLE ONLY public.driver
    ADD CONSTRAINT driver_former_number_key UNIQUE (former_number);

ALTER TABLE ONLY public.driver_location
    ADD CONSTRAINT driver_location_pkey PRIMARY KEY (driver_id);

ALTER TABLE ONLY public.driver_pin
    ADD CONSTRAINT driver_pin_pkey PRIMARY KEY (driver_id);

ALTER TABLE ONLY public.driver
    ADD CONSTRAINT driver_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.driver
    ADD CONSTRAINT driver_work_email_key UNIQUE (work_email);

ALTER TABLE ONLY public.email_delivery_event
    ADD CONSTRAINT email_delivery_event_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.email_delivery_status
    ADD CONSTRAINT email_delivery_status_pkey PRIMARY KEY (address);

ALTER TABLE ONLY public.erased_barred_fingerprint
    ADD CONSTRAINT erased_barred_fingerprint_key UNIQUE (kind, digest);

ALTER TABLE ONLY public.erased_barred_fingerprint
    ADD CONSTRAINT erased_barred_fingerprint_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback_note
    ADD CONSTRAINT feedback_note_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback_reply
    ADD CONSTRAINT feedback_reply_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback_submission
    ADD CONSTRAINT feedback_submission_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.feedback_submission
    ADD CONSTRAINT feedback_submission_reference_code_key UNIQUE (reference_code);

ALTER TABLE ONLY public.fulfillment_event
    ADD CONSTRAINT fulfillment_event_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fulfillment_item
    ADD CONSTRAINT fulfillment_item_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fulfillment_item
    ADD CONSTRAINT fulfillment_item_shop_fulfillment_id_order_item_id_key UNIQUE (shop_fulfillment_id, order_item_id);

ALTER TABLE ONLY public.fulfillment_note
    ADD CONSTRAINT fulfillment_note_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fulfillment_tag
    ADD CONSTRAINT fulfillment_tag_pkey PRIMARY KEY (shop_fulfillment_id, tag);

ALTER TABLE ONLY public.home_hero_slide
    ADD CONSTRAINT home_hero_slide_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.home_hero_slide
    ADD CONSTRAINT home_hero_slide_position_key UNIQUE ("position") DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY public.housekeeping_run
    ADD CONSTRAINT housekeeping_run_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.housekeeping_settings_change
    ADD CONSTRAINT housekeeping_settings_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.housekeeping_settings
    ADD CONSTRAINT housekeeping_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.insights_dirty
    ADD CONSTRAINT insights_dirty_pkey PRIMARY KEY (shop_id, bucket_start);

ALTER TABLE ONLY public.insights_state
    ADD CONSTRAINT insights_state_pkey PRIMARY KEY (shop_id);

ALTER TABLE ONLY public.label_print
    ADD CONSTRAINT label_print_once UNIQUE (change_id, parcel_id);

ALTER TABLE ONLY public.label_print
    ADD CONSTRAINT label_print_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.label_read
    ADD CONSTRAINT label_read_client_uq UNIQUE (client_read_id);

ALTER TABLE ONLY public.label_read
    ADD CONSTRAINT label_read_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.locality
    ADD CONSTRAINT locality_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.locality
    ADD CONSTRAINT locality_triple_uq UNIQUE (name, state, postcode);

ALTER TABLE ONLY public.media_rendition
    ADD CONSTRAINT media_rendition_pkey PRIMARY KEY (storage_key);

ALTER TABLE ONLY public.message_audience
    ADD CONSTRAINT message_audience_pkey PRIMARY KEY (message_id, audience);

ALTER TABLE ONLY public.message_automation_event
    ADD CONSTRAINT message_automation_event_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.message_automation
    ADD CONSTRAINT message_automation_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.message_automation_recipient
    ADD CONSTRAINT message_automation_recipient_once UNIQUE (automation_id, customer_id, occurrence_key);

ALTER TABLE ONLY public.message_automation_run
    ADD CONSTRAINT message_automation_run_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.message_event
    ADD CONSTRAINT message_event_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.message
    ADD CONSTRAINT message_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.newsletter_subscriber
    ADD CONSTRAINT newsletter_subscriber_email_key UNIQUE (email);

ALTER TABLE ONLY public.newsletter_subscriber
    ADD CONSTRAINT newsletter_subscriber_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification_badge_correction
    ADD CONSTRAINT notification_badge_correction_pkey PRIMARY KEY (recipient_sub, audience);

ALTER TABLE ONLY public.notification_badge_sweep
    ADD CONSTRAINT notification_badge_sweep_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification
    ADD CONSTRAINT notification_dedupe_key_key UNIQUE (dedupe_key);

ALTER TABLE ONLY public.notification_delivery
    ADD CONSTRAINT notification_delivery_channel_key UNIQUE (notification_id, channel);

ALTER TABLE ONLY public.notification_delivery
    ADD CONSTRAINT notification_delivery_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification
    ADD CONSTRAINT notification_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification_settings_change
    ADD CONSTRAINT notification_settings_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification_settings
    ADD CONSTRAINT notification_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_business_identity
    ADD CONSTRAINT order_business_identity_pkey PRIMARY KEY (order_id);

ALTER TABLE ONLY public.order_delivery_day_change
    ADD CONSTRAINT order_delivery_day_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_delivery_details_change
    ADD CONSTRAINT order_delivery_details_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_order_variant_uq UNIQUE (order_id, variant_id);

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public."order"
    ADD CONSTRAINT order_order_number_key UNIQUE (order_number);

ALTER TABLE ONLY public."order"
    ADD CONSTRAINT order_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_policy
    ADD CONSTRAINT order_policy_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY public.order_promotion
    ADD CONSTRAINT order_promotion_pkey PRIMARY KEY (order_id, promotion_id);

ALTER TABLE ONLY public.package_handover
    ADD CONSTRAINT package_handover_once UNIQUE (change_id, parcel_id);

ALTER TABLE ONLY public.package_handover
    ADD CONSTRAINT package_handover_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.package_parcel
    ADD CONSTRAINT package_parcel_code_uq UNIQUE (parcel_code);

ALTER TABLE ONLY public.package_parcel
    ADD CONSTRAINT package_parcel_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_dispute_event
    ADD CONSTRAINT payment_dispute_event_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_dispute_event
    ADD CONSTRAINT payment_dispute_event_provider_event_id_key UNIQUE (provider_event_id);

ALTER TABLE ONLY public.payment_dispute_movement
    ADD CONSTRAINT payment_dispute_movement_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_dispute_movement
    ADD CONSTRAINT payment_dispute_movement_provider_txn_id_key UNIQUE (provider_txn_id);

ALTER TABLE ONLY public.payment_dispute
    ADD CONSTRAINT payment_dispute_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_dispute
    ADD CONSTRAINT payment_dispute_provider_dispute_id_key UNIQUE (provider_dispute_id);

ALTER TABLE ONLY public.payment
    ADD CONSTRAINT payment_order_id_key UNIQUE (order_id);

ALTER TABLE ONLY public.payment
    ADD CONSTRAINT payment_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment
    ADD CONSTRAINT payment_stripe_payment_intent_id_key UNIQUE (stripe_payment_intent_id);

ALTER TABLE ONLY public.phone_pin_attempt
    ADD CONSTRAINT phone_pin_attempt_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.phone_pin_grant
    ADD CONSTRAINT phone_pin_grant_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.phone_registration_code
    ADD CONSTRAINT phone_registration_code_code_digest_key UNIQUE (code_digest);

ALTER TABLE ONLY public.phone_registration_code
    ADD CONSTRAINT phone_registration_code_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.phone_request_nonce
    ADD CONSTRAINT phone_request_nonce_pkey PRIMARY KEY (phone_key_digest, nonce);

ALTER TABLE ONLY public.phone_session
    ADD CONSTRAINT phone_session_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.points_account
    ADD CONSTRAINT points_account_pkey PRIMARY KEY (customer_id);

ALTER TABLE ONLY public.points_allocation
    ADD CONSTRAINT points_allocation_pkey PRIMARY KEY (debit_entry_id, credit_entry_id);

ALTER TABLE ONLY public.points_entry
    ADD CONSTRAINT points_entry_dedupe_key_key UNIQUE (dedupe_key);

ALTER TABLE ONLY public.points_entry
    ADD CONSTRAINT points_entry_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.points_entry
    ADD CONSTRAINT points_entry_refund_id_key UNIQUE (refund_id);

ALTER TABLE ONLY public.points_expiry_notice
    ADD CONSTRAINT points_expiry_notice_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.points_expiry_notice
    ADD CONSTRAINT points_expiry_notice_uq UNIQUE (customer_id, expiry_date);

ALTER TABLE ONLY public.points_hold
    ADD CONSTRAINT points_hold_pkey PRIMARY KEY (order_id);

ALTER TABLE ONLY public.points_settings_change
    ADD CONSTRAINT points_settings_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.points_settings
    ADD CONSTRAINT points_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_attribute_value
    ADD CONSTRAINT product_attribute_value_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_attribute_value
    ADD CONSTRAINT product_attribute_value_uq UNIQUE NULLS NOT DISTINCT (product_id, attribute_definition_id, variant_id);

ALTER TABLE ONLY public.product_change_media
    ADD CONSTRAINT product_change_media_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_change
    ADD CONSTRAINT product_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_change
    ADD CONSTRAINT product_change_product_uq UNIQUE (product_id);

ALTER TABLE ONLY public.product_gst_change
    ADD CONSTRAINT product_gst_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_id_shop_uq UNIQUE (id, shop_id);

ALTER TABLE ONLY public.product_import
    ADD CONSTRAINT product_import_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_import_row
    ADD CONSTRAINT product_import_row_pkey PRIMARY KEY (import_id, row_number);

ALTER TABLE ONLY public.product_media
    ADD CONSTRAINT product_media_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_option
    ADD CONSTRAINT product_option_id_product_uq UNIQUE (id, product_id);

ALTER TABLE ONLY public.product_option
    ADD CONSTRAINT product_option_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_option
    ADD CONSTRAINT product_option_position_uq UNIQUE (product_id, "position") DEFERRABLE;

ALTER TABLE ONLY public.product_option_value
    ADD CONSTRAINT product_option_value_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_option_value
    ADD CONSTRAINT product_option_value_position_uq UNIQUE (option_id, "position") DEFERRABLE;

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.product_placement
    ADD CONSTRAINT product_placement_pkey PRIMARY KEY (product_id, category_id);

ALTER TABLE ONLY public.product_section
    ADD CONSTRAINT product_section_pkey PRIMARY KEY (product_id, shop_section_id);

ALTER TABLE ONLY public.product_variant
    ADD CONSTRAINT product_variant_code_uq UNIQUE (code);

ALTER TABLE ONLY public.product_variant
    ADD CONSTRAINT product_variant_id_product_uq UNIQUE (id, product_id);

ALTER TABLE ONLY public.product_variant
    ADD CONSTRAINT product_variant_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.promotion_code
    ADD CONSTRAINT promotion_code_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.promotion_customer
    ADD CONSTRAINT promotion_customer_pkey PRIMARY KEY (promotion_id, customer_id);

ALTER TABLE ONLY public.promotion_group
    ADD CONSTRAINT promotion_group_key_key UNIQUE (key);

ALTER TABLE ONLY public.promotion_group_member
    ADD CONSTRAINT promotion_group_member_pkey PRIMARY KEY (group_id, promotion_id);

ALTER TABLE ONLY public.promotion_group
    ADD CONSTRAINT promotion_group_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.promotion_image
    ADD CONSTRAINT promotion_image_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.promotion_image
    ADD CONSTRAINT promotion_image_storage_key_key UNIQUE (storage_key);

ALTER TABLE ONLY public.promotion
    ADD CONSTRAINT promotion_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.promotion_skin
    ADD CONSTRAINT promotion_skin_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.promotion_target
    ADD CONSTRAINT promotion_target_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.promotion_use
    ADD CONSTRAINT promotion_use_once_per_order UNIQUE (order_id, promotion_id);

ALTER TABLE ONLY public.promotion_use
    ADD CONSTRAINT promotion_use_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.receipt_dispatch
    ADD CONSTRAINT receipt_dispatch_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.refund
    ADD CONSTRAINT refund_idempotency_key_key UNIQUE (idempotency_key);

ALTER TABLE ONLY public.refund_line
    ADD CONSTRAINT refund_line_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.refund_line
    ADD CONSTRAINT refund_line_refund_id_order_item_id_key UNIQUE (refund_id, order_item_id);

ALTER TABLE ONLY public.refund
    ADD CONSTRAINT refund_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.refund
    ADD CONSTRAINT refund_provider_refund_id_key UNIQUE (provider_refund_id);

ALTER TABLE ONLY public.refund_request_item
    ADD CONSTRAINT refund_request_item_pkey PRIMARY KEY (request_id, order_item_id);

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.review_access_change
    ADD CONSTRAINT review_access_change_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.review_access
    ADD CONSTRAINT review_access_pkey PRIMARY KEY (set_key);

ALTER TABLE ONLY public.review_account
    ADD CONSTRAINT review_account_customer_id_key UNIQUE (customer_id);

ALTER TABLE ONLY public.review_account
    ADD CONSTRAINT review_account_driver_id_key UNIQUE (driver_id);

ALTER TABLE ONLY public.review_account
    ADD CONSTRAINT review_account_pkey PRIMARY KEY (slot);

ALTER TABLE ONLY public.review_demo_set
    ADD CONSTRAINT review_demo_set_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.review_driver_code
    ADD CONSTRAINT review_driver_code_pkey PRIMARY KEY (set_key);

ALTER TABLE ONLY public.review_phone_code
    ADD CONSTRAINT review_phone_code_code_digest_key UNIQUE (code_digest);

ALTER TABLE ONLY public.review_phone_code
    ADD CONSTRAINT review_phone_code_pkey PRIMARY KEY (set_key);

ALTER TABLE ONLY public.review_upkeep_state
    ADD CONSTRAINT review_upkeep_state_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.route
    ADD CONSTRAINT route_number_uq UNIQUE (run_id, number);

ALTER TABLE ONLY public.route
    ADD CONSTRAINT route_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.route_stop
    ADD CONSTRAINT route_stop_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.route_stop
    ADD CONSTRAINT route_stop_seq_uq UNIQUE (route_id, seq) DEFERRABLE;

ALTER TABLE ONLY public.shared_phone
    ADD CONSTRAINT shared_phone_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.shop_attention_state
    ADD CONSTRAINT shop_attention_state_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.shop_attention_state
    ADD CONSTRAINT shop_attention_state_uq UNIQUE (shop_id, kind, subject_key);

ALTER TABLE ONLY public.shop_closed_day
    ADD CONSTRAINT shop_closed_day_pkey PRIMARY KEY (shop_id, day);

ALTER TABLE ONLY public.shop
    ADD CONSTRAINT shop_code_key UNIQUE (code);

ALTER TABLE ONLY public.shop_fulfillment
    ADD CONSTRAINT shop_fulfillment_order_id_shop_id_key UNIQUE (order_id, shop_id);

ALTER TABLE ONLY public.shop_fulfillment
    ADD CONSTRAINT shop_fulfillment_package_code_uq UNIQUE (package_code);

ALTER TABLE ONLY public.shop_fulfillment
    ADD CONSTRAINT shop_fulfillment_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.shop_picker_day
    ADD CONSTRAINT shop_picker_day_pkey PRIMARY KEY (shop_id, local_date, staff_id);

ALTER TABLE ONLY public.shop
    ADD CONSTRAINT shop_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.shop_product_pair_day
    ADD CONSTRAINT shop_product_pair_day_pkey PRIMARY KEY (shop_id, local_date, product_a, product_b);

ALTER TABLE ONLY public.shop_product_sales_day
    ADD CONSTRAINT shop_product_sales_day_pkey PRIMARY KEY (shop_id, local_date, product_id);

ALTER TABLE ONLY public.shop_role
    ADD CONSTRAINT shop_role_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.shop_sales_hour
    ADD CONSTRAINT shop_sales_hour_pkey PRIMARY KEY (shop_id, bucket_start);

ALTER TABLE ONLY public.shop_section
    ADD CONSTRAINT shop_section_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.shop_section
    ADD CONSTRAINT shop_section_shop_id_name_key UNIQUE (shop_id, name);

ALTER TABLE ONLY public.shop_staff
    ADD CONSTRAINT shop_staff_cognito_sub_key UNIQUE (cognito_sub);

ALTER TABLE ONLY public.shop_staff
    ADD CONSTRAINT shop_staff_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.shop_staff_role
    ADD CONSTRAINT shop_staff_role_pkey PRIMARY KEY (staff_id, role_key);

ALTER TABLE ONLY public.shop_stock_settings
    ADD CONSTRAINT shop_stock_settings_pkey PRIMARY KEY (shop_id);

ALTER TABLE ONLY public.stock_movement
    ADD CONSTRAINT stock_movement_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.stripe_event
    ADD CONSTRAINT stripe_event_pkey PRIMARY KEY (event_id);

ALTER TABLE ONLY public.tax_document
    ADD CONSTRAINT tax_document_number_uq UNIQUE (number);

ALTER TABLE ONLY public.tax_document
    ADD CONSTRAINT tax_document_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicle_check
    ADD CONSTRAINT vehicle_check_change_id_key UNIQUE (change_id);

ALTER TABLE ONLY public.vehicle_check
    ADD CONSTRAINT vehicle_check_once_a_day UNIQUE (driver_id, vehicle_id, local_date);

ALTER TABLE ONLY public.vehicle_check
    ADD CONSTRAINT vehicle_check_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicle_holding
    ADD CONSTRAINT vehicle_holding_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicle
    ADD CONSTRAINT vehicle_pkey PRIMARY KEY (id);

CREATE INDEX audit_log_actor_idx ON admin.audit_log USING btree (actor_sub, created_at DESC);

CREATE INDEX audit_log_target_idx ON admin.audit_log USING btree (target_type, target_id, created_at DESC);

CREATE INDEX staff_attention_idx ON admin.staff USING btree (id) WHERE (sign_in_issue IS NOT NULL);

CREATE INDEX staff_former_subject_staff_idx ON admin.staff_former_subject USING btree (staff_id);

CREATE INDEX staff_status_name_idx ON admin.staff USING btree (status, lower(COALESCE(name, (email)::text)), id);

CREATE INDEX analytics_deletion_pending_idx ON public.analytics_deletion USING btree (requested_at) WHERE (accepted_at IS NULL);

CREATE INDEX attribute_allowed_value_attr_idx ON public.attribute_allowed_value USING btree (attribute_definition_id);

CREATE UNIQUE INDEX attribute_allowed_value_label_uq ON public.attribute_allowed_value USING btree (attribute_definition_id, lower(label));

CREATE UNIQUE INDEX attribute_definition_name_uq ON public.attribute_definition USING btree (lower(name));

CREATE INDEX cart_change_log_applied_idx ON public.cart_change_log USING btree (applied_at);

CREATE INDEX cart_item_cart_idx ON public.cart_item USING btree (cart_id);

CREATE INDEX cart_item_product_idx ON public.cart_item USING btree (product_id);

CREATE INDEX cart_item_variant_idx ON public.cart_item USING btree (variant_id);

CREATE INDEX cart_saved_item_cart_idx ON public.cart_saved_item USING btree (cart_id);

CREATE INDEX cart_saved_item_product_idx ON public.cart_saved_item USING btree (product_id);

CREATE INDEX cart_saved_item_variant_idx ON public.cart_saved_item USING btree (variant_id);

CREATE INDEX category_ancestor_category_idx ON public.category_ancestor USING btree (category_id);

CREATE INDEX category_attribute_attribute_idx ON public.category_attribute USING btree (attribute_id);

CREATE INDEX category_form_attribute_idx ON public.category_form USING btree (attribute_id);

CREATE INDEX category_parent_position_idx ON public.category USING btree (parent_id, "position");

CREATE UNIQUE INDEX category_sibling_name_uq ON public.category USING btree (parent_id, lower(name)) NULLS NOT DISTINCT WHERE (status = 'active'::text);

CREATE INDEX closure_due_idx ON public.customer_closure_request USING btree (erase_after) WHERE ((cancelled_at IS NULL) AND (erased_at IS NULL));

CREATE INDEX customer_address_customer_idx ON public.customer_address USING btree (customer_id);

CREATE UNIQUE INDEX customer_address_default_uq ON public.customer_address USING btree (customer_id) WHERE is_default;

CREATE INDEX customer_closure_request_erase_after_idx ON public.customer_closure_request USING btree (erase_after) WHERE (cancelled_at IS NULL);

CREATE UNIQUE INDEX customer_closure_request_live_idx ON public.customer_closure_request USING btree (customer_id) WHERE (cancelled_at IS NULL);

CREATE INDEX customer_created_id_idx ON public.customer USING btree (created_at DESC, id DESC);

CREATE INDEX customer_email_trgm_idx ON public.customer USING gin (((email)::text) public.gin_trgm_ops);

CREATE UNIQUE INDEX customer_list_default_uq ON public.customer_list USING btree (customer_id) WHERE is_default;

CREATE INDEX customer_list_entry_list_idx ON public.customer_list_entry USING btree (list_id, added_at DESC);

CREATE INDEX customer_list_entry_saved_idx ON public.customer_list_entry USING btree (customer_id, product_id);

CREATE UNIQUE INDEX customer_list_name_uq ON public.customer_list USING btree (customer_id, lower(name)) WHERE (NOT is_default);

CREATE INDEX customer_marketing_consent_latest_idx ON public.customer_marketing_consent USING btree (customer_id, channel, category, created_at DESC);

CREATE INDEX customer_marketing_consent_message_idx ON public.customer_marketing_consent USING btree (message_id) WHERE (message_id IS NOT NULL);

CREATE INDEX customer_saved_item_customer_idx ON public.customer_saved_item USING btree (customer_id, saved_at DESC);

CREATE INDEX customer_saved_item_product_idx ON public.customer_saved_item USING btree (product_id);

CREATE INDEX customer_saved_item_variant_idx ON public.customer_saved_item USING btree (variant_id);

CREATE INDEX delivery_attempt_order_idx ON public.delivery_attempt USING btree (order_id, failed_at);

CREATE UNIQUE INDEX delivery_distance_band_open_uq ON public.delivery_distance_band USING btree (plan_id) WHERE (upper_km IS NULL);

CREATE UNIQUE INDEX delivery_fee_plan_one_active_uq ON public.delivery_fee_plan USING btree (kind) WHERE is_active;

CREATE INDEX delivery_proof_captured_idx ON public.delivery_proof USING btree (captured_at DESC);

CREATE INDEX delivery_run_due_idx ON public.delivery_run USING btree (run_date, run_time) WHERE (status = 'scheduled'::text);

CREATE INDEX delivery_run_waiting_order_idx ON public.delivery_run_waiting USING btree (order_id, created_at DESC);

CREATE INDEX delivery_weight_band_plan_idx ON public.delivery_weight_band USING btree (plan_id, upper_grams);

CREATE INDEX delivery_zone_postcode_prefix_idx ON public.delivery_zone_postcode USING btree (postcode text_pattern_ops);

CREATE INDEX device_token_subject_idx ON public.device_token USING btree (subject_sub, audience);

CREATE INDEX driver_duty_session_driver_idx ON public.driver_duty_session USING btree (driver_id);

CREATE UNIQUE INDEX driver_duty_session_open_uq ON public.driver_duty_session USING btree (driver_id) WHERE (ended_at IS NULL);

CREATE UNIQUE INDEX driver_erasure_hold_open_uq ON public.driver_erasure_hold USING btree (driver_id) WHERE (released_at IS NULL);

CREATE INDEX driver_erasure_pending_idx ON public.driver_erasure USING btree (requested_at) WHERE (done_at IS NULL);

CREATE INDEX driver_name_trgm_idx ON public.driver USING gin (name public.gin_trgm_ops);

CREATE INDEX driver_register_idx ON public.driver USING btree (name, id);

CREATE INDEX driver_status_idx ON public.driver USING btree (status);

CREATE INDEX email_delivery_event_address_idx ON public.email_delivery_event USING btree (address, occurred_at DESC);

CREATE UNIQUE INDEX email_delivery_event_idem_idx ON public.email_delivery_event USING btree (message_id, event_type, address);

CREATE INDEX email_delivery_status_attention_idx ON public.email_delivery_status USING btree (last_event_at DESC) WHERE (state <> 'reachable'::text);

CREATE INDEX feedback_note_submission_idx ON public.feedback_note USING btree (submission_id, created_at);

CREATE INDEX feedback_reply_submission_idx ON public.feedback_reply USING btree (submission_id, sent_at);

CREATE INDEX feedback_submission_category_idx ON public.feedback_submission USING btree (category);

CREATE INDEX feedback_submission_created_idx ON public.feedback_submission USING btree (created_at DESC);

CREATE INDEX feedback_submission_email_idx ON public.feedback_submission USING btree (submitter_email);

CREATE INDEX feedback_submission_message_trgm_idx ON public.feedback_submission USING gin (message public.gin_trgm_ops);

CREATE INDEX feedback_submission_source_key_idx ON public.feedback_submission USING btree (source_key, created_at DESC) WHERE (source_key IS NOT NULL);

CREATE INDEX feedback_submission_status_idx ON public.feedback_submission USING btree (status);

CREATE INDEX fulfillment_event_actor_idx ON public.fulfillment_event USING btree (actor_staff_id);

CREATE INDEX fulfillment_event_portion_idx ON public.fulfillment_event USING btree (shop_fulfillment_id, occurred_at DESC);

CREATE INDEX fulfillment_item_order_item_idx ON public.fulfillment_item USING btree (order_item_id);

CREATE INDEX fulfillment_item_portion_idx ON public.fulfillment_item USING btree (shop_fulfillment_id);

CREATE INDEX fulfillment_note_portion_idx ON public.fulfillment_note USING btree (shop_fulfillment_id, created_at DESC);

CREATE INDEX fulfillment_tag_tag_idx ON public.fulfillment_tag USING btree (tag);

CREATE INDEX housekeeping_run_job_idx ON public.housekeeping_run USING btree (job, started_at DESC);

CREATE INDEX insights_dirty_marked_idx ON public.insights_dirty USING btree (marked_at);

CREATE INDEX label_print_parcel_idx ON public.label_print USING btree (parcel_id);

CREATE INDEX label_read_parcel_idx ON public.label_read USING btree (parcel_id);

CREATE INDEX label_read_received_idx ON public.label_read USING btree (received_at);

CREATE INDEX label_read_refused_idx ON public.label_read USING btree (server_outcome) WHERE (server_outcome <> 'accepted'::text);

CREATE INDEX locality_name_prefix_idx ON public.locality USING btree (lower(name) text_pattern_ops);

CREATE INDEX locality_postcode_idx ON public.locality USING btree (postcode);

CREATE INDEX message_automation_due_idx ON public.message_automation USING btree (next_run_at) WHERE (status = 'active'::text);

CREATE INDEX message_automation_event_idx ON public.message_automation_event USING btree (automation_id, created_at DESC);

CREATE INDEX message_automation_idx ON public.message USING btree (automation_id) WHERE (automation_id IS NOT NULL);

CREATE INDEX message_automation_list_idx ON public.message_automation USING btree (created_at DESC, id DESC);

CREATE INDEX message_automation_recipient_customer_idx ON public.message_automation_recipient USING btree (customer_id);

CREATE INDEX message_automation_recipient_run_idx ON public.message_automation_recipient USING btree (run_id);

CREATE INDEX message_automation_run_idx ON public.message_automation_run USING btree (automation_id, ran_at DESC);

CREATE INDEX message_due_idx ON public.message USING btree (send_at) WHERE (status = 'scheduled'::text);

CREATE INDEX message_event_idx ON public.message_event USING btree (message_id, created_at DESC);

CREATE INDEX message_list_idx ON public.message USING btree (created_at DESC, id DESC);

CREATE INDEX message_sending_idx ON public.message USING btree (id) WHERE (status = 'sending'::text);

CREATE INDEX notification_badge_correction_due_idx ON public.notification_badge_correction USING btree (requested_at);

CREATE INDEX notification_delivery_pending_idx ON public.notification_delivery USING btree (priority, created_at) WHERE (status = 'pending'::text);

CREATE INDEX notification_delivery_retention_idx ON public.notification_delivery USING btree (created_at);

CREATE INDEX notification_expiring_unseen_idx ON public.notification USING btree (expires_at) WHERE ((seen_at IS NULL) AND (archived_at IS NULL) AND (expires_at IS NOT NULL));

CREATE INDEX notification_marketing_idx ON public.notification USING btree (recipient_sub, created_at) WHERE (category = ANY (ARRAY['offers'::text, 'news'::text]));

CREATE INDEX notification_message_idx ON public.notification USING btree (message_id) WHERE (message_id IS NOT NULL);

CREATE INDEX notification_recipient_idx ON public.notification USING btree (recipient_sub, audience, created_at DESC) WHERE (archived_at IS NULL);

CREATE INDEX notification_retention_idx ON public.notification USING btree (audience, created_at);

CREATE INDEX notification_unseen_idx ON public.notification USING btree (recipient_sub, audience) WHERE ((seen_at IS NULL) AND (archived_at IS NULL));

CREATE INDEX order_could_not_deliver_idx ON public."order" USING btree (could_not_deliver_at) WHERE (could_not_deliver_at IS NOT NULL);

CREATE INDEX order_created_id_idx ON public."order" USING btree (created_at DESC, id DESC);

CREATE INDEX order_customer_created_idx ON public."order" USING btree (customer_id, created_at DESC);

CREATE INDEX order_delivery_day_change_order_idx ON public.order_delivery_day_change USING btree (order_id, created_at);

CREATE INDEX order_delivery_day_load_idx ON public."order" USING btree (delivery_date) WHERE ((delivery_type = 'effy'::text) AND (status = ANY (ARRAY['pending_payment'::text, 'paid'::text])) AND (review IS NULL));

CREATE INDEX order_delivery_details_change_order_idx ON public.order_delivery_details_change USING btree (order_id, created_at);

CREATE INDEX order_delivery_type_idx ON public."order" USING btree (delivery_type, placed_at DESC) WHERE (delivery_type IS NOT NULL);

CREATE INDEX order_item_order_idx ON public.order_item USING btree (order_id);

CREATE INDEX order_item_shop_idx ON public.order_item USING btree (shop_id);

CREATE INDEX order_item_variant_idx ON public.order_item USING btree (variant_id);

CREATE INDEX order_number_trgm_idx ON public."order" USING gin (order_number public.gin_trgm_ops);

CREATE INDEX order_review_idx ON public."order" USING btree (review, placed_at) WHERE (review IS NOT NULL);

CREATE INDEX order_status_idx ON public."order" USING btree (status);

CREATE INDEX order_unpaid_idx ON public."order" USING btree (updated_at) WHERE (status = 'pending_payment'::text);

CREATE INDEX package_handover_package_idx ON public.package_handover USING btree (shop_fulfillment_id);

CREATE INDEX package_handover_parcel_idx ON public.package_handover USING btree (parcel_id);

CREATE INDEX package_handover_route_idx ON public.package_handover USING btree (route_id) WHERE (route_id IS NOT NULL);

CREATE UNIQUE INDEX package_parcel_live_seq_uq ON public.package_parcel USING btree (shop_fulfillment_id, seq) WHERE (voided_at IS NULL);

CREATE INDEX package_parcel_package_idx ON public.package_parcel USING btree (shop_fulfillment_id);

CREATE INDEX payment_dispute_event_dispute_idx ON public.payment_dispute_event USING btree (dispute_id, occurred_at);

CREATE INDEX payment_dispute_movement_day_idx ON public.payment_dispute_movement USING btree (occurred_at);

CREATE INDEX payment_dispute_open_idx ON public.payment_dispute USING btree (status, evidence_due_by) WHERE (ended_at IS NULL);

CREATE INDEX payment_dispute_order_idx ON public.payment_dispute USING btree (order_id);

CREATE INDEX payment_order_idx ON public.payment USING btree (order_id);

CREATE INDEX phone_pin_attempt_phone_at_idx ON public.phone_pin_attempt USING btree (phone_id, at DESC);

CREATE INDEX phone_pin_grant_driver_at_idx ON public.phone_pin_grant USING btree (driver_id, at DESC);

CREATE INDEX phone_session_driver_started_idx ON public.phone_session USING btree (driver_id, started_at DESC);

CREATE INDEX phone_session_open_idx ON public.phone_session USING btree (phone_id) WHERE (ended_at IS NULL);

CREATE INDEX phone_session_phone_started_idx ON public.phone_session USING btree (phone_id, started_at DESC);

CREATE INDEX points_allocation_credit_idx ON public.points_allocation USING btree (credit_entry_id);

CREATE INDEX points_entry_history_idx ON public.points_entry USING btree (customer_id, created_at DESC, id DESC);

CREATE INDEX points_entry_lots_idx ON public.points_entry USING btree (customer_id, expires_at) WHERE (points > 0);

CREATE INDEX points_entry_order_idx ON public.points_entry USING btree (order_id) WHERE (order_id IS NOT NULL);

CREATE UNIQUE INDEX points_entry_spent_uq ON public.points_entry USING btree (order_id) WHERE (kind = 'spent'::text);

CREATE INDEX points_hold_customer_idx ON public.points_hold USING btree (customer_id) WHERE (state = 'held'::text);

CREATE INDEX points_settings_change_at_idx ON public.points_settings_change USING btree (changed_at DESC);

CREATE INDEX product_active_brand_idx ON public.product USING btree (brand) WHERE (status = 'active'::text);

CREATE INDEX product_attribute_value_base_idx ON public.product_attribute_value USING btree (attribute_definition_id, value_base) WHERE (value_base IS NOT NULL);

CREATE INDEX product_attribute_value_def_product_idx ON public.product_attribute_value USING btree (attribute_definition_id, product_id);

CREATE INDEX product_attribute_value_options_idx ON public.product_attribute_value USING gin (allowed_value_ids);

CREATE INDEX product_attribute_value_product_idx ON public.product_attribute_value USING btree (product_id);

CREATE INDEX product_attribute_value_variant_idx ON public.product_attribute_value USING btree (variant_id) WHERE (variant_id IS NOT NULL);

CREATE INDEX product_brand_trgm_idx ON public.product USING gin (brand public.gin_trgm_ops);

CREATE INDEX product_change_media_change_idx ON public.product_change_media USING btree (change_id);

CREATE UNIQUE INDEX product_change_media_primary_uq ON public.product_change_media USING btree (change_id) WHERE is_primary;

CREATE INDEX product_change_queue_idx ON public.product_change USING btree (submitted_at) WHERE (state = 'in_review'::text);

CREATE INDEX product_change_shop_idx ON public.product_change USING btree (shop_id);

CREATE INDEX product_gst_change_product_idx ON public.product_gst_change USING btree (product_id);

CREATE INDEX product_held_idx ON public.product USING btree (held_at) WHERE (held_at IS NOT NULL);

CREATE INDEX product_import_created_idx ON public.product_import USING btree (created_at DESC);

CREATE INDEX product_import_idx ON public.product USING btree (import_id) WHERE (import_id IS NOT NULL);

CREATE INDEX product_import_row_product_idx ON public.product_import_row USING btree (product_id) WHERE (product_id IS NOT NULL);

CREATE INDEX product_import_sha_idx ON public.product_import USING btree (shop_id, file_sha256);

CREATE INDEX product_import_shop_idx ON public.product_import USING btree (shop_id, created_at DESC);

CREATE INDEX product_in_review_idx ON public.product USING btree (submitted_at) WHERE (review_state = 'in_review'::text);

CREATE INDEX product_list_price_idx ON public.product USING btree (status, list_price_amount, id);

CREATE INDEX product_margin_not_set_idx ON public.product USING btree (shop_id) WHERE ((approved_at IS NOT NULL) AND (margin_kind IS NULL));

CREATE UNIQUE INDEX product_media_primary_uq ON public.product_media USING btree (product_id) WHERE is_primary;

CREATE INDEX product_media_product_idx ON public.product_media USING btree (product_id);

CREATE INDEX product_name_trgm_idx ON public.product USING gin (name public.gin_trgm_ops);

CREATE UNIQUE INDEX product_option_attribute_uq ON public.product_option USING btree (product_id, attribute_id) WHERE (attribute_id IS NOT NULL);

CREATE INDEX product_option_value_allowed_idx ON public.product_option_value USING btree (allowed_value_id) WHERE (allowed_value_id IS NOT NULL);

CREATE UNIQUE INDEX product_option_value_allowed_uq ON public.product_option_value USING btree (option_id, allowed_value_id) WHERE (allowed_value_id IS NOT NULL);

CREATE UNIQUE INDEX product_option_value_uq ON public.product_option_value USING btree (option_id, lower(value));

CREATE INDEX product_placement_category_idx ON public.product_placement USING btree (category_id);

CREATE INDEX product_primary_category_id_idx ON public.product USING btree (primary_category_id);

CREATE INDEX product_search_trgm_idx ON public.product USING gin (lower(((((name || ' '::text) || COALESCE(brand, ''::text)) || ' '::text) || short_description)) public.gin_trgm_ops);

CREATE INDEX product_section_section_idx ON public.product_section USING btree (shop_section_id);

CREATE INDEX product_shop_created_idx ON public.product USING btree (shop_id, created_at DESC);

CREATE INDEX product_shop_id_idx ON public.product USING btree (shop_id);

CREATE INDEX product_shop_status_idx ON public.product USING btree (shop_id, status);

CREATE INDEX product_updated_idx ON public.product USING btree (updated_at DESC, id);

CREATE INDEX product_variant_active_idx ON public.product_variant USING btree (product_id) WHERE (state = 'active'::text);

CREATE UNIQUE INDEX product_variant_combination_uq ON public.product_variant USING btree (product_id, option1_value_id, option2_value_id) NULLS NOT DISTINCT WHERE (state <> 'removed'::text);

CREATE INDEX product_variant_gtin_idx ON public.product_variant USING btree (gtin) WHERE (gtin IS NOT NULL);

CREATE INDEX product_variant_low_stock_idx ON public.product_variant USING btree (shop_id, stock_on_hand) WHERE stock_tracked;

CREATE INDEX product_variant_media_idx ON public.product_variant USING btree (media_id);

CREATE INDEX product_variant_option1_idx ON public.product_variant USING btree (option1_value_id);

CREATE INDEX product_variant_option2_idx ON public.product_variant USING btree (option2_value_id);

CREATE INDEX product_variant_product_idx ON public.product_variant USING btree (product_id, "position");

CREATE INDEX product_variant_shop_idx ON public.product_variant USING btree (shop_id);

CREATE UNIQUE INDEX product_variant_shop_sku_uq ON public.product_variant USING btree (shop_id, lower(sku)) WHERE ((sku IS NOT NULL) AND (state <> 'removed'::text));

CREATE INDEX product_variant_sku_lower_idx ON public.product_variant USING btree (lower(sku)) WHERE ((sku IS NOT NULL) AND (state <> 'removed'::text));

CREATE INDEX product_variant_sku_trgm_idx ON public.product_variant USING gin (sku public.gin_trgm_ops) WHERE (sku IS NOT NULL);

CREATE UNIQUE INDEX promotion_code_code_uq ON public.promotion_code USING btree (upper(code));

CREATE UNIQUE INDEX promotion_code_one_shared_uq ON public.promotion_code USING btree (promotion_id) WHERE (NOT single_use);

CREATE INDEX promotion_code_promotion_idx ON public.promotion_code USING btree (promotion_id);

CREATE INDEX promotion_customer_customer_idx ON public.promotion_customer USING btree (customer_id);

CREATE INDEX promotion_group_member_promotion_idx ON public.promotion_group_member USING btree (promotion_id);

CREATE INDEX promotion_group_member_skin_idx ON public.promotion_group_member USING btree (skin_id) WHERE (skin_id IS NOT NULL);

CREATE INDEX promotion_image_promotion_idx ON public.promotion_image USING btree (promotion_id, "position");

CREATE INDEX promotion_link_category_idx ON public.promotion USING btree (link_category_id) WHERE (link_category_id IS NOT NULL);

CREATE INDEX promotion_link_product_idx ON public.promotion USING btree (link_product_id) WHERE (link_product_id IS NOT NULL);

CREATE INDEX promotion_live_idx ON public.promotion USING btree (trigger) WHERE ((published_at IS NOT NULL) AND (archived_at IS NULL));

CREATE UNIQUE INDEX promotion_skin_name_key ON public.promotion_skin USING btree (lower(btrim(name)));

CREATE UNIQUE INDEX promotion_skin_one_classic ON public.promotion_skin USING btree ((true)) WHERE (layout = 'classic'::text);

CREATE UNIQUE INDEX promotion_target_brand_uq ON public.promotion_target USING btree (promotion_id, lower(btrim(brand))) WHERE (brand IS NOT NULL);

CREATE UNIQUE INDEX promotion_target_category_uq ON public.promotion_target USING btree (promotion_id, category_id) WHERE (category_id IS NOT NULL);

CREATE UNIQUE INDEX promotion_target_product_uq ON public.promotion_target USING btree (promotion_id, product_id) WHERE (product_id IS NOT NULL);

CREATE INDEX promotion_target_promotion_idx ON public.promotion_target USING btree (promotion_id);

CREATE UNIQUE INDEX promotion_use_code_once ON public.promotion_use USING btree (code_id) WHERE (single_use AND (status = ANY (ARRAY['held'::text, 'confirmed'::text])));

CREATE INDEX promotion_use_customer_idx ON public.promotion_use USING btree (promotion_id, customer_id, status);

CREATE INDEX promotion_use_order_idx ON public.promotion_use USING btree (order_id);

CREATE INDEX promotion_use_promotion_idx ON public.promotion_use USING btree (promotion_id, status);

CREATE UNIQUE INDEX receipt_dispatch_auto_uq ON public.receipt_dispatch USING btree (order_id) WHERE (reason = 'order_paid'::text);

CREATE INDEX receipt_dispatch_order_idx ON public.receipt_dispatch USING btree (order_id, created_at DESC);

CREATE INDEX receipt_dispatch_pending_idx ON public.receipt_dispatch USING btree (status, created_at);

CREATE INDEX refund_line_order_item_idx ON public.refund_line USING btree (order_item_id);

CREATE INDEX refund_order_idx ON public.refund USING btree (order_id, created_at DESC);

CREATE INDEX refund_request_customer_idx ON public.refund_request USING btree (customer_id, created_at DESC);

CREATE INDEX refund_request_item_order_item_idx ON public.refund_request_item USING btree (order_item_id);

CREATE UNIQUE INDEX refund_request_one_open_uq ON public.refund_request USING btree (order_id) WHERE (status = 'open'::text);

CREATE INDEX refund_unsettled_idx ON public.refund USING btree (status) WHERE (status = ANY (ARRAY['submitting'::text, 'submitted'::text]));

CREATE INDEX review_access_change_at_idx ON public.review_access_change USING btree (at DESC, id DESC);

CREATE INDEX review_account_set_idx ON public.review_account USING btree (set_key);

CREATE UNIQUE INDEX review_demo_set_one_open_uq ON public.review_demo_set USING btree (driver_id) WHERE (ended_at IS NULL);

CREATE INDEX route_driver_idx ON public.route USING btree (driver_id, created_at DESC);

CREATE UNIQUE INDEX route_live_driver_uq ON public.route USING btree (driver_id) WHERE (status = ANY (ARRAY['planned'::text, 'started'::text]));

CREATE INDEX route_run_idx ON public.route USING btree (run_id);

CREATE UNIQUE INDEX route_stop_change_uq ON public.route_stop USING btree (change_id) WHERE (change_id IS NOT NULL);

CREATE UNIQUE INDEX route_stop_live_drop_uq ON public.route_stop USING btree (order_id) WHERE ((kind = 'drop'::text) AND (status = ANY (ARRAY['pending'::text, 'arrived'::text])));

CREATE UNIQUE INDEX route_stop_open_return_uq ON public.route_stop USING btree (route_id, shop_id) WHERE ((kind = 'return'::text) AND (status = ANY (ARRAY['pending'::text, 'arrived'::text])));

CREATE INDEX route_stop_order_idx ON public.route_stop USING btree (order_id) WHERE (order_id IS NOT NULL);

CREATE UNIQUE INDEX route_stop_pickup_uq ON public.route_stop USING btree (route_id, shop_id) WHERE ((kind = 'pickup'::text) AND (status <> 'removed'::text));

CREATE INDEX route_stop_shop_idx ON public.route_stop USING btree (shop_id) WHERE (shop_id IS NOT NULL);

CREATE UNIQUE INDEX shared_phone_name_live_uq ON public.shared_phone USING btree (lower(name)) WHERE (removed_at IS NULL);

CREATE INDEX shared_phone_review_live_idx ON public.shared_phone USING btree (review_set, registered_at) WHERE ((review_set IS NOT NULL) AND (removed_at IS NULL));

CREATE INDEX shop_attention_state_pending_idx ON public.shop_attention_state USING btree (shop_id) WHERE (notified_at IS NULL);

CREATE INDEX shop_fulfillment_shop_idx ON public.shop_fulfillment USING btree (shop_id);

CREATE INDEX shop_product_pair_day_b_idx ON public.shop_product_pair_day USING btree (product_b);

CREATE INDEX shop_product_sales_day_product_idx ON public.shop_product_sales_day USING btree (product_id);

CREATE UNIQUE INDEX shop_review_set_uq ON public.shop USING btree (review_set) WHERE (review_set IS NOT NULL);

CREATE INDEX shop_section_shop_idx ON public.shop_section USING btree (shop_id);

CREATE INDEX shop_staff_role_role_key_idx ON public.shop_staff_role USING btree (role_key);

CREATE INDEX shop_staff_shop_id_idx ON public.shop_staff USING btree (shop_id);

CREATE INDEX stock_movement_order_idx ON public.stock_movement USING btree (order_id);

CREATE INDEX stock_movement_product_idx ON public.stock_movement USING btree (product_id, created_at DESC);

CREATE INDEX stock_movement_shop_idx ON public.stock_movement USING btree (shop_id, created_at DESC);

CREATE INDEX stock_movement_variant_idx ON public.stock_movement USING btree (variant_id, created_at DESC);

CREATE UNIQUE INDEX tax_document_adjustment_uq ON public.tax_document USING btree (refund_id) WHERE (kind = 'adjustment'::text);

CREATE UNIQUE INDEX tax_document_invoice_uq ON public.tax_document USING btree (order_id) WHERE (kind = 'invoice'::text);

CREATE INDEX vehicle_holding_driver_idx ON public.vehicle_holding USING btree (driver_id);

CREATE UNIQUE INDEX vehicle_holding_open_driver_uq ON public.vehicle_holding USING btree (driver_id) WHERE (ended_at IS NULL);

CREATE UNIQUE INDEX vehicle_holding_open_vehicle_uq ON public.vehicle_holding USING btree (vehicle_id) WHERE (ended_at IS NULL);

CREATE INDEX vehicle_holding_vehicle_idx ON public.vehicle_holding USING btree (vehicle_id);

CREATE UNIQUE INDEX vehicle_plate_active_uq ON public.vehicle USING btree (upper(registration_plate)) WHERE (status <> 'retired'::text);

CREATE INDEX vehicle_status_idx ON public.vehicle USING btree (status);

CREATE TRIGGER shop_ops_order_item_ins AFTER INSERT ON public.order_item FOR EACH ROW EXECUTE FUNCTION public.shop_ops_order_item_added();

CREATE TRIGGER shop_ops_order_status AFTER UPDATE OF status ON public."order" FOR EACH ROW EXECUTE FUNCTION public.shop_ops_order_status_changed();

CREATE TRIGGER shop_ops_portion_ins AFTER INSERT ON public.shop_fulfillment FOR EACH ROW EXECUTE FUNCTION public.shop_ops_portion_changed();

CREATE TRIGGER shop_ops_portion_upd AFTER UPDATE OF status ON public.shop_fulfillment FOR EACH ROW EXECUTE FUNCTION public.shop_ops_portion_changed();

CREATE TRIGGER shop_ops_refund_ins AFTER INSERT ON public.refund FOR EACH ROW EXECUTE FUNCTION public.shop_ops_refund_changed();

CREATE TRIGGER shop_ops_refund_upd AFTER UPDATE OF status ON public.refund FOR EACH ROW EXECUTE FUNCTION public.shop_ops_refund_changed();

ALTER TABLE ONLY admin.staff_former_subject
    ADD CONSTRAINT staff_former_subject_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES admin.staff(id);

ALTER TABLE ONLY admin.staff_role
    ADD CONSTRAINT staff_role_role_key_fkey FOREIGN KEY (role_key) REFERENCES admin.role(key);

ALTER TABLE ONLY admin.staff_role
    ADD CONSTRAINT staff_role_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES admin.staff(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.analytics_deletion
    ADD CONSTRAINT analytics_deletion_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.attribute_allowed_value
    ADD CONSTRAINT attribute_allowed_value_attribute_definition_id_fkey FOREIGN KEY (attribute_definition_id) REFERENCES public.attribute_definition(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.cart_change_log
    ADD CONSTRAINT cart_change_log_cart_id_fkey FOREIGN KEY (cart_id) REFERENCES public.cart(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_cart_id_fkey FOREIGN KEY (cart_id) REFERENCES public.cart(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.cart_item
    ADD CONSTRAINT cart_item_variant_fk FOREIGN KEY (variant_id, product_id) REFERENCES public.product_variant(id, product_id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.cart
    ADD CONSTRAINT cart_promotion_code_id_fkey FOREIGN KEY (promotion_code_id) REFERENCES public.promotion_code(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.cart_saved_item
    ADD CONSTRAINT cart_saved_item_cart_id_fkey FOREIGN KEY (cart_id) REFERENCES public.cart(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.cart_saved_item
    ADD CONSTRAINT cart_saved_item_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.cart_saved_item
    ADD CONSTRAINT cart_saved_item_variant_fk FOREIGN KEY (variant_id, product_id) REFERENCES public.product_variant(id, product_id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.category_attribute
    ADD CONSTRAINT category_attribute_attribute_id_fkey FOREIGN KEY (attribute_id) REFERENCES public.attribute_definition(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.category_attribute
    ADD CONSTRAINT category_attribute_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.category(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.category
    ADD CONSTRAINT category_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.category(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.customer_address
    ADD CONSTRAINT customer_address_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_closure_request
    ADD CONSTRAINT customer_closure_request_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_list
    ADD CONSTRAINT customer_list_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_list_entry
    ADD CONSTRAINT customer_list_entry_list_fk FOREIGN KEY (list_id, customer_id) REFERENCES public.customer_list(id, customer_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_list_entry
    ADD CONSTRAINT customer_list_entry_saved_fk FOREIGN KEY (customer_id, product_id) REFERENCES public.customer_saved_item(customer_id, product_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_marketing_consent
    ADD CONSTRAINT customer_marketing_consent_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_marketing_consent
    ADD CONSTRAINT customer_marketing_consent_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.message(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.customer_notification_choice
    ADD CONSTRAINT customer_notification_choice_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_saved_item
    ADD CONSTRAINT customer_saved_item_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_saved_item
    ADD CONSTRAINT customer_saved_item_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_saved_item
    ADD CONSTRAINT customer_saved_item_variant_fk FOREIGN KEY (variant_id, product_id) REFERENCES public.product_variant(id, product_id) ON DELETE SET NULL (variant_id);

ALTER TABLE ONLY public.delivery_attempt
    ADD CONSTRAINT delivery_attempt_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.delivery_attempt
    ADD CONSTRAINT delivery_attempt_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.delivery_attempt
    ADD CONSTRAINT delivery_attempt_stop_id_fkey FOREIGN KEY (stop_id) REFERENCES public.route_stop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.delivery_distance_band
    ADD CONSTRAINT delivery_distance_band_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.delivery_fee_plan(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.delivery_proof
    ADD CONSTRAINT delivery_proof_captured_by_driver_id_fkey FOREIGN KEY (captured_by_driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.delivery_proof
    ADD CONSTRAINT delivery_proof_stop_id_fkey FOREIGN KEY (stop_id) REFERENCES public.route_stop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.delivery_run_waiting
    ADD CONSTRAINT delivery_run_waiting_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.delivery_run_waiting
    ADD CONSTRAINT delivery_run_waiting_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.delivery_run(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.delivery_weight_band
    ADD CONSTRAINT delivery_weight_band_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.delivery_fee_plan(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.driver_duty_session
    ADD CONSTRAINT driver_duty_session_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.driver_erasure
    ADD CONSTRAINT driver_erasure_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.driver_erasure_hold
    ADD CONSTRAINT driver_erasure_hold_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.driver_location
    ADD CONSTRAINT driver_location_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.driver_pin
    ADD CONSTRAINT driver_pin_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.driver_pin
    ADD CONSTRAINT driver_pin_locked_phone_id_fkey FOREIGN KEY (locked_phone_id) REFERENCES public.shared_phone(id);

ALTER TABLE ONLY public.feedback_note
    ADD CONSTRAINT feedback_note_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.feedback_submission(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.feedback_reply
    ADD CONSTRAINT feedback_reply_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES public.feedback_submission(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.feedback_submission
    ADD CONSTRAINT feedback_submission_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.fulfillment_event
    ADD CONSTRAINT fulfillment_event_actor_staff_id_fkey FOREIGN KEY (actor_staff_id) REFERENCES public.shop_staff(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.fulfillment_event
    ADD CONSTRAINT fulfillment_event_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_item(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.fulfillment_event
    ADD CONSTRAINT fulfillment_event_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fulfillment_item
    ADD CONSTRAINT fulfillment_item_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_item(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fulfillment_item
    ADD CONSTRAINT fulfillment_item_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fulfillment_note
    ADD CONSTRAINT fulfillment_note_author_staff_id_fkey FOREIGN KEY (author_staff_id) REFERENCES public.shop_staff(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.fulfillment_note
    ADD CONSTRAINT fulfillment_note_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.fulfillment_tag
    ADD CONSTRAINT fulfillment_tag_created_by_staff_id_fkey FOREIGN KEY (created_by_staff_id) REFERENCES public.shop_staff(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.fulfillment_tag
    ADD CONSTRAINT fulfillment_tag_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.home_hero_slide
    ADD CONSTRAINT home_hero_slide_link_category_id_fkey FOREIGN KEY (link_category_id) REFERENCES public.category(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.home_hero_slide
    ADD CONSTRAINT home_hero_slide_link_product_id_fkey FOREIGN KEY (link_product_id) REFERENCES public.product(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.home_hero_slide
    ADD CONSTRAINT home_hero_slide_link_promotion_id_fkey FOREIGN KEY (link_promotion_id) REFERENCES public.promotion(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.insights_dirty
    ADD CONSTRAINT insights_dirty_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.insights_state
    ADD CONSTRAINT insights_state_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.label_print
    ADD CONSTRAINT label_print_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.package_parcel(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.label_print
    ADD CONSTRAINT label_print_shop_staff_id_fkey FOREIGN KEY (shop_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.label_read
    ADD CONSTRAINT label_read_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.label_read
    ADD CONSTRAINT label_read_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.package_parcel(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.label_read
    ADD CONSTRAINT label_read_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.route(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.label_read
    ADD CONSTRAINT label_read_shop_staff_id_fkey FOREIGN KEY (shop_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.message_audience
    ADD CONSTRAINT message_audience_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.message(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.message_automation_event
    ADD CONSTRAINT message_automation_event_automation_id_fkey FOREIGN KEY (automation_id) REFERENCES public.message_automation(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.message
    ADD CONSTRAINT message_automation_id_fkey FOREIGN KEY (automation_id) REFERENCES public.message_automation(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.message_automation_recipient
    ADD CONSTRAINT message_automation_recipient_automation_id_fkey FOREIGN KEY (automation_id) REFERENCES public.message_automation(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.message_automation_recipient
    ADD CONSTRAINT message_automation_recipient_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.message_automation_recipient
    ADD CONSTRAINT message_automation_recipient_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.message_automation_run(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.message_automation_run
    ADD CONSTRAINT message_automation_run_automation_id_fkey FOREIGN KEY (automation_id) REFERENCES public.message_automation(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.message
    ADD CONSTRAINT message_duplicated_from_fkey FOREIGN KEY (duplicated_from) REFERENCES public.message(id);

ALTER TABLE ONLY public.message_event
    ADD CONSTRAINT message_event_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.message(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.notification_delivery
    ADD CONSTRAINT notification_delivery_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.notification(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.notification
    ADD CONSTRAINT notification_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.message(id);

ALTER TABLE ONLY public.order_business_identity
    ADD CONSTRAINT order_business_identity_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id);

ALTER TABLE ONLY public."order"
    ADD CONSTRAINT order_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.order_delivery_day_change
    ADD CONSTRAINT order_delivery_day_change_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.order_delivery_details_change
    ADD CONSTRAINT order_delivery_details_change_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.order_item
    ADD CONSTRAINT order_item_variant_fk FOREIGN KEY (variant_id, product_id) REFERENCES public.product_variant(id, product_id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.order_promotion
    ADD CONSTRAINT order_promotion_code_id_fkey FOREIGN KEY (code_id) REFERENCES public.promotion_code(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.order_promotion
    ADD CONSTRAINT order_promotion_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.order_promotion
    ADD CONSTRAINT order_promotion_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.promotion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.package_handover
    ADD CONSTRAINT package_handover_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.package_handover
    ADD CONSTRAINT package_handover_parcel_id_fkey FOREIGN KEY (parcel_id) REFERENCES public.package_parcel(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.package_handover
    ADD CONSTRAINT package_handover_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.route(id);

ALTER TABLE ONLY public.package_handover
    ADD CONSTRAINT package_handover_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id);

ALTER TABLE ONLY public.package_handover
    ADD CONSTRAINT package_handover_shop_staff_id_fkey FOREIGN KEY (shop_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.package_parcel
    ADD CONSTRAINT package_parcel_pack_scanned_by_staff_id_fkey FOREIGN KEY (pack_scanned_by_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.package_parcel
    ADD CONSTRAINT package_parcel_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.package_parcel
    ADD CONSTRAINT package_parcel_voided_by_staff_id_fkey FOREIGN KEY (voided_by_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.payment_dispute_event
    ADD CONSTRAINT payment_dispute_event_dispute_id_fkey FOREIGN KEY (dispute_id) REFERENCES public.payment_dispute(id);

ALTER TABLE ONLY public.payment_dispute_movement
    ADD CONSTRAINT payment_dispute_movement_dispute_id_fkey FOREIGN KEY (dispute_id) REFERENCES public.payment_dispute(id);

ALTER TABLE ONLY public.payment_dispute
    ADD CONSTRAINT payment_dispute_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id);

ALTER TABLE ONLY public.payment_dispute
    ADD CONSTRAINT payment_dispute_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payment(id);

ALTER TABLE ONLY public.payment
    ADD CONSTRAINT payment_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.phone_pin_attempt
    ADD CONSTRAINT phone_pin_attempt_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.phone_pin_attempt
    ADD CONSTRAINT phone_pin_attempt_phone_id_fkey FOREIGN KEY (phone_id) REFERENCES public.shared_phone(id);

ALTER TABLE ONLY public.phone_pin_grant
    ADD CONSTRAINT phone_pin_grant_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.phone_pin_grant
    ADD CONSTRAINT phone_pin_grant_phone_id_fkey FOREIGN KEY (phone_id) REFERENCES public.shared_phone(id);

ALTER TABLE ONLY public.phone_registration_code
    ADD CONSTRAINT phone_registration_code_created_by_fkey FOREIGN KEY (created_by) REFERENCES admin.staff(id);

ALTER TABLE ONLY public.phone_registration_code
    ADD CONSTRAINT phone_registration_code_phone_id_fkey FOREIGN KEY (phone_id) REFERENCES public.shared_phone(id);

ALTER TABLE ONLY public.phone_session
    ADD CONSTRAINT phone_session_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.phone_session
    ADD CONSTRAINT phone_session_phone_id_fkey FOREIGN KEY (phone_id) REFERENCES public.shared_phone(id);

ALTER TABLE ONLY public.points_account
    ADD CONSTRAINT points_account_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.points_allocation
    ADD CONSTRAINT points_allocation_credit_entry_id_fkey FOREIGN KEY (credit_entry_id) REFERENCES public.points_entry(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.points_allocation
    ADD CONSTRAINT points_allocation_debit_entry_id_fkey FOREIGN KEY (debit_entry_id) REFERENCES public.points_entry(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.points_entry
    ADD CONSTRAINT points_entry_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.points_entry
    ADD CONSTRAINT points_entry_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.points_entry
    ADD CONSTRAINT points_entry_refund_id_fkey FOREIGN KEY (refund_id) REFERENCES public.refund(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.points_expiry_notice
    ADD CONSTRAINT points_expiry_notice_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.points_hold
    ADD CONSTRAINT points_hold_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.points_hold
    ADD CONSTRAINT points_hold_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_attribute_value
    ADD CONSTRAINT product_attribute_value_attribute_definition_id_fkey FOREIGN KEY (attribute_definition_id) REFERENCES public.attribute_definition(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.product_attribute_value
    ADD CONSTRAINT product_attribute_value_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_attribute_value
    ADD CONSTRAINT product_attribute_value_variant_fkey FOREIGN KEY (variant_id, product_id) REFERENCES public.product_variant(id, product_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_change_media
    ADD CONSTRAINT product_change_media_change_id_fkey FOREIGN KEY (change_id) REFERENCES public.product_change(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_change
    ADD CONSTRAINT product_change_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_change
    ADD CONSTRAINT product_change_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_gst_change
    ADD CONSTRAINT product_gst_change_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_gst_change
    ADD CONSTRAINT product_gst_change_shop_staff_id_fkey FOREIGN KEY (shop_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_import_id_fkey FOREIGN KEY (import_id) REFERENCES public.product_import(id);

ALTER TABLE ONLY public.product_import_row
    ADD CONSTRAINT product_import_row_import_id_fkey FOREIGN KEY (import_id) REFERENCES public.product_import(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_import_row
    ADD CONSTRAINT product_import_row_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.product_import
    ADD CONSTRAINT product_import_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id);

ALTER TABLE ONLY public.product_media
    ADD CONSTRAINT product_media_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_option
    ADD CONSTRAINT product_option_attribute_id_fkey FOREIGN KEY (attribute_id) REFERENCES public.attribute_definition(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.product_option
    ADD CONSTRAINT product_option_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_option_value
    ADD CONSTRAINT product_option_value_allowed_value_id_fkey FOREIGN KEY (allowed_value_id) REFERENCES public.attribute_allowed_value(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.product_option_value
    ADD CONSTRAINT product_option_value_option_id_fkey FOREIGN KEY (option_id) REFERENCES public.product_option(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_placement
    ADD CONSTRAINT product_placement_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.category(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_placement
    ADD CONSTRAINT product_placement_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_primary_category_id_fkey FOREIGN KEY (primary_category_id) REFERENCES public.category(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.product_section
    ADD CONSTRAINT product_section_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product_section
    ADD CONSTRAINT product_section_shop_section_id_fkey FOREIGN KEY (shop_section_id) REFERENCES public.shop_section(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.product
    ADD CONSTRAINT product_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.product_variant
    ADD CONSTRAINT product_variant_media_id_fkey FOREIGN KEY (media_id) REFERENCES public.product_media(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.product_variant
    ADD CONSTRAINT product_variant_option1_value_id_fkey FOREIGN KEY (option1_value_id) REFERENCES public.product_option_value(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.product_variant
    ADD CONSTRAINT product_variant_option2_value_id_fkey FOREIGN KEY (option2_value_id) REFERENCES public.product_option_value(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.product_variant
    ADD CONSTRAINT product_variant_product_fk FOREIGN KEY (product_id, shop_id) REFERENCES public.product(id, shop_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion_code
    ADD CONSTRAINT promotion_code_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.promotion(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion_customer
    ADD CONSTRAINT promotion_customer_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion_customer
    ADD CONSTRAINT promotion_customer_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.promotion(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion_group
    ADD CONSTRAINT promotion_group_default_code_skin_id_fkey FOREIGN KEY (default_code_skin_id) REFERENCES public.promotion_skin(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_group
    ADD CONSTRAINT promotion_group_default_skin_id_fkey FOREIGN KEY (default_skin_id) REFERENCES public.promotion_skin(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_group_member
    ADD CONSTRAINT promotion_group_member_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.promotion_group(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion_group_member
    ADD CONSTRAINT promotion_group_member_image_id_fkey FOREIGN KEY (image_id) REFERENCES public.promotion_image(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.promotion_group_member
    ADD CONSTRAINT promotion_group_member_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.promotion(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion_group_member
    ADD CONSTRAINT promotion_group_member_skin_id_fkey FOREIGN KEY (skin_id) REFERENCES public.promotion_skin(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_image
    ADD CONSTRAINT promotion_image_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.promotion(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion
    ADD CONSTRAINT promotion_link_category_id_fkey FOREIGN KEY (link_category_id) REFERENCES public.category(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.promotion
    ADD CONSTRAINT promotion_link_product_id_fkey FOREIGN KEY (link_product_id) REFERENCES public.product(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.promotion_target
    ADD CONSTRAINT promotion_target_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.category(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_target
    ADD CONSTRAINT promotion_target_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_target
    ADD CONSTRAINT promotion_target_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.promotion(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.promotion_use
    ADD CONSTRAINT promotion_use_code_id_fkey FOREIGN KEY (code_id) REFERENCES public.promotion_code(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_use
    ADD CONSTRAINT promotion_use_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_use
    ADD CONSTRAINT promotion_use_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.promotion_use
    ADD CONSTRAINT promotion_use_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES public.promotion(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.receipt_dispatch
    ADD CONSTRAINT receipt_dispatch_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.refund_line
    ADD CONSTRAINT refund_line_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_item(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.refund_line
    ADD CONSTRAINT refund_line_refund_id_fkey FOREIGN KEY (refund_id) REFERENCES public.refund(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.refund
    ADD CONSTRAINT refund_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.refund_request_item
    ADD CONSTRAINT refund_request_item_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_item(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.refund_request_item
    ADD CONSTRAINT refund_request_item_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.refund_request(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.refund_request
    ADD CONSTRAINT refund_request_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.review_account
    ADD CONSTRAINT review_account_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customer(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.review_account
    ADD CONSTRAINT review_account_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.review_demo_set
    ADD CONSTRAINT review_demo_set_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.review_demo_set
    ADD CONSTRAINT review_demo_set_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.route(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.review_phone_code
    ADD CONSTRAINT review_phone_code_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES admin.staff(id);

ALTER TABLE ONLY public.route
    ADD CONSTRAINT route_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.route
    ADD CONSTRAINT route_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.delivery_run(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.route_stop
    ADD CONSTRAINT route_stop_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.route_stop
    ADD CONSTRAINT route_stop_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.route(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.route_stop
    ADD CONSTRAINT route_stop_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.route
    ADD CONSTRAINT route_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicle(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.shared_phone
    ADD CONSTRAINT shared_phone_registered_by_fkey FOREIGN KEY (registered_by) REFERENCES admin.staff(id);

ALTER TABLE ONLY public.shared_phone
    ADD CONSTRAINT shared_phone_removed_by_fkey FOREIGN KEY (removed_by) REFERENCES admin.staff(id);

ALTER TABLE ONLY public.shop_attention_state
    ADD CONSTRAINT shop_attention_state_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_closed_day
    ADD CONSTRAINT shop_closed_day_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_fulfillment
    ADD CONSTRAINT shop_fulfillment_cant_supply_by_staff_id_fkey FOREIGN KEY (cant_supply_by_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.shop_fulfillment
    ADD CONSTRAINT shop_fulfillment_courier_sent_by_staff_id_fkey FOREIGN KEY (courier_sent_by_staff_id) REFERENCES public.shop_staff(id);

ALTER TABLE ONLY public.shop_fulfillment
    ADD CONSTRAINT shop_fulfillment_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_fulfillment
    ADD CONSTRAINT shop_fulfillment_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.shop_picker_day
    ADD CONSTRAINT shop_picker_day_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_picker_day
    ADD CONSTRAINT shop_picker_day_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.shop_staff(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_product_pair_day
    ADD CONSTRAINT shop_product_pair_day_product_a_fkey FOREIGN KEY (product_a) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_product_pair_day
    ADD CONSTRAINT shop_product_pair_day_product_b_fkey FOREIGN KEY (product_b) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_product_pair_day
    ADD CONSTRAINT shop_product_pair_day_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_product_sales_day
    ADD CONSTRAINT shop_product_sales_day_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_product_sales_day
    ADD CONSTRAINT shop_product_sales_day_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_sales_hour
    ADD CONSTRAINT shop_sales_hour_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_section
    ADD CONSTRAINT shop_section_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_staff_role
    ADD CONSTRAINT shop_staff_role_role_key_fkey FOREIGN KEY (role_key) REFERENCES public.shop_role(key);

ALTER TABLE ONLY public.shop_staff_role
    ADD CONSTRAINT shop_staff_role_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.shop_staff(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.shop_staff
    ADD CONSTRAINT shop_staff_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.shop_stock_settings
    ADD CONSTRAINT shop_stock_settings_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.stock_movement
    ADD CONSTRAINT stock_movement_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.stock_movement
    ADD CONSTRAINT stock_movement_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.product(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.stock_movement
    ADD CONSTRAINT stock_movement_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.stock_movement
    ADD CONSTRAINT stock_movement_variant_fk FOREIGN KEY (variant_id, product_id) REFERENCES public.product_variant(id, product_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tax_document
    ADD CONSTRAINT tax_document_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id);

ALTER TABLE ONLY public.tax_document
    ADD CONSTRAINT tax_document_refund_id_fkey FOREIGN KEY (refund_id) REFERENCES public.refund(id);

ALTER TABLE ONLY public.vehicle_check
    ADD CONSTRAINT vehicle_check_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id);

ALTER TABLE ONLY public.vehicle_check
    ADD CONSTRAINT vehicle_check_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicle(id);

ALTER TABLE ONLY public.vehicle_holding
    ADD CONSTRAINT vehicle_holding_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES public.driver(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.vehicle_holding
    ADD CONSTRAINT vehicle_holding_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicle(id) ON DELETE RESTRICT;

GRANT USAGE ON SCHEMA public TO effy_shopper;

GRANT SELECT ON TABLE public.home_hero_slide TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.attribute_allowed_value TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.attribute_definition TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.business_tax TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart_change_log TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart_item TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.cart_saved_item TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.category TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.category_ancestor TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.category_attribute TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.category_form TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.category_resolved TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.console_tour_state TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_address TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_closure_request TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_list TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_list_entry TO effy_shopper;

GRANT SELECT,INSERT ON TABLE public.customer_marketing_consent TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_notification_choice TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.customer_saved_item TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_attempt TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_closed_date TO effy_shopper;

GRANT SELECT ON TABLE public.delivery_distance_band TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_fee_plan TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_proof TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_run TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_run_waiting TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_settings TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_weight_band TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_zone_postcode TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.device_token TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.driver TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.driver_duty_session TO effy_shopper;

GRANT SELECT,USAGE ON SEQUENCE public.driver_former_number_seq TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.driver_location TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.driver_pin TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.email_delivery_event TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.email_delivery_status TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.feedback_note TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.feedback_reply TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.feedback_submission TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fulfillment_event TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fulfillment_item TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fulfillment_note TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fulfillment_tag TO effy_shopper;

GRANT SELECT,INSERT ON TABLE public.housekeeping_run TO effy_shopper;

GRANT SELECT ON TABLE public.housekeeping_settings TO effy_shopper;

GRANT SELECT ON TABLE public.housekeeping_settings_change TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.insights_dirty TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.insights_state TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.label_print TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.label_read TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.locality TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.marketing_consent_current TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_rendition TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.newsletter_subscriber TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notification TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.notification_delivery TO effy_shopper;

GRANT SELECT ON TABLE public.notification_settings TO effy_shopper;

GRANT SELECT ON TABLE public.notification_settings_change TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public."order" TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_business_identity TO effy_shopper;

GRANT SELECT,INSERT ON TABLE public.order_delivery_day_change TO effy_shopper;

GRANT SELECT,INSERT,DELETE ON TABLE public.order_delivery_details_change TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_item TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_policy TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_promotion TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.package_handover TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.package_parcel TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.payment TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.payment_dispute TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.payment_dispute_event TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.payment_dispute_movement TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.phone_pin_attempt TO effy_shopper;

GRANT SELECT,USAGE ON SEQUENCE public.phone_pin_attempt_id_seq TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.phone_pin_grant TO effy_shopper;

GRANT SELECT,USAGE ON SEQUENCE public.phone_pin_grant_id_seq TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.phone_registration_code TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.phone_request_nonce TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.phone_session TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.points_account TO effy_shopper;

GRANT SELECT,INSERT ON TABLE public.points_allocation TO effy_shopper;

GRANT SELECT,INSERT ON TABLE public.points_entry TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.points_expiry_notice TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.points_hold TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.points_settings TO effy_shopper;

GRANT SELECT,INSERT ON TABLE public.points_settings_change TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_attribute_value TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_change TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_change_media TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_gst_change TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_import TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_import_row TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_media TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_option TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_option_value TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_placement TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_section TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.product_variant TO effy_shopper;

GRANT SELECT ON TABLE public.promotion TO effy_shopper;

GRANT SELECT ON TABLE public.promotion_code TO effy_shopper;

GRANT SELECT ON TABLE public.promotion_customer TO effy_shopper;

GRANT SELECT ON TABLE public.promotion_group TO effy_shopper;

GRANT SELECT ON TABLE public.promotion_group_member TO effy_shopper;

GRANT SELECT ON TABLE public.promotion_image TO effy_shopper;

GRANT SELECT ON TABLE public.promotion_skin TO effy_shopper;

GRANT SELECT ON TABLE public.promotion_target TO effy_shopper;

GRANT SELECT,INSERT,UPDATE ON TABLE public.promotion_use TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.receipt_dispatch TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_line TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_request TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.refund_request_item TO effy_shopper;

GRANT SELECT ON TABLE public.review_access TO effy_shopper;

GRANT SELECT ON TABLE public.review_access_change TO effy_shopper;

GRANT SELECT ON TABLE public.review_account TO effy_shopper;

GRANT SELECT ON TABLE public.review_demo_set TO effy_shopper;

GRANT SELECT ON TABLE public.review_upkeep_state TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.route TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.route_stop TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shared_phone TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_attention_state TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_closed_day TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_fulfillment TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_picker_day TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_product_pair_day TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_product_sales_day TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_role TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_sales_hour TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_section TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_staff TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_staff_role TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.shop_stock_settings TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.stock_movement TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.stripe_event TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tax_document TO effy_shopper;

GRANT SELECT,USAGE ON SEQUENCE public.tax_document_number_seq TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.vehicle TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.vehicle_check TO effy_shopper;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.vehicle_holding TO effy_shopper;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,USAGE ON SEQUENCES TO effy_shopper;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,DELETE,UPDATE ON TABLES TO effy_shopper;

INSERT INTO admin.role (key, description) VALUES ('admin', 'Administrator — full back-office access');
INSERT INTO admin.role (key, description) VALUES ('manager', 'Manager — elevated operational access');
INSERT INTO admin.role (key, description) VALUES ('csa', 'Customer-service agent — support access');
INSERT INTO public.shop_role (key, description) VALUES ('shop_manager', 'Manages a shop: full operator access plus shop-level administration.');
INSERT INTO public.shop_role (key, description) VALUES ('shop_staff', 'Baseline shop operator: day-to-day fulfillment work.');
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('2b758020-a57e-4291-9cae-4d1e2bca4538', 'allergens', 'Allergens', 'multi_select', 'Every allergen the label declares, including ''may contain''', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('b0f18212-9eab-4853-9c5a-b13268c3ac31', 'dietary', 'Dietary labels', 'multi_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('c3106df4-35f1-485a-98e6-ca97de041b8d', 'ingredients', 'Ingredients', 'long_text', 'As printed on the pack', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 2000, false, true, true, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'nutrition', 'Nutrition information', 'long_text', 'Per serve and per 100 g / 100 mL, as on the nutrition panel', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 2000, false, true, true, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'country_of_origin', 'Country of origin', 'single_select', 'Where it was grown, produced or made', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'organic', 'Certified organic', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('17d446ca-748c-45a5-9739-8b95eebd0835', 'flavour', 'Flavour', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'spice_level', 'Spice level', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('b25347a2-fea6-4b04-a561-4063741b44b3', 'meat_cut', 'Cut', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('43096b08-557a-484f-b0cf-e75c9b31524e', 'free_range', 'Free range', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('b79d09dd-0a77-4446-baaf-f0672e97c15f', 'grass_fed', 'Grass fed', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'fat_content', 'Fat content', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('01a51d2b-b409-4a6f-99ad-c3fca6839988', 'milk_source', 'Milk source', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('88b8b214-6f0f-4f8d-bc0b-046d2c7a3170', 'alcohol_content', 'Alcohol content (% ABV)', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, 0, 100, 1, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('cb138713-2388-418c-a5b9-afbe23f555a5', 'standard_drinks', 'Standard drinks', 'number', 'As printed on the label', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, 0, 100, 1, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'grape_variety', 'Grape variety', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('bde7df79-20cc-4d41-8720-0b1cdea6a32c', 'wine_region', 'Wine region', 'short_text', 'e.g. Barossa Valley, Marlborough', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 80, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('47470ec7-6922-4a59-b03e-a483e790857a', 'vintage', 'Vintage', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, 1900, 2100, 0, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'beer_style', 'Beer style', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('1ed024e6-43a5-4f3d-981e-e6760985defc', 'caffeine_free', 'Caffeine free', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('fd35283f-2e39-4d0e-a2e8-c9a4d55986ad', 'coffee_roast', 'Roast', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('c58b1c3f-3cc1-49a8-a18f-015c700b26df', 'serves', 'Serves', 'number', 'How many people it serves', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'count', '{pieces}', 1, 50, 0, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'dosage_form', 'Form', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('a661d4dd-73db-46a4-9008-e9bc23a4ecce', 'active_ingredient', 'Active ingredient', 'short_text', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 120, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('3ce9d21e-f47d-47b2-ac04-8e6a338710ad', 'directions', 'Directions for use', 'long_text', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 2000, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'warnings', 'Warnings', 'long_text', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 2000, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('1c529f81-8f23-40c3-8793-80640bafd01e', 'artg_number', 'ARTG number', 'short_text', 'AUST L or AUST R number on the pack', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 20, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'scent', 'Scent', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('29a60a8b-5950-41f8-9710-fa83b7fd2465', 'skin_type', 'Skin type', 'multi_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'hair_type', 'Hair type', 'multi_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('b7bc256b-4bb2-4fba-aab2-98f9eca09ac2', 'spf', 'SPF', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, 0, 100, 0, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('7bfc8265-8170-4fc9-ada0-dabf86cc69a5', 'cruelty_free', 'Cruelty free', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('a7633ed0-adc0-46b0-9cb3-539cb458cfc2', 'vegan_formula', 'Vegan formula', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'pieces_per_pack', 'Pieces per pack', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'count', '{pieces}', 1, 10000, 0, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('79b7a90f-32d0-4d3c-b218-6f0ab764e4dd', 'sheets_per_roll', 'Sheets per roll', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'count', '{sheets}', 1, 5000, 0, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('25240360-3403-4890-b923-17f34a2265a4', 'ply', 'Ply', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('53485256-da5b-4c89-86f1-630df5639212', 'biodegradable', 'Biodegradable', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('96ebcc89-82f2-4683-a835-c5d4b20b2e9d', 'age_range', 'Age range', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'nappy_size', 'Nappy size', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'pet_type', 'Pet type', 'multi_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('beed8d80-ef23-4a43-a4fc-fb404b3ef0db', 'life_stage', 'Life stage', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('79d4ac7a-4522-4f41-98ff-2e63f56195f3', 'breed_size', 'Breed size', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('7571f1aa-fa57-4faf-a896-1457187cf077', 'colour', 'Colour', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'material', 'Material', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('70566f53-f18f-4503-8947-8174fff2f1e2', 'dimensions', 'Dimensions (W × D × H)', 'short_text', 'e.g. 30 × 20 × 15 cm', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 60, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('96e02ac2-abd4-4906-b7f4-5641feb19b43', 'capacity', 'Capacity', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'volume', '{mL,L}', 0, NULL, 2, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('fc620bb1-0a8b-46e1-89a7-14e4a1e09416', 'dishwasher_safe', 'Dishwasher safe', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('8fdefc05-5dd4-496f-af92-e07eb7b13c60', 'oven_safe', 'Oven safe', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('186d3c3c-6832-464b-bbd2-3daae9fe5d54', 'microwave_safe', 'Microwave safe', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('20d41fcd-f60a-4422-a572-fda7fe43ce80', 'induction_compatible', 'Induction compatible', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('6cbf58e6-012f-4446-b725-de87463ccfc1', 'bed_size', 'Bed size', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('0777b51b-a8aa-40d2-b588-8b289dbdc023', 'thread_count', 'Thread count', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, 0, 2000, 0, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('094071c6-7c40-4ba7-84bc-4d83a6456c8b', 'assembly_required', 'Assembly required', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('16ba70ba-5478-4d69-9bdc-f69a148970bb', 'warranty', 'Warranty', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'duration', '{mo,y}', 0, NULL, 0, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('a7681999-0b4a-48c9-95d3-088400b52ab4', 'power_source', 'Power source', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('77179c91-1108-4f5b-b770-d596a2b4d58a', 'voltage', 'Voltage', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'voltage', '{V}', 0, NULL, 1, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('1259829a-8a14-43cb-a05a-3096b6eeec78', 'power_output', 'Power', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'power', '{W,kW}', 0, NULL, 1, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('7cf5bd4e-06ef-4550-81bb-517f8ee4a384', 'battery_capacity', 'Battery capacity', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'battery', '{mAh}', 0, NULL, 0, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('eccfb831-f2b8-4098-a7c8-5bda325f2f04', 'battery_included', 'Battery included', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'connector_type', 'Connector', 'multi_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('9516d110-bb56-44de-9c56-ef12a6d22c34', 'compatible_with', 'Compatible with', 'multi_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', 'storage_capacity', 'Storage', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('f888511c-8e9f-460b-9a28-fb540606400a', 'screen_size', 'Screen size', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'length', '{in,cm}', 0, NULL, 1, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('fd6aa866-651b-4365-82ad-d1226a1d4d7b', 'resolution', 'Resolution', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('1e0d7c46-2f05-47cf-be7f-ed509336d972', 'wireless', 'Wireless', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('968460cd-76b5-4edd-b957-ecd85be146ea', 'noise_cancelling', 'Noise cancelling', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('140a8265-da8d-4d04-af01-4373e54184af', 'water_resistant', 'Water resistant', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('46f48cfd-b86e-4cf5-9250-4fd4e2449b01', 'energy_rating', 'Energy rating', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'gender', 'Gender', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('a6e3e2bb-2ade-49b8-8694-164bddfb19db', 'kids_size', 'Kids'' size', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('d6860b2a-8232-4b83-838d-056d7eb96fba', 'shoe_size', 'Shoe size (AU)', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('eaabb907-c663-48ad-b934-e9ad3005c543', 'care_instructions', 'Care instructions', 'short_text', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 160, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('e3d9268e-cf0c-49ed-953f-5d951b5ec64a', 'number_of_pieces', 'Number of pieces', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'count', '{pieces}', 1, NULL, 0, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('7bfacdc1-4205-4d36-b28a-3dd9b42a442b', 'players', 'Players', 'short_text', 'e.g. 2–4', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 20, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('12099ed7-f94e-48bf-9976-73f6e06d95c6', 'batteries_required', 'Batteries required', 'boolean', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('5522c0fb-2f0b-46e0-8e9a-ee3945f05cec', 'sun_requirement', 'Sun', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('8f736bbc-8745-439c-a7b9-03dcf68d29e0', 'indoor_outdoor', 'Use', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('7678b7b4-9493-4dbe-9857-c56267e48e65', 'coverage', 'Coverage', 'number', 'Area one pack covers', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'area', '{m²}', 0, NULL, 1, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('514e3b6a-373f-4d51-ab44-b06ae747fee6', 'paint_finish', 'Finish', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('580fefe6-6bd8-4496-a6d7-215720f9d84e', 'max_load', 'Maximum load', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'mass', '{kg}', 0, NULL, 0, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('4f998a20-f2ea-45f7-b699-c1aa47f2d02e', 'weight', 'Weight', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'mass', '{kg,g}', 0, NULL, 2, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('d6bb086f-25b4-46bf-b773-d09eac5f88c4', 'paper_size', 'Paper size', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('31be5999-758e-4e68-a141-60a0323b4149', 'ink_colour', 'Ink colour', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, true, true);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('5a13add1-ebba-4efd-8615-a5cc092e63d9', 'sheets', 'Sheets', 'number', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'count', '{sheets}', 1, NULL, 0, NULL, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('fc0e873a-abba-4bb2-be5a-731ef504f2c9', 'ruling', 'Ruling', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('982b083b-4b8c-47a3-972d-2de5d3b5fc36', 'vehicle_compatibility', 'Vehicle compatibility', 'short_text', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 160, false, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('7a01cc82-de28-482a-beca-f9a72234e4de', 'oil_viscosity', 'Viscosity', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('36da27e5-bc43-4c9a-a37e-bab2902c6265', 'occasion', 'Occasion', 'single_select', NULL, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, NULL, true, true, false, false);
INSERT INTO public.attribute_definition (id, key, name, input_type, help_text, status, created_at, updated_at, unit_family, units, min_value, max_value, decimals, max_length, filterable, customer_visible, varies_by_variant, variant_option) VALUES ('06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'supplier_code', 'Supplier code', 'short_text', 'The shop''s own reference; never shown to customers', 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, NULL, NULL, NULL, 60, false, false, false, false);
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8a7fd13b-e602-4993-a927-6611c9b62517', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Milk', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8da7284d-320c-4b50-ab8f-3aa4b29757bf', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Eggs', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3c5f5c40-2a60-48d3-bd40-1e4f0c63e5ab', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Peanuts', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('beee7571-9247-472f-92fa-2a1393815cf0', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Tree nuts', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('eeb8b4f3-5550-4430-ad03-97d30402ac33', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Soy', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fc01192f-e2b9-49dd-af12-609f7289186d', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Wheat (gluten)', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0093e923-5228-4375-934c-1b4a26cd4279', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Fish', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('420f9c49-a209-408f-ba1b-421c059a1ff5', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Shellfish', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('99f30407-a43d-4dd9-9cd0-9b004f8b2d12', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Sesame', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('dc416bd0-0b52-4787-bd2b-bce3208102b7', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Lupin', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('196c3926-077b-4d66-bdce-bf4d62412a5f', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'Sulphites', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('606f33ff-f6e8-484c-afe6-2b393b0fc7dd', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Vegan', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1f92c45c-fa5b-489a-9c7a-12cc1cd1d3c1', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Vegetarian', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('420dbe2e-eed9-49bd-bee6-8f2cd2ee9177', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Gluten free', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4e197e12-4640-4947-bf11-75f503d9a45b', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Dairy free', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('82c13e11-6aa6-4746-8968-66d1fbe5fd88', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Nut free', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ad0063f1-7140-41af-91e4-0d9e392e1f52', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Sugar free', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4986b167-8314-4de8-bda3-71a3138f9767', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Low sugar', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1e470b6a-aa9c-4c38-ba4f-a82027d03563', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'High protein', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fefd7830-fe36-4545-b0d7-ceb906baa354', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Keto', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5c02fe31-92eb-40a7-9629-b2501d6475c3', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Halal', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7b7f9ccf-0183-4f94-b9d0-4677832cb46e', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'Kosher', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2baf15e4-4b3b-4952-b4bf-2eea25ff3550', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Australia', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('cb8c03ba-e966-45d0-a76a-934ffc8d80f9', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'New Zealand', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fea81fc7-c0b1-492f-a3b9-0f2ca4d21f86', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'China', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0ada2c2d-2414-4eb2-ba3a-56fe1162ab4e', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'France', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0529ef67-decf-44a7-9ff6-6f1a81a9bc11', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Germany', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a4b1a67d-eddf-485f-8ec3-dea604bc0dcd', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'India', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5a27f390-d6c2-469b-817d-3f0a733c7cd8', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Indonesia', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('57ea95c0-a067-45e1-8f64-cac6b76ad74b', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Italy', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('68503dee-c854-487a-8d19-8935abebfbe5', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Japan', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('370dd2bf-3697-4ccc-ab6c-325f809936bd', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Malaysia', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c8c83204-7182-469a-b1d6-11ad7c38b6fd', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Mexico', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('03908f1b-fb18-4729-a951-735bfdc70748', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'South Korea', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('73d53f92-9af6-4481-9f00-5f821176f499', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Spain', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('07caea8c-ce75-47cf-b469-44af6a096f87', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Thailand', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4e408c2c-d0f7-4c6a-95ba-032b6c2edf29', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'United Kingdom', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('25db648e-045a-4b09-abea-ca03bb1be0ad', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'United States', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5bc4c840-563d-4e4f-8bac-ee9539aaaa34', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Vietnam', 160, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d8d5b582-e24d-452a-8b22-1982b2142375', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'Other', 170, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c89df418-710e-4a79-96c9-0e59f2cd9fbe', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Original', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('05bbf883-14a0-4d68-8000-8996e659f74b', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Plain', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('18dfb6b2-4c98-4a85-98a5-96d2da67d369', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Natural', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c2973223-39e3-4a2f-8482-396b4c35aa66', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Unflavoured', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('10d37051-9a92-4060-a8a7-fcb2b5e18de8', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Chocolate', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5b79e284-59ce-491d-99a2-c4a89d1972c8', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Vanilla', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9db77bb3-84a1-47e6-be0f-c36a0d899817', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Strawberry', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('71f335fe-d1bc-4ae9-b788-d7bb4089b67d', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Banana', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('816bcac2-5de4-42e1-aa34-a0ba138c1b24', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Caramel', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4de40d15-92e1-4bd1-a3dd-512794288bf2', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Coffee', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ac13b7f4-0aa1-46f5-bf54-d2b8697bc00c', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Cookies & Cream', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8fbd7b90-f87d-41d2-b1da-e0f5922e2f00', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Mango', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('774f4d34-11d2-45e8-876a-de2d60c25354', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Passionfruit', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c99f7db0-56cf-4cc2-98cd-c5bc7a99c73c', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Peach', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f3cbf645-65cf-4a99-b5e4-464afec05789', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Raspberry', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5a5496c9-3f00-41c8-84bd-42b3adca2ff8', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Blueberry', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e3987366-5da0-4fa2-bab4-a21128a496a4', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Mixed Berry', 160, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c6fd1f29-8742-4c1e-87d3-b9344802ae93', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Apple', 170, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('130479e5-0c21-4e55-bed2-b08096365ffb', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Orange', 180, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('eb85aea8-adb1-493b-b28b-8bc5876f4ed7', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Lemon', 190, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2c56b071-5228-463e-ab82-2ab358288386', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Lime', 200, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('130135b0-ba08-47c8-b8a3-8ef21caa0f6d', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Lemon & Lime', 210, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('487e834c-21a6-45f9-9081-c48cbafadb95', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Coconut', 220, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('527a186c-6e46-4264-b3b1-63dfac9bf7dd', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Honey', 230, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('cf0bf54e-f002-479c-9585-b666c870524e', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Mint', 240, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c4da0c3d-d9b5-417f-b393-e3ecd1bafdd2', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Salted', 250, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('47f1f94f-5fa0-44c0-8c1e-9441bdeb0dac', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Sea Salt', 260, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('422ff2d4-3e14-48ba-a165-5e8b1647216a', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Salt & Vinegar', 270, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a26efc96-434c-4d8b-ab37-3f7be4d72d13', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Sour Cream & Chives', 280, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('36772180-a11e-44ee-bc95-a32da57e3875', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Cheese', 290, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3fda9bff-ea05-48d1-bf9e-6a2192cf3bd7', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Barbecue', 300, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e0c9a3b1-2941-4535-b89b-40e6d7c31023', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Chicken', 310, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('db1df056-b943-4ade-99a9-821644ce1d19', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Beef', 320, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d9d0a276-5fb2-47fd-901a-8c36ccc6de20', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Sweet Chilli', 330, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('095a1ee9-65c5-4bef-953a-acd46a4d8aff', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Spicy', 340, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('126f7755-0db7-4687-ac69-28444bb4bd50', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Smoky', 350, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('cd8ee9f2-80e5-4d65-8ac8-f452920fe7a1', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Garlic', 360, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1445306f-6509-4fbb-8918-43ada109bf4c', '17d446ca-748c-45a5-9739-8b95eebd0835', 'Herb', 370, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0de248ad-60ec-43e9-b2cf-92d71480a0c5', 'cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'Mild', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4333de41-b606-4700-80e3-9cb5209e2875', 'cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'Medium', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9a487d05-a9d5-4cd3-9d33-b7bdcf9fcd4b', 'cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'Hot', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('258a75f8-cd97-4591-9f13-f2cd8e3ccd5c', 'cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'Extra hot', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('279928e4-80a5-4d46-bfc3-c716f14ec2b0', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Mince', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7f39a3c3-006e-424b-b47f-8b4966e68aa9', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Steak', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7554f01a-b2f6-4293-bf06-c90e1c8d3068', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Roast', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2491c2db-91eb-42a6-ad84-af1223fcbde2', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Diced', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ed73893e-3ea8-4f39-8be2-71cdb733a270', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Strips', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6591f8d5-7fd5-417f-906c-81ee4ab45c94', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Fillet', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2ccba53c-17c0-4bb0-be24-04c04d1410dd', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Breast', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('51c71be5-b947-439f-84d0-950bebefd40e', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Thigh', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1cbfdd06-457e-41a2-93b4-dae4f6cafbc5', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Wings', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('459aba62-083d-4685-8886-471b054a55a3', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Drumsticks', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9e303b66-48e0-4ed8-88f2-f9712a9490fe', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Whole', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0be9215e-4214-4e6f-a286-84ffa1377a6b', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Chops', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ddf5c7e0-6993-4779-ad17-16311a70b1bb', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Cutlets', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('397c417e-dddd-4975-979e-b7a71f4c68c0', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Ribs', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7d0478ed-0501-45ea-8097-d78f7b0bcc20', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Sausages', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0dbf39c6-4a91-449c-ab86-6b2514befb9f', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'Burgers', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('eab7fee5-3473-4bb9-bed9-9f43676d3cb4', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'Full cream', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f667a3cf-d5d5-4192-a5c1-c0fa0e36558c', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'Reduced fat', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ebdcd144-17b2-4f7c-aa12-07da3ec6e315', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'Light', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('daefd23a-8428-4762-95a4-41413314d910', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'Skim', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9dc7e713-39e6-4f9a-b885-02f919811217', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'Fat free', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('08dac597-ff21-4571-af81-cda099d1cc08', '01a51d2b-b409-4a6f-99ad-c3fca6839988', 'Cow', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d0899331-de23-4a59-8eae-6e954848f605', '01a51d2b-b409-4a6f-99ad-c3fca6839988', 'Goat', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3fcae197-94ed-4b9b-ba21-7ca12e766745', '01a51d2b-b409-4a6f-99ad-c3fca6839988', 'Sheep', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('11598bb4-6da2-4166-9566-dc878f09629a', '01a51d2b-b409-4a6f-99ad-c3fca6839988', 'Buffalo', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7111455b-b3a9-498d-ab44-e9a90d28d26d', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Shiraz', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b43bf09f-8c54-4f5a-82fa-fa931bb0e494', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Cabernet Sauvignon', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('250bf5d3-fb45-487f-b842-2579eeb69880', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Merlot', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d1e2357e-a4fc-473b-9424-66dcf3145de5', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Pinot Noir', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b150e071-128a-465d-9f2e-0e18131b99cd', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Grenache', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('46f6c459-7e47-497c-8279-f78b66dea062', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Tempranillo', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f96df549-7819-4a2e-87da-eac78330d0a4', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Malbec', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('302f5f6a-2b1a-4957-b0ce-d22562ceea8b', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Chardonnay', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7ccf7c86-5962-4ba0-9e41-dcb5fa7ccacb', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Sauvignon Blanc', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('97c4c06f-1535-47c0-b2e3-bc3576f71727', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Riesling', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('131eb413-80b9-4ec1-9245-44ec86f797b6', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Pinot Grigio', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8d6ecaa1-f16c-4203-9d40-b15de5474f4f', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Semillon', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1c954cbe-a5d1-4184-b2db-b416cbfa9dab', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Moscato', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('55865f87-67ea-4fd0-b183-3fa9fe740565', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Prosecco', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('088214ce-7b26-4427-9e89-336ac350d002', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Blend', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('69b8c33d-3114-4d50-8504-1616aa5fca09', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'Other', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('59bceaef-8eb4-432b-bda5-b8b7f2ff9c8f', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Lager', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8c28bc64-5e7f-4c2d-bc2e-38b80ea93978', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Pilsner', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('91f4998b-cf97-41d8-840f-f86459212973', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Pale Ale', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7b090e0e-402a-428c-b6eb-739429af9526', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'IPA', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9496ddf7-d869-4106-8ed0-b3c887390f8b', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Ale', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b5b2c3f9-2e9d-419e-b7cc-dad490e50d17', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Stout', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('31893b25-25f5-42ab-a736-20f437673ce2', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Porter', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('664b2df4-ebbd-4176-8000-276de27c9932', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Wheat Beer', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('49357b29-1064-402c-9acc-23a74edcf079', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Sour', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('64668af1-251a-42cc-b3ad-b02f056f93d0', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'Ginger Beer', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c81fcee2-170d-445f-86f2-3b15e68f2561', 'fd35283f-2e39-4d0e-a2e8-c9a4d55986ad', 'Light', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fcc7c092-f573-47d9-91c6-42a586117f15', 'fd35283f-2e39-4d0e-a2e8-c9a4d55986ad', 'Medium', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e9855bbc-61c9-47f2-8aa8-6c3b94717ca6', 'fd35283f-2e39-4d0e-a2e8-c9a4d55986ad', 'Dark', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('aaca6959-e73e-4563-a2b6-5c8f0da64fdb', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Tablet', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6a24a8dd-d6f0-497b-baa7-713700e275dc', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Capsule', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4d192632-f23f-4da4-b455-441fcd7c156f', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Soft capsule', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('efdb56c2-583b-43c4-9abd-1d198645cd5b', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Liquid', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0d5c293b-8116-4208-9e73-68a71d8295e1', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Powder', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('45acaefc-5a9e-4e49-96e3-6b4a36c82981', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Gummy', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5d133597-66b9-40a2-888f-7738d08618d7', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Spray', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4740860b-af06-420a-8554-20189885e4ac', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Cream', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fe97066c-0a29-4e17-b29c-57c10e22586d', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Gel', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('41c6aa7b-3968-4211-aee9-b1acdb365388', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Drops', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('971c8831-2659-4d13-904f-45174723f8ad', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Patch', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('375b9c41-6d94-4016-b8ca-8c90978c824c', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'Lozenge', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('bcf21ef1-dd9e-4a21-987f-1ac87cf983c6', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Unscented', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9f4255fd-5a3b-46bb-9224-48eda8d63c6a', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Original', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('09c5956a-c47b-4adb-807d-d6ecd27fff7a', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Fresh', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4c2d1a8a-8190-4202-833b-ce81c7eeeb37', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Lavender', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c45d226b-c52e-4993-8676-35878e5033f6', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Lemon', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f3973d15-86d8-44e3-8186-20c8b479dfad', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Citrus', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('bffa6c10-490e-44c7-aef4-2363893998ad', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Ocean', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('deb026c8-678b-4ab6-8b00-aa1d45cd4076', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Floral', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2b87abb1-5bc0-43d9-ac81-50cc43009e0a', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Rose', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('139639a0-91b6-4113-88d4-e25b0ab13439', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Jasmine', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9535d8f2-392b-4a33-9dcd-ab6313a5cbbf', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Vanilla', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d78da5a9-bdcc-4f14-83a8-4c7df00cee3f', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Coconut', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2c6d3741-97e0-4265-9ba0-0d42359a193c', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Eucalyptus', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('174edd3e-6b22-4578-9931-16d435daaa0a', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Mint', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e0c71519-418b-417a-abb8-f572f0fc5019', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Sandalwood', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5a086b6e-57e5-470d-b43b-ff6dbc36ffae', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Apple', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('307c6e30-3354-41da-bc45-4fe3b6fca808', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Berry', 160, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b6be28f5-6685-4b8f-850c-dd181b07109e', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'Cotton', 170, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2c914da6-3954-4975-86e5-1b2fc2f45488', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'All skin types', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d8ce0808-66f6-4e67-96d0-c33d8c346255', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'Normal', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d4a54402-2763-444a-a3ab-2792d27e6d6b', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'Dry', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c14ef08a-1e39-4393-923b-2c21f9fa4249', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'Oily', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('59a24906-61ea-491b-83a5-bd11e819af28', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'Combination', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e9a1ea23-64f9-4450-b9d4-26d2f5920d90', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'Sensitive', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('06f6ea42-6e1b-4920-aa8e-245b78461d20', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'All hair types', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ccc045a2-498b-4bef-8826-6b4443787cd2', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'Normal', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('55423b4f-e784-43d9-8e5d-5bf468bedc9b', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'Dry', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('82ee2b9e-8c52-4d59-9093-48d25fe62e33', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'Oily', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('66b43872-3acb-4703-bec6-ff5a8aae28f5', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'Curly', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9034ef50-33a1-4fe3-9047-94fd31d230e2', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'Fine', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('88bec9c2-135e-4d2f-8147-e6df0791de3e', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'Coloured', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b8b8a87a-75bb-46f0-8b77-a5afd6a410f4', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'Damaged', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c0e7d681-f006-4e1a-ae48-6ed1bc68d054', '25240360-3403-4890-b923-17f34a2265a4', '1 ply', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('50b29096-5bd1-471f-b1ac-2b8414beaacf', '25240360-3403-4890-b923-17f34a2265a4', '2 ply', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6f843eed-3494-41ce-92fd-e8f0ec48b4aa', '25240360-3403-4890-b923-17f34a2265a4', '3 ply', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('91b644f5-1d8a-4238-ae22-6951feab03b4', '25240360-3403-4890-b923-17f34a2265a4', '4 ply', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7ade4e71-2219-47f2-9c77-7c396134d866', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '0+ months', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('15904fe5-348d-4058-883a-0175459d09ec', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '3+ months', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f7bbf1de-2830-4ffe-9fa7-f40b400a3147', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '6+ months', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0d89b0de-f093-4235-9946-f11212950c8d', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '9+ months', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a4e9623e-c1c7-4dcb-829e-bcde1f0a4bb3', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '12+ months', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d92bbbe0-4948-4a6a-8400-753a05731eec', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '18+ months', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ea6d6ecb-569a-4110-b6ca-95e9a8949e28', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '2+ years', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a0da35a3-7035-43b0-b44c-fa16a9c1cb0c', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '3+ years', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c104f1bb-8917-4363-815c-19530160c432', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '4+ years', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fdd17141-8326-4203-82f3-29c51010002f', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '5+ years', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8758788e-cc07-48f5-b7c9-21bef1540aed', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '6+ years', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1fd1fe4a-b71c-41a5-8720-0992ebf7bdc2', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '8+ years', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('354c87c0-3485-4036-bc37-6be29cd2db01', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '10+ years', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('53402637-92e7-4ee0-a72f-ed67fa5b0f66', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '12+ years', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3d439f6f-5550-477c-874f-391a714985c4', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', '14+ years', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('23164035-bd6a-4eb5-8495-1643c807e433', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', 'Adult', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('933c6d69-e8ac-4118-a13d-2969585d1f95', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'Newborn', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('bac6b621-654e-4780-ad89-8c73ea5f7368', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'Infant', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('71401cda-f782-4eed-b7ec-588abce3c631', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'Crawler', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8810f006-fc65-4e27-a15e-1d6d97f55a0c', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'Toddler', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ac3909d7-d99d-4e21-91f2-336cdb6abfec', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'Walker', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('25169fe3-4800-44a5-b7ed-5396b52223c3', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'Junior', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('127ee240-426e-479a-a854-30f90aea5b6e', '847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'Dog', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('133630a8-3733-4fe5-b499-5c0f325b36df', '847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'Cat', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a8ae2766-b2a5-4211-97c3-46fea7d3eddc', '847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'Bird', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('509bc69a-a9fd-46da-a0ca-6e53ac136276', '847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'Fish', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7e692dd0-d23d-46c1-b1b4-a3dad18ecf24', '847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'Small animal', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2e191fed-ce76-420b-8793-6a32d84e4009', '847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'Reptile', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0e6ac368-b1dc-451a-98fc-694aab644e46', 'beed8d80-ef23-4a43-a4fc-fb404b3ef0db', 'Puppy or kitten', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('efa63d7f-d75a-42e9-b1e0-636c1036b5d1', 'beed8d80-ef23-4a43-a4fc-fb404b3ef0db', 'Adult', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('214d570d-8511-4cbc-93ed-ee1faefd8dc6', 'beed8d80-ef23-4a43-a4fc-fb404b3ef0db', 'Senior', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('153b46ea-3ce8-4f6e-a787-36fbddd494d0', 'beed8d80-ef23-4a43-a4fc-fb404b3ef0db', 'All life stages', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('41812c50-a397-4974-954a-489c3190b7ca', '79d4ac7a-4522-4f41-98ff-2e63f56195f3', 'Small', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('df559634-2310-48b7-be73-838f761ca8bb', '79d4ac7a-4522-4f41-98ff-2e63f56195f3', 'Medium', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('67626f4e-c2ed-4efa-bd9e-80e396329aee', '79d4ac7a-4522-4f41-98ff-2e63f56195f3', 'Large', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c6eea7d8-54b2-4811-9c86-8ccda1ec4756', '79d4ac7a-4522-4f41-98ff-2e63f56195f3', 'Giant', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c34aa8a5-e98d-4a08-9461-471f86148750', '79d4ac7a-4522-4f41-98ff-2e63f56195f3', 'All sizes', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5995026f-e3b2-4bde-9e82-43b3ce6c8216', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Black', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('252bf3f3-0dd5-4fd6-b9ee-947e9051c4f8', '7571f1aa-fa57-4faf-a896-1457187cf077', 'White', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d3a481dc-07d0-4609-aab5-926bb22f6d95', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Grey', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e1256abf-702c-4e48-a751-2b223188b4b8', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Silver', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8bb06ac2-183a-4ffb-85f6-c84d404bddd4', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Gold', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9b202453-dd9b-43b6-a987-0de06d80d30a', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Rose gold', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('45ded4cc-5535-4ad0-af85-0fb0926f945f', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Blue', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c46fd5b4-e633-499b-888a-3139d535dde2', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Navy', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2cd1e71b-7234-4a7a-9ce0-e8756189ea43', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Red', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7ed68de0-ce46-4c98-90d2-7fc6458f4a8d', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Pink', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fdab25ac-1e7c-400b-bd87-b1eaaae1609d', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Purple', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('948ba4c7-2056-4100-8313-2068392dc7e8', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Green', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4a1e731c-95c0-490f-bbd1-06c2824e9662', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Yellow', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b430aee9-d6b5-4f41-a23e-1f81c4b50f3c', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Orange', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('44b46c14-95de-48cc-bf5a-4ee6a31bbc15', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Brown', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5d9d6d37-4f0b-4de0-bbde-8ff23f0a921c', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Beige', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9980302e-b8a1-459b-b264-e3b5075343d2', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Clear', 160, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('aa76ff43-df6d-42d9-9f41-015da4026c18', '7571f1aa-fa57-4faf-a896-1457187cf077', 'Multicolour', 170, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6ed0b8d9-1c18-4a9d-bbb9-8f4bb32169df', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Stainless steel', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a6403e83-fa93-46e9-8326-11f6b2bc7d8a', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Aluminium', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2ae69a24-00df-4749-b904-65870cea0f4d', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Cast iron', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('68460d40-2a90-4543-bf43-6ae06dfb0755', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Glass', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('dda8a049-3181-42a4-99f6-322ea88f7756', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Ceramic', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b29f0261-0bb0-4b2a-8ca6-748043d9f1af', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Porcelain', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b75ea5cc-6a86-4631-a265-f2373b1ab22a', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Stoneware', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e17ce51b-6795-446b-a70b-81c7b5d3a904', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Plastic', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7e4f5094-a055-4fc4-a8cf-30aff55e9b84', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Silicone', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('49445076-6eda-4f32-b7d0-96cb3d8beddb', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Wood', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0db05137-771e-41cb-b05b-cc41e9b22bd4', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Bamboo', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('33506cc1-5d30-407d-8756-c33e6f617d06', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Cotton', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('843637a9-4bd3-4f5e-aed7-95927e8a40a5', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Linen', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c4a5f764-9b7d-4df8-9291-c440911b8307', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Polyester', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f79b3d3e-668f-4dbd-8f31-add1bf8925d8', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Wool', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e070279b-7e0e-4779-96f6-377e7caa97d7', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Leather', 150, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ed78bd05-2a34-45e9-8a79-45a039f2ef8b', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Metal', 160, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b5b275d8-60b4-40e3-b479-221aefd5f64c', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Paper', 170, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8d371f54-064a-48c2-96be-5fd955ab0506', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Rubber', 180, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c310c9ab-ee57-48e8-917d-54f20dcfa70d', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'Microfibre', 190, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c5ac8398-6dfa-4182-b958-e54ecbeabaaf', '6cbf58e6-012f-4446-b725-de87463ccfc1', 'Single', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('823c1b59-6dd1-4a66-9f1d-bbee8f464d11', '6cbf58e6-012f-4446-b725-de87463ccfc1', 'King single', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('621335d3-de3e-4787-97d2-385aa3f77423', '6cbf58e6-012f-4446-b725-de87463ccfc1', 'Double', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('74721813-d148-4681-8ecb-6232bb0bf6ff', '6cbf58e6-012f-4446-b725-de87463ccfc1', 'Queen', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('db1086d7-3d04-4ee7-8eae-ad7ffa92d765', '6cbf58e6-012f-4446-b725-de87463ccfc1', 'King', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f45a37b5-96ea-4046-9e3f-7b391c8bf771', '6cbf58e6-012f-4446-b725-de87463ccfc1', 'Super king', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('78f9fd6e-4ca2-4731-8229-96f31a7547b0', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'Mains', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c375a1d5-568c-4c44-afb4-f559141e88f2', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'Battery', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('4186ff48-afa4-4fe8-8cd6-ef175d9f223f', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'Rechargeable', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('cb8b4e7b-57a7-4af0-8f03-206a4915274d', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'Cordless', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c0a246c2-14a0-4874-aa41-9fff62d8c402', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'Solar', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d5c1c024-825c-4778-8a99-e3025688f087', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'Petrol', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('db8fa8d7-b5db-483c-b9ce-9014fc867a7d', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'Manual', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f5b92a5d-e1ec-4e9a-a379-21d9ee4b4e65', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'USB-C', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fff85934-9c0b-4a85-abe1-74a4b3c0472c', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'Lightning', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e30e7ce1-e50c-4bf9-9241-3d61ea5d5871', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'Micro-USB', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e3c01aab-0ecf-424a-b954-58fd74f576d7', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'USB-A', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fed54010-02b4-4c4b-9e17-5e2402dfcf4a', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'HDMI', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6f6ed15b-88a0-4952-b859-747c3cfc1bbb', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', '3.5 mm', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0e20a256-6fdd-4a32-a031-6d33cff89d8e', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'Bluetooth', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3608ce3d-6e4e-4cd7-9f3a-52520d94876d', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'Wi-Fi', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d2fa226e-0636-49bb-a559-ccc808744ce7', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'MagSafe', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('bec96aaa-5c15-493f-bb5e-b9a4a09b8f08', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'iPhone', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0f59e3e3-841c-42f9-aaa7-a61e0bd3f07b', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'Samsung Galaxy', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5d88235c-3b97-4b20-b042-d9d677c1e843', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'Google Pixel', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('90bfb9eb-0d94-4a94-bead-3c0c20f6e784', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'Android', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('072b8872-7370-4109-83e1-67ee5bd6a6a5', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'iPad', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b815b9dc-52f7-4f21-9542-bc582611c56d', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'Mac', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ecc647b8-18aa-4b72-8215-d576606770c1', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'Windows', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5a356268-d40b-4771-bbeb-9fa89b7faad9', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'PlayStation', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e333bbc8-fb3b-40de-bc68-58be2f6728f7', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'Xbox', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b3d836ea-35b1-4ce4-85dd-45b404641481', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'Nintendo Switch', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c25afa22-7053-4840-9615-5fbcd38b50a5', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '16 GB', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('018b35cc-2924-454c-8f14-139aead7a9e3', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '32 GB', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b4e0e348-3740-44de-ba85-866c7962f393', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '64 GB', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('484d9cff-4381-421b-93d9-4af71ec33381', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '128 GB', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('7c7d4038-f3e6-4c02-8f59-9e4ee3143941', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '256 GB', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2ae0a1e7-70fc-429d-ba95-3644c55c677e', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '512 GB', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('bf4408e0-57cb-49d7-a0e8-39e31447c266', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '1 TB', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('851b7f45-3f7c-4728-a1d3-51dfb52ba46d', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '2 TB', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c09b221b-7695-49fa-9b71-80114faf9ee3', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', '4 TB', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('dee12cf3-f355-465d-bd9b-311a2fa9912e', 'fd6aa866-651b-4365-82ad-d1226a1d4d7b', 'HD', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a1e64f11-838b-4291-aa41-490023790135', 'fd6aa866-651b-4365-82ad-d1226a1d4d7b', 'Full HD', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fd7c262c-9e84-48ba-a27f-a45c073baacd', 'fd6aa866-651b-4365-82ad-d1226a1d4d7b', 'QHD', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('027c8d91-87e4-415f-a375-a39a30c419e3', 'fd6aa866-651b-4365-82ad-d1226a1d4d7b', '4K', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('525b6b8d-4bfd-46ee-bf48-e2c2b7b021dd', 'fd6aa866-651b-4365-82ad-d1226a1d4d7b', '8K', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('54fd1513-5871-440d-ba2b-a53a263c7578', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', '1 star', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6c0a6347-176a-40ff-a4c1-7ba9f8ffa176', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', '2 stars', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3297179e-a4ac-4c34-8f72-49b2fa51040e', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', '3 stars', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0f456a41-752b-433d-8210-7179b48b9bdd', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', '4 stars', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('fa6c9635-cc10-4689-8a83-fb89b1b1b9dc', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', '5 stars', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('70ac464c-85dc-443a-b5a3-991b6af13c2c', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', '6 stars', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c0f33208-9e45-4264-9bef-6e80ba9c755a', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', '7+ stars', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e78e74ec-10a8-42c8-be8b-fdb42ca5e104', '5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'Women', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b2337e66-38b8-42c0-b5d9-c1af2205d733', '5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'Men', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('68e39048-dba7-4daf-8f81-93f3cfbe4cac', '5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'Unisex', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('cecfa40e-cd70-4630-a8ae-b1aee24ad972', '5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'Girls', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('0a57b052-c887-4cc4-a68f-91a6d1ff98aa', '5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'Boys', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2ee000a4-ca0c-40e4-97de-8bd22b4b0fd7', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '000', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5258c386-ed35-40da-b08d-eda33378effe', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '00', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9603560e-c36d-4584-b07b-3932aa9357a0', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '0', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('cbf4d11a-da55-4fec-8530-62dce750bbe6', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '1', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('55be4e9e-1f87-416f-99c4-0a371f9f9fbe', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '2', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8037c4a8-5b55-4ed8-9d12-7f3b35368c57', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '3', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('76d07227-4d63-461f-9a2d-061a251b0f10', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '4', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1b04f3ba-6b76-4a6d-a2a3-3f1488d706e6', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '5', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('af6fcccd-d47e-48c1-ab1a-200182bc1056', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '6', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('72d722f6-7c28-480a-8dc1-909557ca1a6a', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '7', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('572b84e2-c963-4cf2-a9aa-8c90f81e7d67', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '8', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('14d57e36-4ada-4f20-9d0c-a26eab1cd3ec', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '10', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d503f5f7-2f6c-4d7c-8cb7-c869ca3bd1fe', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '12', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c32f988a-6415-4c1f-b4cf-7aa2e30c16db', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '14', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('043a98de-164c-465f-bec7-b61542b85dae', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', '16', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('8a5f6cbe-40aa-4ea7-9de8-98b4968c86d5', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '1', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e648c1f9-b087-41d5-a64e-2a2b2934cfeb', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '2', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('80b4072b-5e1c-43e3-9b93-c7ab1e911c32', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '3', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('5af41736-3ba9-4f06-8513-fef10c3356ed', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '4', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ab0aab57-181b-4ef1-8ae4-d62f36e48e16', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '5', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('234d6590-08ee-401a-a028-f1c4fe0309bd', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '6', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6dfd81cf-7e2a-4ec9-9b6b-f5e4d2e4c660', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '7', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9927fe05-edb7-4794-a2a5-a75a3b27e530', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '8', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('629e4caa-6c3c-40c1-856e-b680eb63239d', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '9', 80, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('2fab25d9-93b3-46de-ad4a-c8cc7dcaa55f', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '10', 90, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9fcc0149-5ce8-4f8a-8edd-46b25a905d15', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '11', 100, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c8305966-5659-436b-99ce-bd557b4e90b2', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '12', 110, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('45da10bb-8fcb-445f-be40-869a1b4b286c', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '13', 120, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('18020c2b-5c1c-439a-83d6-8ed605487970', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '14', 130, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3fbb54c6-cdce-4b97-aa9b-5e869a79c0f0', 'd6860b2a-8232-4b83-838d-056d7eb96fba', '15', 140, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e6394b9c-034e-479f-aa6c-0ae9a258dbde', '5522c0fb-2f0b-46e0-8e9a-ee3945f05cec', 'Full sun', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('211982b9-349e-4a9d-8230-4896cae00b0b', '5522c0fb-2f0b-46e0-8e9a-ee3945f05cec', 'Part shade', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('30962763-384b-4d8c-9ee1-7db076075198', '5522c0fb-2f0b-46e0-8e9a-ee3945f05cec', 'Full shade', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1af28fc5-8336-45d8-ab71-484bdf832459', '8f736bbc-8745-439c-a7b9-03dcf68d29e0', 'Indoor', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('49ffa080-05d6-4bf1-ade7-c9b92717560c', '8f736bbc-8745-439c-a7b9-03dcf68d29e0', 'Outdoor', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b01d4ae0-cd0c-4f8a-92a5-e179e14f8daa', '8f736bbc-8745-439c-a7b9-03dcf68d29e0', 'Indoor & outdoor', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('b31cd744-98ad-4e42-ba73-588e80d094c9', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'Flat', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1073d03d-a612-4e1b-b1dd-5c1040dca758', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'Matt', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('bec1aaa6-cf3a-4c33-8006-fcb7245987bf', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'Low sheen', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3a55ff85-ecb1-49a3-8b2c-14f497f73cc1', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'Satin', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('df1d67df-850b-4afe-92cd-5c2a1ff89065', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'Semi-gloss', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('9f1147c4-e3e5-4d13-a18e-50f198d9b84b', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'Gloss', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('f6460848-0452-4fbc-9281-6fc0b9239e94', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'A3', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e4f43e65-1edc-466c-b8a4-ae93db1f7561', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'A4', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('132df9a3-bc55-447d-985b-df66c35d6fac', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'A5', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('d979866f-6545-4e63-b0c8-f14a60bc6166', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'A6', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('80656ad8-99e8-443f-aa8b-7f1b136753bd', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'DL', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('331ed9c8-ab7a-4d1c-bcdb-2fcc2c04dfc8', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'Letter', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1ca2376e-8e79-4f44-a994-a972af926083', '31be5999-758e-4e68-a141-60a0323b4149', 'Black', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c3c50cc8-26f4-407a-a4d8-c71793b4141d', '31be5999-758e-4e68-a141-60a0323b4149', 'Blue', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('23dedf54-f7f3-4948-b39a-cb877c07bb7e', '31be5999-758e-4e68-a141-60a0323b4149', 'Red', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('6d9431a4-01e7-4273-8996-74aac93d8748', '31be5999-758e-4e68-a141-60a0323b4149', 'Green', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('c9562737-8e6d-4f7a-8a1b-e13165054850', '31be5999-758e-4e68-a141-60a0323b4149', 'Assorted', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('84e948fc-d3e5-4e91-8abd-71ffd79978e5', 'fc0e873a-abba-4bb2-be5a-731ef504f2c9', 'Lined', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('3b3d220e-b793-4d1c-9b2f-da64547c7c6b', 'fc0e873a-abba-4bb2-be5a-731ef504f2c9', 'Grid', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('884a67df-1d20-49e5-aeb7-ccc644ea8761', 'fc0e873a-abba-4bb2-be5a-731ef504f2c9', 'Dotted', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ae35013b-b792-4a4f-8fc5-aa35a79d3b54', 'fc0e873a-abba-4bb2-be5a-731ef504f2c9', 'Blank', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('41f862b3-0964-4001-b313-77a78cbe72fa', '7a01cc82-de28-482a-beca-f9a72234e4de', '0W-20', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('1a0d7102-4a83-4483-9f66-b061f1cf8622', '7a01cc82-de28-482a-beca-f9a72234e4de', '0W-30', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('93bfe2ed-94b3-4c11-8db6-304c250e4bd2', '7a01cc82-de28-482a-beca-f9a72234e4de', '5W-30', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a1bfabbe-a641-4783-bac7-edfb2ff0796b', '7a01cc82-de28-482a-beca-f9a72234e4de', '5W-40', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('17deb003-2ed4-47fa-84b3-e01f77e76577', '7a01cc82-de28-482a-beca-f9a72234e4de', '10W-30', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('eff96096-7a87-46b0-a2f6-e2993d6e19ba', '7a01cc82-de28-482a-beca-f9a72234e4de', '10W-40', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('e44fe057-d16b-473c-926a-3225717fea5e', '7a01cc82-de28-482a-beca-f9a72234e4de', '15W-40', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('02b42348-9ae6-40dc-a10c-0671c2dfdc38', '7a01cc82-de28-482a-beca-f9a72234e4de', '20W-50', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('efd8250a-65ba-4289-837f-f74f77292145', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Birthday', 0, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('47837f64-b108-46f3-b7b8-37408d6bf616', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Christmas', 10, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ea3d9662-3817-4ae3-b791-6eb293b312bc', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Easter', 20, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('ae8e0c34-2659-4c15-ac12-12baaad2a704', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Halloween', 30, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('cab7129c-bc0c-41da-b725-43b7d528e1d8', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Wedding', 40, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('a1fabaca-ede1-4ef9-9194-54cbcba9d578', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Baby shower', 50, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('50149c9c-7d5c-4336-a90a-07d1e10197c8', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Graduation', 60, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('565fcb71-5148-40ec-8dd1-962c8fc28a49', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Australia Day', 70, 'active');
INSERT INTO public.attribute_allowed_value (id, attribute_definition_id, label, "position", status) VALUES ('23af149f-5b3c-4378-b0df-7eda53ba6472', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'Any occasion', 80, 'active');
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('192b32ff-c652-4d09-a251-bdcb03c0d6ae', NULL, 'pet', 'Pet', 140, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'paw-print', NULL, '{pets,"pet supplies"}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', NULL, 'drinks', 'Drinks', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'cup-soda', NULL, '{beverages,drinks}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', NULL, 'bakery', 'Bakery', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'croissant', NULL, '{bread,bakery}', 'ambient', 'gst_free', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('31d06abf-7726-4434-a22d-98d0e59932ff', NULL, 'hardware-and-tools', 'Hardware & Tools', 210, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'hammer', NULL, '{hardware,tools,diy}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', NULL, 'garden-and-outdoor', 'Garden & Outdoor', 200, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'flower-2', NULL, '{garden,outdoor,yard}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4635c341-a284-4200-b558-22b2d2925291', NULL, 'electronics', 'Electronics', 170, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'smartphone', NULL, '{tech,gadgets}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', NULL, 'fruit-and-vegetables', 'Fruit & Vegetables', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'apple', NULL, '{produce,"fruit and veg",greengrocer}', 'ambient', 'gst_free', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5528b705-b109-45a4-84d0-e746f4448440', NULL, 'frozen', 'Frozen', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'snowflake', NULL, '{freezer,"frozen food"}', 'frozen', 'gst_free', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5b756c67-bf1a-4f8a-9551-c22a5d73e64d', NULL, 'automotive', 'Automotive', 240, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'car', NULL, '{car,auto,motoring}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('678d06fa-c563-46fd-9c14-00e325edb383', NULL, 'sports-and-fitness', 'Sports & Fitness', 230, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'dumbbell', NULL, '{sports,fitness,gym}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', NULL, 'clothing-and-accessories', 'Clothing & Accessories', 190, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'shirt', NULL, '{clothing,clothes,apparel,fashion}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', NULL, 'household-and-cleaning', 'Household & Cleaning', 150, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'spray-can', NULL, '{household,cleaning}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('965593c2-2b7a-4620-8050-8966f73b1a35', NULL, 'baby', 'Baby', 130, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'baby', NULL, '{baby,infant,toddler}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9bfbb69a-3c63-432c-9a63-83336087be6d', NULL, 'liquor', 'Liquor', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'wine', NULL, '{alcohol,booze,"bottle shop"}', 'ambient', 'taxable', true);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b384a159-c8e7-46e9-bbab-eaaef3cb382a', NULL, 'office-and-stationery', 'Office & Stationery', 220, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'pencil', NULL, '{stationery,"office supplies"}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', NULL, 'dairy-eggs-and-fridge', 'Dairy, Eggs & Fridge', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'milk', NULL, '{dairy,fridge}', 'chilled', 'gst_free', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', NULL, 'ready-meals-and-deli', 'Ready Meals & Deli', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'soup', NULL, '{deli,"ready to eat"}', 'chilled', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c70ccb07-84a9-40f2-a078-7db25c9f0ae6', NULL, 'party-and-entertaining', 'Party & Entertaining', 250, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'party-popper', NULL, '{party,entertaining}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', NULL, 'pantry', 'Pantry', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'wheat', NULL, '{grocery,"pantry staples"}', 'ambient', 'gst_free', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', NULL, 'meat-and-seafood', 'Meat & Seafood', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'beef', NULL, '{butcher,meat}', 'chilled', 'gst_free', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', NULL, 'health-and-wellness', 'Health & Wellness', 110, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'heart-pulse', NULL, '{health,pharmacy,chemist}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', NULL, 'snacks-and-confectionery', 'Snacks & Confectionery', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'cookie', NULL, '{snacks,confectionery,treats}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', NULL, 'beauty-and-personal-care', 'Beauty & Personal Care', 120, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'sparkles', NULL, '{beauty,"personal care",toiletries}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f8080386-e82f-4fd7-94cf-989daae46750', NULL, 'toys-and-games', 'Toys & Games', 180, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'toy-brick', NULL, '{toys,games}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f92e807e-59a0-4cab-a550-cda3de2610be', NULL, 'home-and-kitchen', 'Home & Kitchen', 160, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'utensils', NULL, '{homewares,kitchen}', 'ambient', 'taxable', false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('033db0ad-72b0-4c69-94c3-09f45036770a', 'be2678f6-5832-4121-b3f9-842838027b3c', 'sandwiches-and-wraps', 'Sandwiches & Wraps', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sandwich,wrap}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('05e7d705-704c-4b0d-842c-96fe8d9bfd16', 'be2678f6-5832-4121-b3f9-842838027b3c', 'sushi', 'Sushi', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sushi rolls",nigiri}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0b063291-5d5c-4c00-a4ce-8a902f526036', '678d06fa-c563-46fd-9c14-00e325edb383', 'team-sports', 'Team Sports', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0b41bb0b-61ac-465a-8987-65544c5b8959', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'bin-bags-and-food-wraps', 'Bin Bags & Food Wraps', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0d15b8fa-f746-4a6e-9845-747069f0766a', '4635c341-a284-4200-b558-22b2d2925291', 'computers-and-tablets', 'Computers & Tablets', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'laptop', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('125f7f82-f27e-4fe5-8f42-6dd7586bfd07', 'f8080386-e82f-4fd7-94cf-989daae46750', 'baby-and-toddler-toys', 'Baby & Toddler Toys', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"stacking toys","toddler toys"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', '9bfbb69a-3c63-432c-9a63-83336087be6d', 'wine', 'Wine', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'wine', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('14f2bf0f-98ac-4c98-a579-9c7ca528704d', '4635c341-a284-4200-b558-22b2d2925291', 'cameras', 'Cameras', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('15731435-69db-4c7b-8469-299fc8e44940', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'cheese', 'Cheese', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('15d22293-d640-4a09-a6e5-21eb5132501a', '31d06abf-7726-4434-a22d-98d0e59932ff', 'power-tools', 'Power Tools', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'drill', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('15eb3adb-2e94-4267-b12e-decdf06bf10f', '31d06abf-7726-4434-a22d-98d0e59932ff', 'plumbing', 'Plumbing', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('15ff53bf-a2e2-4ebc-8f0b-fc9d5655f4af', 'e63b64a9-1066-462b-8b4a-374439c8cb4d', 'seafood', 'Seafood', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'fish', NULL, '{fish}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('162cd92e-0d15-44f5-a62c-9a481d058ca5', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-fruit', 'Frozen Fruit', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"frozen berries","frozen mango"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('167cea1d-401b-4adb-b351-17e56cde56ed', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'oral-care', 'Oral Care', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{dental}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('183e9af6-31db-482e-9b9c-e15ec05e2935', '5b756c67-bf1a-4f8a-9551-c22a5d73e64d', 'tools-and-emergency', 'Tools & Emergency', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1893d738-ac19-470e-b360-245bc9c1c9de', '4635c341-a284-4200-b558-22b2d2925291', 'wearables', 'Wearables', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'watch', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('18fa6fd4-fe57-464f-b654-72617c5fc774', '4635c341-a284-4200-b558-22b2d2925291', 'printers-and-ink', 'Printers & Ink', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1945e880-a2ee-47be-bbe1-7c17baf150c0', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'laundry', 'Laundry', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'washing-machine', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1a36b355-d5ad-4e1d-97ce-e243ade7fe55', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'furniture', 'Furniture', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'sofa', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1c916dc4-f57e-4549-9125-26ca995d086a', '9bfbb69a-3c63-432c-9a63-83336087be6d', 'non-alcoholic-drinks', 'Non-Alcoholic Drinks', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"non alcoholic","alcohol free","zero alcohol"}', NULL, NULL, false);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1ec1fd65-6500-4fe6-956f-c27e1f346425', '4635c341-a284-4200-b558-22b2d2925291', 'gaming', 'Gaming', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'gamepad-2', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1ff60ca1-ac50-45a7-a6e9-9fc18725ae1b', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'air-fresheners-and-candles', 'Air Fresheners & Candles', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"air freshener","scented candle"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('200bb0ff-7416-48d3-9f42-02125f6bd4e7', '965593c2-2b7a-4620-8050-8966f73b1a35', 'baby-toys', 'Baby Toys', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{rattle,teether,"play mat"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('20b48801-febd-45a3-8900-79ff87a15b81', '1abf72e7-ba91-436d-92bd-de01226f638e', 'water', 'Water', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bottled water"}', NULL, 'gst_free', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2160a898-f607-43ee-93cf-86c9dcc751d1', '2c179653-b496-493a-bcf9-0c3d83222397', 'sweet-buns-and-scrolls', 'Sweet Buns & Scrolls', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"hot cross buns",scroll,donuts}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('21b24302-0158-4ce9-a088-99d445dd8e8e', '678d06fa-c563-46fd-9c14-00e325edb383', 'cycling', 'Cycling', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'bike', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('22a487a0-39d6-471a-8acf-124a657b6b3d', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'pest-control', 'Pest Control', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"insect spray",mortein,"mouse trap"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('236309ed-53b2-4c95-aea1-7cb132688af4', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'cream-and-custard', 'Cream & Custard', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('23a88ae4-20bf-419c-be20-c1a6c0df0ec4', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'cards-and-wrapping', 'Cards & Wrapping', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'gift', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2587bdac-5a79-4bc7-a81c-22d664af36bc', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'fragrance', 'Fragrance', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{perfume,cologne}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('287bae7b-1ae9-4f9d-a1ba-3f5550d269a8', '192b32ff-c652-4d09-a251-bdcb03c0d6ae', 'dogs', 'Dogs', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{dog}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('29165967-abff-4ac9-af94-e59603292b34', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'rice-pasta-and-noodles', 'Rice, Pasta & Noodles', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('29751e11-a0d3-4685-b71e-046f2d4d506b', '678d06fa-c563-46fd-9c14-00e325edb383', 'water-sports', 'Water Sports', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('29d908db-0965-4a59-bbae-e89b491c347f', '965593c2-2b7a-4620-8050-8966f73b1a35', 'baby-bath-and-skin-care', 'Baby Bath & Skin Care', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baby wash","nappy cream","baby lotion"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2c10e65a-1261-4061-86a2-7f5b0fb2bd2e', 'f3e49362-4dce-4a9e-9c84-e497137adfe8', 'nuts-and-savoury-snacks', 'Nuts & Savoury Snacks', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3197ca63-1484-4b15-8560-676d81193b4b', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'feminine-care', 'Feminine Care', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"period care"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3270f78c-bad4-4c86-937a-859c54e44c2f', '2c179653-b496-493a-bcf9-0c3d83222397', 'pastries-and-croissants', 'Pastries & Croissants', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{croissant,danish,pastry}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3365942f-8075-4b88-8a56-897e57b623e1', 'f8080386-e82f-4fd7-94cf-989daae46750', 'building-and-construction', 'Building & Construction', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lego,blocks}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('341dc313-72a3-4417-adda-c1cb7c7179f4', 'be2678f6-5832-4121-b3f9-842838027b3c', 'salads-and-sides', 'Salads & Sides', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"pasta salad","potato salad",coleslaw}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('351f34a2-2a8a-48bd-afc8-3d5bbfca3398', 'c70ccb07-84a9-40f2-a078-7db25c9f0ae6', 'mixers-and-ice', 'Mixers & Ice', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('37e3f9b9-3d93-45d8-ab91-80a6b2322f6a', '42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', 'camping', 'Camping', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'tent', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('387f17c4-dbd5-4940-a5cb-5b0797ed4306', '1abf72e7-ba91-436d-92bd-de01226f638e', 'juice-and-cordial', 'Juice & Cordial', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{juice}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('39409e2d-0d71-4d53-8494-0e5fddac5c77', 'f29dacfb-cf14-4c42-b468-1db527363b70', 'sexual-health', 'Sexual Health', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{condoms,lubricant}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3a8bba6c-e063-40fb-8903-6b3e6982d608', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'bath-and-wellbeing', 'Bath & Wellbeing', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'bath', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3b3a1453-363a-46d9-acd0-f2ae7c03ae9f', 'be2678f6-5832-4121-b3f9-842838027b3c', 'meal-kits', 'Meal Kits', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"meal kit","recipe box"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3b3ef903-55c4-4ae4-bcd4-11aeb165405e', 'e63b64a9-1066-462b-8b4a-374439c8cb4d', 'beef-and-veal', 'Beef & Veal', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'beef', NULL, '{beef}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3e452d8b-0c34-4240-8fb2-d1e4d03340f7', '6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', 'kids-clothing', 'Kids'' Clothing', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{kidswear,"children''s clothing"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3f8e3985-1186-486c-9c3e-33c14298c4bf', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'bedding', 'Bedding', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'bed', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('416dbdd7-d2da-4f84-a24a-f0ee567a0a92', '2c179653-b496-493a-bcf9-0c3d83222397', 'bread', 'Bread', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'wheat', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('42f5b377-713a-41d3-9e77-fd429d7e2e81', '46639ab1-03b7-41bf-9152-5a4c48acbd7f', 'prepared-fruit-and-vegetables', 'Prepared Fruit & Vegetables', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', 'chilled', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('44ad6eb3-e91e-4617-a9ad-4be19c0f5ed1', '6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', 'womens-clothing', 'Women''s Clothing', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{womenswear,ladies}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('44f9eef5-e46a-420d-a679-060c78dbfb37', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'fresh-pasta-and-sauces', 'Fresh Pasta & Sauces', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"fresh pasta",gnocchi,ravioli}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4709837e-ce56-4dbd-82b5-bca62bae6fed', '965593c2-2b7a-4620-8050-8966f73b1a35', 'feeding', 'Feeding', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('474dae3d-30d2-4c51-b0f9-00552ef622e8', 'c70ccb07-84a9-40f2-a078-7db25c9f0ae6', 'barware', 'Barware', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cocktail shaker","bottle opener"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('483d3f86-55e8-4177-aebc-ed35a4ed56c6', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'makeup', 'Makeup', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cosmetics,"make up"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', '965593c2-2b7a-4620-8050-8966f73b1a35', 'baby-food-and-formula', 'Baby Food & Formula', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baby food"}', NULL, 'gst_free', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('49ddb078-2949-403e-ae10-99e789726b66', '2c179653-b496-493a-bcf9-0c3d83222397', 'rolls-and-buns', 'Rolls & Buns', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4afed016-0c9d-42e1-8153-2fffd918e7ac', '6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', 'footwear', 'Footwear', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'footprints', NULL, '{shoes}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4c03bdda-111d-4dbd-88c2-fb1841f63f25', '1abf72e7-ba91-436d-92bd-de01226f638e', 'soft-drinks', 'Soft Drinks', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{soda,"fizzy drink",pop}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4f1d51a3-d74d-4bd4-90d5-03ac48ada3e4', '192b32ff-c652-4d09-a251-bdcb03c0d6ae', 'fish-and-aquariums', 'Fish & Aquariums', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('50f671c9-f40d-47a0-a7b5-73cba00e3741', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'home-appliances', 'Home Appliances', 110, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('52514d1d-ffd8-4670-956a-9445217808e4', 'f8080386-e82f-4fd7-94cf-989daae46750', 'vehicles-and-remote-control', 'Vehicles & Remote Control', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"rc car","toy car",drone}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('52f801e9-0b62-49e2-a7b0-e2b0549487b8', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-vegetables', 'Frozen Vegetables', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"frozen peas","frozen corn","frozen mixed veg"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5328257d-712b-48bd-8cea-ff800e8f3a40', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'sauces-and-condiments', 'Sauces & Condiments', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sauce,condiments}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', '6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', 'mens-clothing', 'Men''s Clothing', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{menswear}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('58b2b291-19e9-4d08-b28f-6138de34d6b8', '192b32ff-c652-4d09-a251-bdcb03c0d6ae', 'birds', 'Birds', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5af6e2fa-cea2-428b-883e-279fa7ea91d9', '46639ab1-03b7-41bf-9152-5a4c48acbd7f', 'salad-and-herbs', 'Salad & Herbs', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'leaf', NULL, '{}', 'chilled', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5bcc3438-c494-49af-a884-88e9eb2cb53c', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'bathroom', 'Bathroom', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5d7e9c63-b496-4cdf-b1f1-db95b1b9788c', '42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', 'pots-and-planters', 'Pots & Planters', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pot,planter,"garden bed"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5d8a308b-7ea1-4c38-9c23-b679b0db5033', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'office-supplies', 'Office Supplies', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5ef90fee-01af-432a-974c-f38819aa7f0b', 'f8080386-e82f-4fd7-94cf-989daae46750', 'board-games-and-puzzles', 'Board Games & Puzzles', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6039ac6d-6786-42e6-ac52-b73c511074de', '42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', 'garden-tools', 'Garden Tools', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('61a5a614-11c7-408f-8162-edfdf4d80166', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'milk', 'Milk', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'milk', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('62dd7baf-75b2-45a7-9921-50e090760460', '9bfbb69a-3c63-432c-9a63-83336087be6d', 'spirits', 'Spirits', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6389acf8-c9e0-4b0a-87d8-ea0039bb98f4', '31d06abf-7726-4434-a22d-98d0e59932ff', 'electrical', 'Electrical', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('64e3c037-39b6-46ba-a2f2-6130c7131207', '42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', 'outdoor-living', 'Outdoor Living', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6527a4b2-3f9f-4503-ac39-aa4cfe2d0561', '1abf72e7-ba91-436d-92bd-de01226f638e', 'hot-chocolate-and-malt-drinks', 'Hot Chocolate & Malt Drinks', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{milo,"drinking chocolate"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('67ad2f6b-024e-426f-8e7e-0914bedd7a19', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'kitchen-tools-and-utensils', 'Kitchen Tools & Utensils', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('685c0ce9-3e5c-4500-9772-b3c4ec1372d8', '678d06fa-c563-46fd-9c14-00e325edb383', 'racquet-sports', 'Racquet Sports', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tennis,badminton,squash}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('688501a1-7e3e-48cf-9f1f-300df2067ec2', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'international-foods', 'International Foods', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"world foods"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('69fe7ad6-4458-45cc-ab98-5a94092130a1', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'canned-and-jarred-food', 'Canned & Jarred Food', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"canned food","tinned food"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6ab152af-b030-4b1f-8033-2a277a0eb097', 'f29dacfb-cf14-4c42-b468-1db527363b70', 'medicines', 'Medicines', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'pill', NULL, '{medicine}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6ced9889-d80f-4650-b032-bce8c0a2acb3', 'f3e49362-4dce-4a9e-9c84-e497137adfe8', 'chocolate', 'Chocolate', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'candy', NULL, '{choc}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6dc4a2d7-71f2-44c8-82f9-5e3bed854472', 'f8080386-e82f-4fd7-94cf-989daae46750', 'action-figures-and-playsets', 'Action Figures & Playsets', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"action figure",playset}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6e4f9599-0d65-4430-af4b-350681fcefc9', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'school-supplies', 'School Supplies', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6f5030d2-9fbc-4e01-8256-2690a1efb764', '965593c2-2b7a-4620-8050-8966f73b1a35', 'baby-clothing', 'Baby Clothing', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7052173c-60ea-4967-964d-f0266bfbca5e', '192b32ff-c652-4d09-a251-bdcb03c0d6ae', 'small-animals', 'Small Animals', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('709f39e5-0433-4781-9030-9670c42ec466', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'eggs', 'Eggs', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'egg', NULL, '{egg}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('71a116bf-0ab0-40de-96a0-dd76e9a8d8fa', 'e63b64a9-1066-462b-8b4a-374439c8cb4d', 'pork', 'Pork', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('71b5a2e3-2d5d-4ca3-a205-e2e63dd90a53', 'f8080386-e82f-4fd7-94cf-989daae46750', 'dolls-and-accessories', 'Dolls & Accessories', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{doll,barbie}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('72d7cd2e-c391-45cc-a369-0b02e6255b7d', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'chilled-desserts', 'Chilled Desserts', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mousse,cheesecake,pudding}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('73b9c05e-40e3-45ee-b59c-6515f06f4e82', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'skin-care', 'Skin Care', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{skincare}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('76466590-8075-4d4a-a8ab-16c6b028c712', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'cleaning-tools', 'Cleaning Tools', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('78fbc638-c7b5-4aef-a7d8-ea871d69620a', 'f29dacfb-cf14-4c42-b468-1db527363b70', 'vitamins-and-supplements', 'Vitamins & Supplements', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'pill', NULL, '{vitamins,supplements}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7939964a-c0dc-437f-bf81-257a7e814e05', 'c70ccb07-84a9-40f2-a078-7db25c9f0ae6', 'party-supplies', 'Party Supplies', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('79ab312d-e930-4a40-8cab-df38fd492598', '2c179653-b496-493a-bcf9-0c3d83222397', 'bagels-muffins-and-crumpets', 'Bagels, Muffins & Crumpets', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bagel,"english muffins",crumpets}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7a25b8d6-4aa3-4c81-a0f0-00f2dcaeb104', '965593c2-2b7a-4620-8050-8966f73b1a35', 'travel-and-gear', 'Travel & Gear', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7a2eb90a-2e54-4f39-80e5-9904af893e9b', 'f8080386-e82f-4fd7-94cf-989daae46750', 'arts-and-crafts', 'Arts & Crafts', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"craft kit",colouring,"play dough"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7a8ce3a5-3104-4138-b7b8-b7c6eaf66a43', 'f8080386-e82f-4fd7-94cf-989daae46750', 'outdoor-toys', 'Outdoor Toys', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7b3dfe06-b586-4dd4-89f4-baca982d77c3', '42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', 'pool-and-spa', 'Pool & Spa', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"pool chlorine","pool cleaner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7b8c2167-3e5c-4f17-a58c-53fe9a3a08ed', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-meals', 'Frozen Meals', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"frozen dinner","tv dinner"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7e373f5d-55c4-402c-ae8d-605d94d3f642', '2c179653-b496-493a-bcf9-0c3d83222397', 'cakes-and-desserts', 'Cakes & Desserts', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cake}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7f938ccb-f616-4714-9e00-58fc7a377897', '2c179653-b496-493a-bcf9-0c3d83222397', 'wraps-pita-and-flatbread', 'Wraps, Pita & Flatbread', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{wraps,tortillas,pita,naan}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8146b47d-ac3c-4ff9-be78-a3d0ecf36c92', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-pastry-and-bread', 'Frozen Pastry & Bread', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"puff pastry",shortcrust,"frozen bread","garlic bread"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('81dba3b6-3782-4d30-b283-6aac53a41932', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'writing', 'Writing', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('820c1f30-4863-47e2-8896-16aeace0eed7', 'e63b64a9-1066-462b-8b4a-374439c8cb4d', 'plant-based-meat', 'Plant-Based Meat', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vegan meat","meat alternative"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8293d007-57e9-4b1d-bb42-e9ce68982de3', 'f29dacfb-cf14-4c42-b468-1db527363b70', 'sports-nutrition', 'Sports Nutrition', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('82962b85-b49e-4a8a-915f-002fdf20e36b', '9bfbb69a-3c63-432c-9a63-83336087be6d', 'pre-mixed-drinks', 'Pre-Mixed Drinks', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{rtd,premix,seltzer,"hard seltzer"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('83383193-26f5-4b17-8d4c-e87e8b64a011', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'nuts-seeds-and-dried-fruit', 'Nuts, Seeds & Dried Fruit', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('845d993a-6c61-486e-a025-8f954d2ba5ee', 'e63b64a9-1066-462b-8b4a-374439c8cb4d', 'chicken', 'Chicken', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{poultry}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('84c4a9a8-2dfd-435a-9b76-46bbacd48a79', '5b756c67-bf1a-4f8a-9551-c22a5d73e64d', 'oils-and-fluids', 'Oils & Fluids', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8a9124ea-99b7-4bb0-89cd-db8a30da6452', '9bfbb69a-3c63-432c-9a63-83336087be6d', 'beer', 'Beer', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'beer', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8eb4bc0e-6048-4449-84a7-f9c788ba61e7', 'f3e49362-4dce-4a9e-9c84-e497137adfe8', 'healthy-snacks', 'Healthy Snacks', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"better for you snacks"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('908a5126-600e-47e8-9ce7-8a4a167250d3', 'e63b64a9-1066-462b-8b4a-374439c8cb4d', 'kangaroo-and-game', 'Kangaroo & Game', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{kangaroo,venison,duck}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('92978d0d-4795-4f0f-8bd2-e14cb426761d', '192b32ff-c652-4d09-a251-bdcb03c0d6ae', 'cats', 'Cats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cat}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('93397e81-820d-477f-8915-aca1dce28861', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-pizza', 'Frozen Pizza', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pizza}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9486cefa-99fc-4c46-ac61-8c4b9bb5518b', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'home-decor', 'Home Decor', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'lamp', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9605c2c7-152c-41c7-b636-a002a3d2831b', 'f29dacfb-cf14-4c42-b468-1db527363b70', 'mobility-and-home-health', 'Mobility & Home Health', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{thermometer,"blood pressure","mobility aid"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('97b441e0-b3bc-4119-9daa-4e928099fdda', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-snacks-and-party-food', 'Frozen Snacks & Party Food', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"spring rolls",dumplings,"party pies"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9832f4fa-4fec-48bd-991d-529b62c034b2', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'hair-care', 'Hair Care', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{haircare}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9afd5835-7e23-4978-b588-d4f4d90cfe12', 'f3e49362-4dce-4a9e-9c84-e497137adfe8', 'chips-and-crisps', 'Chips & Crisps', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{crisps}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9bc7769c-df82-4b31-bdac-c6f00dbc5960', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'paper-goods', 'Paper Goods', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'scroll-text', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9d60f437-5909-417e-bd1f-2af9b192d2a4', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'batteries-and-light-globes', 'Batteries & Light Globes', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9efe8435-4ec0-4065-bbd7-5ffd34d74cf4', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'body-care', 'Body Care', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9f05c3e8-59cb-467e-b857-d9ce86b25811', '4635c341-a284-4200-b558-22b2d2925291', 'tv-and-home-theatre', 'TV & Home Theatre', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'tv', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a015c2d3-4ffe-43f3-b83e-b18be4353617', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'food-storage', 'Food Storage', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a09dfdfa-f520-4b2a-9b5f-b843e33f63e0', 'be2678f6-5832-4121-b3f9-842838027b3c', 'antipasto-and-deli-cheese', 'Antipasto & Deli Cheese', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{antipasto,olives,"deli cheese"}', NULL, 'gst_free', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a13a9c9f-0d10-4e05-9e0e-312d8c53be77', '31d06abf-7726-4434-a22d-98d0e59932ff', 'hand-tools', 'Hand Tools', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'wrench', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a251cf4d-0ed6-4858-8af7-d9a670e312c1', '678d06fa-c563-46fd-9c14-00e325edb383', 'activewear', 'Activewear', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a61f9c48-4485-4f2b-a6f3-a0feeaf88187', '1abf72e7-ba91-436d-92bd-de01226f638e', 'iced-coffee-and-milk-drinks', 'Iced Coffee & Milk Drinks', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"iced coffee","milk drink"}', 'chilled', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a7165a3e-9289-4144-b48a-3d39a0bbdbcf', '9bfbb69a-3c63-432c-9a63-83336087be6d', 'cider', 'Cider', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'beer', NULL, '{"apple cider","pear cider"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('aaad4e65-0cad-4d7d-ba86-45d49197acca', 'c70ccb07-84a9-40f2-a078-7db25c9f0ae6', 'seasonal', 'Seasonal', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('aae091f3-6c42-496b-9903-fd9b3282256c', 'be2678f6-5832-4121-b3f9-842838027b3c', 'ready-meals', 'Ready Meals', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"prepared meals","heat and eat"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ae8ebe20-92e5-4edc-98f3-3fcee05d41a2', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'oils-and-vinegars', 'Oils & Vinegars', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ae971cbb-6c0e-4188-ac89-617c94bb0580', '1abf72e7-ba91-436d-92bd-de01226f638e', 'tea', 'Tea', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'coffee', NULL, '{"tea bags"}', NULL, 'gst_free', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b30f819f-360c-45a3-aa24-8d69703e9acf', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'tableware', 'Tableware', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b4637ce6-c3b9-4b3f-b8d9-171930cec8db', '4635c341-a284-4200-b558-22b2d2925291', 'smart-home', 'Smart Home', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b4f294b9-fe67-40cf-8fa4-c42be62326c7', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'breakfast', 'Breakfast', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b5512b91-50ad-46bb-ad6e-4bcca4b2d691', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'chilled-juice', 'Chilled Juice', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"orange juice","fresh juice"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b6206435-09db-4de0-9d64-5919d300088d', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'paper-and-notebooks', 'Paper & Notebooks', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'notebook', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b8283b5f-1648-4772-8f1a-bad59d6feb18', 'f3e49362-4dce-4a9e-9c84-e497137adfe8', 'biscuits-and-crackers', 'Biscuits & Crackers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{biscuits,cookies}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b874b1f2-ceeb-4ffb-8cfc-7a82ac822173', '192b32ff-c652-4d09-a251-bdcb03c0d6ae', 'pet-health', 'Pet Health', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b8d61770-799d-4d7d-9721-c79f3637293a', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'yoghurt', 'Yoghurt', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{yogurt}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b8ee14a0-bf8e-4474-a2be-fa21deb1cb80', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-seafood', 'Frozen Seafood', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"frozen prawns","fish fingers","frozen fish"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b96f7802-eede-4e6f-b58b-8c1d75f04e7c', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'office-furniture', 'Office Furniture', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"office chair",desk}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bb0a4e39-7f51-4d3d-aef6-c19fa25adfc6', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'mens-grooming', 'Men''s Grooming', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"beard oil","beard trimmer"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bb7632bc-3b36-4b99-9c4c-d2bac85161d1', '42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', 'garden-care', 'Garden Care', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bb8dffe1-43a9-4f66-b125-94989f978329', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'spreads', 'Spreads', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bc29b211-d447-4f4d-bf37-7fff8761fe4a', '965593c2-2b7a-4620-8050-8966f73b1a35', 'baby-health-and-safety', 'Baby Health & Safety', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bff4bec5-3cf4-4529-a8d5-10f29b2a1236', '46639ab1-03b7-41bf-9152-5a4c48acbd7f', 'fresh-vegetables', 'Fresh Vegetables', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'carrot', NULL, '{vegetables,veggies}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c05beb90-e688-4201-b718-51e46a23db01', 'f29dacfb-cf14-4c42-b468-1db527363b70', 'eye-and-ear-care', 'Eye & Ear Care', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"eye drops","ear drops"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c3205db0-2484-456f-9a22-92a92bd02b20', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-chips-and-potatoes', 'Frozen Chips & Potatoes', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{chips,fries,"hash browns",wedges}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c33693ba-3b54-433f-9de0-a4f59ec13b9e', 'e63b64a9-1066-462b-8b4a-374439c8cb4d', 'lamb', 'Lamb', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c513f182-6f86-4ff8-85dc-b88a71309a59', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'herbs-spices-and-seasoning', 'Herbs, Spices & Seasoning', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c756cc2e-da1d-45e9-bf9a-6872b5930c37', '678d06fa-c563-46fd-9c14-00e325edb383', 'fitness-equipment', 'Fitness Equipment', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c99c2a78-bc63-4372-b0d0-f4f0a46251b2', '5528b705-b109-45a4-84d0-e746f4448440', 'ice-cream-and-frozen-desserts', 'Ice Cream & Frozen Desserts', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'ice-cream-cone', NULL, '{"ice cream",gelato}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c9c3052a-5524-45a6-acad-5c62475172a7', '4635c341-a284-4200-b558-22b2d2925291', 'phones-and-accessories', 'Phones & Accessories', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'smartphone', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ca80459d-7824-4eb8-a40a-ef7a3a7a4740', 'c70ccb07-84a9-40f2-a078-7db25c9f0ae6', 'gifts', 'Gifts', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'gift', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cae432dc-6edd-4b9f-b067-3bdc02126a30', '5b756c67-bf1a-4f8a-9551-c22a5d73e64d', 'car-care', 'Car Care', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cb19446d-0624-497b-a12d-49aa368006ab', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'baking', 'Baking', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cb37849f-9004-4cc9-b350-259ca8f0b487', '31d06abf-7726-4434-a22d-98d0e59932ff', 'fasteners-and-fixings', 'Fasteners & Fixings', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cbe56852-6afe-47fe-9b75-cbdb6d7a6182', '42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', 'plants-and-seeds', 'Plants & Seeds', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'sprout', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cf827953-6774-4b28-acfe-9a91cb03a231', '6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', 'accessories', 'Accessories', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d3128fed-b789-4f73-9d3d-628b336cabf8', '5528b705-b109-45a4-84d0-e746f4448440', 'frozen-meat-and-poultry', 'Frozen Meat & Poultry', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"frozen chicken","frozen nuggets"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d550df31-0b17-4da6-8bbc-3d0885fd3b6d', 'f3e49362-4dce-4a9e-9c84-e497137adfe8', 'lollies-and-gum', 'Lollies & Gum', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'candy', NULL, '{candy,sweets}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d67f43ed-6fe9-4426-8791-f0468308e5af', 'f3e49362-4dce-4a9e-9c84-e497137adfe8', 'muesli-and-snack-bars', 'Muesli & Snack Bars', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"muesli bar","protein bar","snack bar"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d7512c07-313c-4b46-a516-3ba736905849', '31d06abf-7726-4434-a22d-98d0e59932ff', 'safety-and-workwear', 'Safety & Workwear', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d7e63f76-5d5a-46d0-aa26-a2b0834ad8ea', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'dips-and-pate', 'Dips & Pâté', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{dip,hummus,tzatziki,pate}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d82dc608-e76a-487b-bfcd-8ab4cb187c97', 'b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'butter-and-margarine', 'Butter & Margarine', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d8ee17f9-b6e4-46d2-9f23-f2cd55a70a3a', '965593c2-2b7a-4620-8050-8966f73b1a35', 'nappies-and-wipes', 'Nappies & Wipes', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{diapers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('db142bbc-3883-4508-b35d-969ed78547c0', '2c179653-b496-493a-bcf9-0c3d83222397', 'savoury-pies-and-sausage-rolls', 'Savoury Pies & Sausage Rolls', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"meat pie","sausage roll",quiche}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dbaf5f70-3d37-47e0-a216-2636645d09c5', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'storage-and-organisation', 'Storage & Organisation', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('de05ffa1-7a82-4bfc-bf7c-22207e6dcccf', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'cleaning-products', 'Cleaning Products', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('deacfac2-dff5-4c92-b8c2-735dbf0419dc', 'f79a3dca-671f-4841-b447-8f32fabefe91', 'shaving-and-hair-removal', 'Shaving & Hair Removal', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dfb9df14-68ab-4f46-adc1-95ed656ad784', '4635c341-a284-4200-b558-22b2d2925291', 'audio', 'Audio', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'headphones', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e3711e74-f449-4d74-96ab-bca1ef26909e', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'art-supplies', 'Art Supplies', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'paintbrush', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e70bf655-9a1e-4897-83a9-ceb83e08ef14', '31d06abf-7726-4434-a22d-98d0e59932ff', 'ladders-and-shelving', 'Ladders & Shelving', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('eaf87f0f-a244-43ef-8cc4-8aaae4737cf4', 'b384a159-c8e7-46e9-bbab-eaaef3cb382a', 'envelopes-and-mailing', 'Envelopes & Mailing', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{envelope,"mailing bag"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ebb5e3f3-d319-405b-8fbe-13879af42f39', 'f29dacfb-cf14-4c42-b468-1db527363b70', 'weight-management', 'Weight Management', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"meal replacement","diet shakes"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f0400524-e99a-4f3d-86f6-e582e2478d36', 'f8080386-e82f-4fd7-94cf-989daae46750', 'plush-and-soft-toys', 'Plush & Soft Toys', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"teddy bear",plush,"soft toy"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f080cf1a-7237-4025-87f5-2297beae5d85', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'cookware', 'Cookware', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'cooking-pot', NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f2722ae1-6d65-4134-b5c8-0179ca7e95cd', '678d06fa-c563-46fd-9c14-00e325edb383', 'sports-bottles-and-bags', 'Sports Bottles & Bags', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"gym bag",shaker}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f4696a5d-28b7-4709-bb6c-a87fb0f61a81', '5b756c67-bf1a-4f8a-9551-c22a5d73e64d', 'car-accessories', 'Car Accessories', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f5074a63-93a9-4bec-9fe1-dfa9385049f3', '1abf72e7-ba91-436d-92bd-de01226f638e', 'energy-and-sports-drinks', 'Energy & Sports Drinks', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f5f2d96f-3021-46cc-8056-b9cfd2103928', '1abf72e7-ba91-436d-92bd-de01226f638e', 'coffee', 'Coffee', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'coffee', NULL, '{}', NULL, 'gst_free', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f91a8efd-9969-46ab-9449-cdd56850df7d', '31d06abf-7726-4434-a22d-98d0e59932ff', 'paint-and-decorating', 'Paint & Decorating', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'paintbrush', NULL, '{paint}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f98b374e-1baf-4916-a074-9a8f4c43afdf', 'dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'desserts-and-jelly', 'Desserts & Jelly', 110, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{jelly,"dessert mix"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fb0a146f-7297-4054-8f33-77ac3a5c2678', '46639ab1-03b7-41bf-9152-5a4c48acbd7f', 'fresh-fruit', 'Fresh Fruit', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'apple', NULL, '{fruit}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fba46254-f04e-4845-acc2-ff8191ec81ed', 'be2678f6-5832-4121-b3f9-842838027b3c', 'hot-roast-chicken', 'Hot Roast Chicken', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bbq chicken","roast chicken"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fd4e78d8-9ac1-4d23-a586-871f1812ccc3', 'be2678f6-5832-4121-b3f9-842838027b3c', 'deli-meats', 'Deli Meats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cold cuts","sliced meats"}', NULL, 'gst_free', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fd7d4c62-07a7-487a-adad-3a0eede187ae', '1abf72e7-ba91-436d-92bd-de01226f638e', 'kombucha-and-functional-drinks', 'Kombucha & Functional Drinks', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{kombucha,"probiotic drink"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fe2a1c49-e0a4-47d0-95b2-96c615ea2877', 'f8080386-e82f-4fd7-94cf-989daae46750', 'educational-and-stem', 'Educational & STEM', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"science kit","stem toys"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fe68e527-0d69-4adb-b73a-1e33395896fe', 'f92e807e-59a0-4cab-a550-cda3de2610be', 'small-kitchen-appliances', 'Small Kitchen Appliances', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ff07f8ea-0666-4ed0-8127-a4e0e4921c24', '94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'dishwashing', 'Dishwashing', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('000ca448-b973-4049-ada5-8a906ee1c5dc', '92978d0d-4795-4f0f-8bd2-e14cb426761d', 'cat-accessories', 'Cat Accessories', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cat bed","cat carrier"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('010d0a30-e486-4b7a-b4b8-0452ce84ea18', '9bc7769c-df82-4b31-bdac-c6f00dbc5960', 'serviettes', 'Serviettes', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{napkins}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('02055916-e3b2-4661-90ab-d856ecf5e7ff', '5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', 't-shirts-and-polos', 'T-Shirts & Polos', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tee,polo}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('02cf0484-8389-40b7-92d3-12d0a3ff439c', '67ad2f6b-024e-426f-8e7e-0914bedd7a19', 'measuring-and-mixing', 'Measuring & Mixing', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"measuring cups","mixing bowl"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0381065a-ea9d-4f00-a981-f9f94bca8724', '7939964a-c0dc-437f-bf81-257a7e814e05', 'balloons', 'Balloons', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{balloon,helium}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0400f640-1b5c-4988-979b-c8bc13966458', 'b30f819f-360c-45a3-aa24-8d69703e9acf', 'dinnerware', 'Dinnerware', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{plates,bowls,"dinner set"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('04082071-d45b-4ed5-9847-ced213aa88ce', '236309ed-53b2-4c95-aea1-7cb132688af4', 'custard', 'Custard', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{custard}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('051b7927-f1c4-49c4-b8dc-6ea1d9fd7961', '483d3f86-55e8-4177-aebc-ed35a4ed56c6', 'lips', 'Lips', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lipstick,"lip gloss","lip balm"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('052020f3-ed7b-4a21-a6ee-0eb1e7dcdb9b', 'c99c2a78-bc63-4372-b0d0-f4f0a46251b2', 'frozen-desserts', 'Frozen Desserts', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"frozen cheesecake","frozen pie"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('05510fdb-6cf7-4373-8f1f-488842f9c0a2', '23a88ae4-20bf-419c-be20-c1a6c0df0ec4', 'gift-wrap-and-bags', 'Gift Wrap & Bags', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"wrapping paper","gift bag"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0585f93e-3147-489e-b682-117a62eeecf4', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'stone-fruit', 'Stone Fruit', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{peaches,plums,nectarines,apricots,cherries}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0669e007-eb02-4f9d-9ae7-cbf80d0c4559', '4c03bdda-111d-4dbd-88c2-fb1841f63f25', 'lemonade-and-flavoured-soft-drinks', 'Lemonade & Flavoured Soft Drinks', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lemonade,"lemon lime","orange soda"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('077282df-72c5-4818-b9c9-6c8a09d041b9', '58b2b291-19e9-4d08-b28f-6138de34d6b8', 'bird-food', 'Bird Food', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bird seed"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('077e5787-2b62-449b-926c-6e7a99df5aa9', 'f5074a63-93a9-4bec-9fe1-dfa9385049f3', 'sports-drinks', 'Sports Drinks', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{gatorade,powerade,electrolyte}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('08b908bd-f8a5-40a0-974e-4bdfd1265a14', '9486cefa-99fc-4c46-ac61-8c4b9bb5518b', 'vases-and-artificial-plants', 'Vases & Artificial Plants', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{vase,"fake plants"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('08ffdccf-a0ab-4e18-b152-0601c36db92f', '845d993a-6c61-486e-a025-8f954d2ba5ee', 'wings-and-drumsticks', 'Wings & Drumsticks', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"chicken wings",drumsticks}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('091f7d00-48a9-41af-a8fa-b89ebd0e3a0c', 'deacfac2-dff5-4c92-b8c2-735dbf0419dc', 'hair-removal', 'Hair Removal', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"wax strips",epilator}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0ace8996-411c-452a-aeef-5a7f46bd414a', '64e3c037-39b6-46ba-a2f2-6130c7131207', 'bbqs-and-accessories', 'BBQs & Accessories', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{barbecue,bbq,grill}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0b4fb82c-3733-48fb-bf2e-29f8bc670b94', 'b4637ce6-c3b9-4b3f-b8d9-171930cec8db', 'smart-lighting', 'Smart Lighting', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"smart bulb"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0b6162b9-9e8a-41d7-b094-a4e00bf51175', '9efe8435-4ec0-4065-bbd7-5ffd34d74cf4', 'body-wash-and-soap', 'Body Wash & Soap', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"shower gel",soap,"bar soap"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0c032f3d-c6cf-4df5-91c3-b7997368ed03', 'aaad4e65-0cad-4d7d-ba86-45d49197acca', 'easter', 'Easter', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"easter eggs"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0c0fbadb-7ee3-40b7-83a8-bfddee309dc4', '64e3c037-39b6-46ba-a2f2-6130c7131207', 'outdoor-furniture', 'Outdoor Furniture', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"outdoor setting","deck chair"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0c14be21-c6e0-46e0-a51a-d60945247878', '5328257d-712b-48bd-8cea-ff800e8f3a40', 'tomato-and-bbq-sauce', 'Tomato & BBQ Sauce', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{ketchup,"tomato sauce","barbecue sauce"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0cedde09-cfe3-46af-90dc-fe66239dd341', '4709837e-ce56-4dbd-82b5-bca62bae6fed', 'sippy-cups', 'Sippy Cups', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sippy cup"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0d93981f-5c49-447d-8b8c-f385887c7fb0', '6ab152af-b030-4b1f-8033-2a277a0eb097', 'cold-and-flu', 'Cold & Flu', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cough,"cold and flu","throat lozenges"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0dbf0bf3-6e3e-4707-ac9b-2f3ce01c2abd', '6ab152af-b030-4b1f-8033-2a277a0eb097', 'first-aid', 'First Aid', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0eb0637b-45bb-448c-9c51-03ecacc535ea', 'dfb9df14-68ab-4f46-adc1-95ed656ad784', 'bluetooth-speakers', 'Bluetooth Speakers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"portable speaker"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0edb1685-ea47-4b73-bd75-6aa1ad86d227', '7e373f5d-55c4-402c-ae8d-605d94d3f642', 'tarts-and-cheesecakes', 'Tarts & Cheesecakes', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tart,cheesecake}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0f4b2c64-f01d-4c0b-b9f0-2b56c168e8d3', '183e9af6-31db-482e-9b9c-e15ec05e2935', 'tyre-care', 'Tyre Care', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"tyre inflator","tyre gauge"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0fd562dd-1668-4ec7-afc7-20763b97b1d8', 'c756cc2e-da1d-45e9-bf9a-6872b5930c37', 'yoga-and-pilates', 'Yoga & Pilates', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"yoga mat",pilates}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0ffc7597-9ab8-4050-962b-c8b0dc934764', '3e452d8b-0c34-4240-8fb2-d1e4d03340f7', 'school-uniforms', 'School Uniforms', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"school shoes",uniform}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('104be46a-485a-47a5-8108-5042bea674ed', '49ddb078-2949-403e-ae10-99e789726b66', 'burger-and-hot-dog-buns', 'Burger & Hot Dog Buns', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"burger buns","hot dog rolls"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('104d4bbf-a721-4624-8e80-c6fbe4bb3fe2', 'd82dc608-e76a-487b-bfcd-8ab4cb187c97', 'margarine-and-spreads', 'Margarine & Spreads', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{margarine,spread}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1061298b-3895-4a0f-bbda-b09bd5ab56dd', '92978d0d-4795-4f0f-8bd2-e14cb426761d', 'cat-litter', 'Cat Litter', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"kitty litter"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('10ac3b19-f029-461f-9c2b-de3150bbc6b2', '5bcc3438-c494-49af-a884-88e9eb2cb53c', 'towels', 'Towels', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bath towel","hand towel"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('10c8c413-2d3a-4ac9-8136-55384bbb5bb3', '5d8a308b-7ea1-4c38-9c23-b679b0db5033', 'staplers-and-hole-punches', 'Staplers & Hole Punches', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{stapler,"hole punch"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('113a40fb-5f54-4048-bca7-d371d4f6201d', '9f05c3e8-59cb-467e-b857-d9ce86b25811', 'streaming-devices', 'Streaming Devices', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{chromecast,"apple tv","fire stick"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('117f9715-b446-4d97-8d45-efff2286b222', '20b48801-febd-45a3-8900-79ff87a15b81', 'still-water', 'Still Water', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"spring water"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('118b8896-5eaf-4921-8c7a-70f52bea8001', 'a13a9c9f-0d10-4e05-9e0e-312d8c53be77', 'hammers-and-pliers', 'Hammers & Pliers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{hammer,pliers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('11ec6b56-c098-42fe-96a5-a67f2546f33b', 'ae8ebe20-92e5-4edc-98f3-3fcee05d41a2', 'olive-oil', 'Olive Oil', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"extra virgin olive oil",evoo}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1279af63-94cc-482b-9bec-088d7f82e850', '23a88ae4-20bf-419c-be20-c1a6c0df0ec4', 'greeting-cards', 'Greeting Cards', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"birthday card"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('13a44079-2aa6-451b-bbc3-af8ce02592b4', 'deacfac2-dff5-4c92-b8c2-735dbf0419dc', 'razors-and-blades', 'Razors & Blades', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{razor,blades}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('14af3144-b64e-45f5-926e-ba898c1a51b1', '287bae7b-1ae9-4f9d-a1ba-3f5550d269a8', 'dog-toys', 'Dog Toys', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dog toy",ball}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('14bddf42-db01-47a6-b664-460d4e146422', '5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', 'mens-jumpers-and-jackets', 'Men''s Jumpers & Jackets', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{hoodie,jacket}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1516f28a-2ef5-4db2-aa37-564cc225ac39', '1945e880-a2ee-47be-bbe1-7c17baf150c0', 'laundry-liquid', 'Laundry Liquid', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"washing liquid",detergent}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('15f7f03e-d1d8-4a57-8e1a-b952957eddab', 'f5f2d96f-3021-46cc-8056-b9cfd2103928', 'ground-coffee', 'Ground Coffee', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"plunger coffee","filter coffee"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('163e5a9b-09d6-4742-b3d0-75994da1d782', '0d15b8fa-f746-4a6e-9845-747069f0766a', 'monitors', 'Monitors', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{monitor,screen}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('16ee75d6-43a7-48bd-acdf-5f56529a4a9f', '9bc7769c-df82-4b31-bdac-c6f00dbc5960', 'toilet-paper', 'Toilet Paper', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"toilet roll","loo paper"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('173a19fa-20c9-45f4-bff7-32514aa1bffc', 'fe68e527-0d69-4adb-b73a-1e33395896fe', 'blenders-and-food-processors', 'Blenders & Food Processors', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{blender,"food processor","stick mixer"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('181ed8c5-46c4-4008-ac20-f9acfacb395f', '9f05c3e8-59cb-467e-b857-d9ce86b25811', 'soundbars-and-speakers', 'Soundbars & Speakers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{soundbar,"home theatre"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('192a01d7-82c1-408a-8ce1-79521f2b01a2', '18fa6fd4-fe57-464f-b654-72617c5fc774', 'printers', 'Printers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{printer}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1959311f-aaa4-4528-9640-51a739650597', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'berries', 'Berries', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{strawberries,blueberries,raspberries}', 'chilled', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('19fd5706-5af1-486a-9802-3743beb87f16', '483d3f86-55e8-4177-aebc-ed35a4ed56c6', 'face-makeup', 'Face Makeup', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{foundation,concealer,powder,blush}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1a23d5b1-1395-4d17-bb11-f3af2d431125', '42f5b377-713a-41d3-9e77-fd429d7e2e81', 'cut-vegetables-and-stir-fry-mixes', 'Cut Vegetables & Stir-Fry Mixes', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"stir fry",coleslaw}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1a502d9f-b9eb-402d-bf64-444280981977', '9486cefa-99fc-4c46-ac61-8c4b9bb5518b', 'frames-and-wall-art', 'Frames & Wall Art', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"photo frame","wall art"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1a98eb57-0c70-4807-826d-c03c7635dacd', '2c10e65a-1261-4061-86a2-7f5b0fb2bd2e', 'popcorn-and-pretzels', 'Popcorn & Pretzels', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{popcorn,pretzels}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1ae6bfea-6ca9-468c-a878-148cd234fff2', 'a251cf4d-0ed6-4858-8af7-d9a670e312c1', 'mens-activewear', 'Men''s Activewear', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"gym shorts","training shirt"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1b784d91-2e87-40b4-855a-10a7160f4054', '15ff53bf-a2e2-4ebc-8f0b-fc9d5655f4af', 'prawns', 'Prawns', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{shrimp,prawn}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1baf7f8b-fb56-4b00-b920-bd49769061b0', 'e70bf655-9a1e-4897-83a9-ceb83e08ef14', 'ladders', 'Ladders', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{ladder,"step stool"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1bef836c-271d-4a42-9875-910bbc73a908', 'd82dc608-e76a-487b-bfcd-8ab4cb187c97', 'butter', 'Butter', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"salted butter","unsalted butter"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1e8f1a33-6913-4997-8d8a-006fb5f6f6c6', '483d3f86-55e8-4177-aebc-ed35a4ed56c6', 'eye-makeup', 'Eye Makeup', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mascara,eyeliner,eyeshadow}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1e963fb4-ed5f-4fd2-b807-9b9f12bb694a', 'ae8ebe20-92e5-4edc-98f3-3fcee05d41a2', 'cooking-oil', 'Cooking Oil', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vegetable oil","canola oil","sunflower oil","coconut oil","spray oil"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1ea16c5b-6c1a-458c-a72e-95ab56d85eb8', '483d3f86-55e8-4177-aebc-ed35a4ed56c6', 'makeup-tools-and-brushes', 'Makeup Tools & Brushes', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"makeup brushes",sponges}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1f5fb892-238a-4d9a-b00b-287444340652', '6389acf8-c9e0-4b0a-87d8-ea0039bb98f4', 'light-fittings', 'Light Fittings', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{downlight,"light fitting"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1f645536-ebe2-43ca-ba4f-ccf9afd5ed62', '0b063291-5d5c-4c00-a4ce-8a902f526036', 'cricket', 'Cricket', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cricket bat"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1fd76328-408e-40a4-8c43-dcb66fc1a113', 'c756cc2e-da1d-45e9-bf9a-6872b5930c37', 'cardio-equipment', 'Cardio Equipment', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{treadmill,"exercise bike","skipping rope"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2094fdcf-673a-4e49-9695-4fcb910cd331', '167cea1d-401b-4adb-b351-17e56cde56ed', 'mouthwash-and-floss', 'Mouthwash & Floss', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mouthwash,"dental floss"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('20a8984c-1b66-4fa3-af96-6b1569fb513c', '14f2bf0f-98ac-4c98-a579-9c7ca528704d', 'action-cameras', 'Action Cameras', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{gopro}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('23a2779b-17b2-49c7-8201-585ee480ace8', '6e4f9599-0d65-4430-af4b-350681fcefc9', 'exercise-books', 'Exercise Books', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"exercise book",scrapbook}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('242a21fc-561c-49e8-a072-9cb645f55707', 'fe68e527-0d69-4adb-b73a-1e33395896fe', 'microwaves', 'Microwaves', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{microwave}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2484af45-b5e3-406d-a455-3a3d6aa47318', '3b3ef903-55c4-4ae4-bcd4-11aeb165405e', 'steak', 'Steak', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"scotch fillet",rump,sirloin,"eye fillet"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('249fdb21-3878-41ac-91d4-53ad51b009ef', 'f91a8efd-9969-46ab-9449-cdd56850df7d', 'interior-paint', 'Interior Paint', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"wall paint"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('24fdf5a2-12e0-485d-a4d9-eb02adac3152', '92978d0d-4795-4f0f-8bd2-e14cb426761d', 'cat-toys-and-scratchers', 'Cat Toys & Scratchers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"scratching post"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('25a4d823-239f-4ac6-8a9a-a8f34b1b4eed', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'bananas', 'Bananas', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{banana}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2648d0c5-9f10-4bc1-8524-831e79505ff8', 'b6206435-09db-4de0-9d64-5919d300088d', 'copy-paper', 'Copy Paper', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"printer paper","a4 paper"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('273f894e-bb6a-4831-a8cc-80ed3e439bc1', 'bb8dffe1-43a9-4f66-b125-94989f978329', 'chocolate-spreads', 'Chocolate Spreads', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{nutella,"hazelnut spread"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('278fa4bc-0dbb-40d1-b021-3b07af57a708', '78fbc638-c7b5-4aef-a7d8-ea871d69620a', 'fish-oil-and-omega-3', 'Fish Oil & Omega-3', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"fish oil","omega 3","krill oil"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('27e38d04-16aa-447c-9c61-524ceedaee95', '7b8c2167-3e5c-4f17-a58c-53fe9a3a08ed', 'family-frozen-meals', 'Family Frozen Meals', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lasagne,"frozen family meal"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2817d84e-a69e-49d9-9053-1e14e2acee45', '84c4a9a8-2dfd-435a-9b76-46bbacd48a79', 'engine-oil', 'Engine Oil', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"motor oil"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('283c3b5d-516a-463b-a2df-24322604e5f7', 'b4f294b9-fe67-40cf-8fa4-c42be62326c7', 'muesli-and-granola', 'Muesli & Granola', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{muesli,granola}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('28bbec23-aa29-4ba9-a07c-7204c88c0797', 'bb7632bc-3b36-4b99-9c4c-d2bac85161d1', 'mulch', 'Mulch', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bark,"sugar cane mulch"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('28dbe6f0-7f4b-425d-8ae1-2a64536c5e53', '29165967-abff-4ac9-af94-e59603292b34', 'pasta', 'Pasta', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{spaghetti,penne,"dried pasta"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2944f0e6-a9c6-446b-b3c4-d47baa5c0ba7', '236309ed-53b2-4c95-aea1-7cb132688af4', 'sour-cream', 'Sour Cream', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sour cream"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('29577eb8-5be0-4552-b177-c05bf4c7e15d', 'b30f819f-360c-45a3-aa24-8d69703e9acf', 'serveware', 'Serveware', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{platter,"serving bowl"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('296957c5-11b4-4904-93ac-daa819ab10ef', '9afd5835-7e23-4978-b588-d4f4d90cfe12', 'vegetable-and-other-chips', 'Vegetable & Other Chips', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"veggie chips","pita chips","lentil chips"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('29696668-4a4a-411e-b13d-f77aa090db50', 'ae971cbb-6c0e-4188-ac89-617c94bb0580', 'black-tea', 'Black Tea', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"english breakfast","earl grey"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2982d413-af7e-462b-b399-eefa722bc948', '69fe7ad6-4458-45cc-ab98-5a94092130a1', 'canned-fruit', 'Canned Fruit', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"tinned fruit","peaches in juice"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('29c1b272-514c-4261-9569-6d708d920ace', '845d993a-6c61-486e-a025-8f954d2ba5ee', 'chicken-breast', 'Chicken Breast', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"breast fillet"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2b91c125-4c03-439b-bffe-f9aed2ca7950', 'a13a9c9f-0d10-4e05-9e0e-312d8c53be77', 'tool-storage', 'Tool Storage', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{toolbox,"tool bag"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2bf85d35-ae74-47e3-8261-ced9e5c2047e', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'root-vegetables', 'Root Vegetables', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{carrots,beetroot,"sweet potato"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2c566fb1-7943-4cf3-b232-e3d042329f51', '9efe8435-4ec0-4065-bbd7-5ffd34d74cf4', 'body-moisturiser', 'Body Moisturiser', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"body lotion","body butter"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2c734210-75e8-4bf7-a338-9005783373d8', 'b4f294b9-fe67-40cf-8fa4-c42be62326c7', 'cereal', 'Cereal', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cornflakes,weet-bix,"breakfast cereal"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2c79930e-78fb-4b0c-b39e-475162d9befc', '83383193-26f5-4b17-8d4c-e87e8b64a011', 'nuts', 'Nuts', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{almonds,cashews,walnuts,peanuts}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2d50f1e9-367e-4568-b729-5cfb3f219052', '0d15b8fa-f746-4a6e-9845-747069f0766a', 'computer-accessories', 'Computer Accessories', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2d82fae3-4df4-4773-be35-1231aa2717e5', '9486cefa-99fc-4c46-ac61-8c4b9bb5518b', 'candles-and-diffusers', 'Candles & Diffusers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{diffuser,candle}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2da02388-8739-4b59-b26a-8e3a090899da', '18fa6fd4-fe57-464f-b654-72617c5fc774', 'ink-and-toner', 'Ink & Toner', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"ink cartridge",toner}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2e0dea44-ed6f-4c6a-86cd-17b9f6170648', '1c916dc4-f57e-4549-9125-26ca995d086a', 'non-alcoholic-wine', 'Non-Alcoholic Wine', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"alcohol free wine"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2f75090b-8ea9-4952-a1ea-b1b176961744', '62dd7baf-75b2-45a7-9921-50e090760460', 'gin', 'Gin', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('2fb7359d-90de-454a-92f3-0d4d60ce8ecd', '1945e880-a2ee-47be-bbe1-7c17baf150c0', 'laundry-accessories', 'Laundry Accessories', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pegs,"clothes airer","laundry basket"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3070623c-7b96-415f-8661-fcbf623b81b6', 'de05ffa1-7a82-4bfc-bf7c-22207e6dcccf', 'multi-purpose-cleaners', 'Multi-Purpose Cleaners', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"spray and wipe","all purpose"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('32068243-53fb-413a-bc24-fcbe99124346', '6f5030d2-9fbc-4e01-8256-2690a1efb764', 'bodysuits-and-rompers', 'Bodysuits & Rompers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{onesie,romper}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('32163fbb-a6ec-4fbc-bd82-64956dc83bd9', '81dba3b6-3782-4d30-b283-6aac53a41932', 'pens', 'Pens', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pen,ballpoint,"gel pen"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3233fbf8-d23b-4ca7-be84-3bea9d62ce2a', '21b24302-0158-4ce9-a088-99d445dd8e8e', 'bike-accessories', 'Bike Accessories', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bike light","bike lock"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('32e8eb2e-bd39-4fed-83c8-c863e84e2cfb', '71a116bf-0ab0-40de-96a0-dd76e9a8d8fa', 'pork-chops-and-steaks', 'Pork Chops & Steaks', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"pork chops"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3341905f-c5bd-4872-afbe-304980362897', 'b8d61770-799d-4d7d-9721-c79f3637293a', 'greek-and-natural-yoghurt', 'Greek & Natural Yoghurt', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"greek yogurt","natural yogurt","plain yoghurt"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('33c884bb-361c-49cd-88a2-55e7255070e9', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'asian-vegetables', 'Asian Vegetables', 110, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bok choy","pak choy"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('34954712-b552-4267-a154-43e82cc34443', '2587bdac-5a79-4bc7-a81c-22d664af36bc', 'mens-fragrance', 'Men''s Fragrance', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cologne,aftershave}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('34c854ef-e59a-4aa3-b678-40bef971880b', 'ff07f8ea-0666-4ed0-8127-a4e0e4921c24', 'dishwashing-liquid', 'Dishwashing Liquid', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dish soap",detergent}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('36058c4b-73f5-4c84-9a4f-d56e9005c31b', 'cae432dc-6edd-4b9f-b067-3bdc02126a30', 'car-air-fresheners', 'Car Air Fresheners', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"car air freshener"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3691454e-cbc1-4cd1-8a55-9c7c5748756d', '15ff53bf-a2e2-4ebc-8f0b-fc9d5655f4af', 'fish-fillets', 'Fish Fillets', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{salmon,barramundi,snapper,fish}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3767dd25-ba70-4f7e-8920-158de917918f', 'cae432dc-6edd-4b9f-b067-3bdc02126a30', 'interior-cleaning', 'Interior Cleaning', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"car vacuum","upholstery cleaner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('37811ba9-68b3-49dc-ab4c-8b7d77ac08cf', '21b24302-0158-4ce9-a088-99d445dd8e8e', 'bike-helmets', 'Bike Helmets', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{helmet}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('379657ea-381c-4615-8a86-95b414ddf108', '44ad6eb3-e91e-4617-a9ad-4be19c0f5ed1', 'womens-pants-and-jeans', 'Women''s Pants & Jeans', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{jeans,leggings,trousers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('379f8572-5c68-4464-9910-b7347e2d8668', '5bcc3438-c494-49af-a884-88e9eb2cb53c', 'bath-mats', 'Bath Mats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bath mat"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('38d039b9-289b-418a-a99c-07d7b1dfc2c5', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'apples-and-pears', 'Apples & Pears', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{apple,pear}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('38de09ff-451d-40cc-bc80-a1cea292dc75', 'ff07f8ea-0666-4ed0-8127-a4e0e4921c24', 'rinse-aid-and-machine-care', 'Rinse Aid & Machine Care', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"rinse aid","dishwasher cleaner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('38e9f9d7-0a42-498c-ae0e-b3418f4af5fb', 'dbaf5f70-3d37-47e0-a216-2636645d09c5', 'storage-boxes', 'Storage Boxes', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"storage box",tub}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('39f25c1b-a0cf-4998-9a34-adbda2eb7138', '7a8ce3a5-3104-4138-b7b8-b7c6eaf66a43', 'ride-ons-and-scooters', 'Ride-Ons & Scooters', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{scooter,"balance bike"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3a1d01e6-0cf9-4a43-af87-3941d06eaaa7', 'e3711e74-f449-4d74-96ab-bca1ef26909e', 'craft-paper', 'Craft Paper', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cardboard,"coloured paper"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3b6df909-e1b0-45b2-ae09-b40f6c4eb0b1', 'cb37849f-9004-4cc9-b350-259ca8f0b487', 'picture-hooks-and-hangers', 'Picture Hooks & Hangers', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"picture hook","command strips"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3c952fbc-8268-494d-ba4d-96b92b6ea6f7', '4c03bdda-111d-4dbd-88c2-fb1841f63f25', 'sugar-free-soft-drinks', 'Sugar-Free Soft Drinks', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"diet soda","zero sugar","diet coke"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3cedae5d-8151-4917-9e29-64c3a14255bb', '4f1d51a3-d74d-4bd4-90d5-03ac48ada3e4', 'aquarium-supplies', 'Aquarium Supplies', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"fish tank","aquarium filter"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3dfbb025-7137-4b35-b8eb-16f15304e22f', 'cb37849f-9004-4cc9-b350-259ca8f0b487', 'screws-and-nails', 'Screws & Nails', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{screws,nails,bolts}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3eaf2035-f022-4af1-b9d5-70d401275c2c', '73b9c05e-40e3-45ee-b59c-6515f06f4e82', 'face-masks', 'Face Masks', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sheet mask","clay mask"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3f1ae16a-bba7-4d80-82ce-981b1a9744e6', 'b30f819f-360c-45a3-aa24-8d69703e9acf', 'mugs-and-cups', 'Mugs & Cups', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mug,"coffee cup"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3f8c2388-0882-460d-8309-c49636548cef', '3f8e3985-1186-486c-9c3e-33c14298c4bf', 'pillows', 'Pillows', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pillow}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('40496a90-3b3b-4b5a-a52a-3a45bc7bb62b', '183e9af6-31db-482e-9b9c-e15ec05e2935', 'jump-starters-and-car-batteries', 'Jump Starters & Car Batteries', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"jump starter","car battery"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('41e5f76d-fd41-4099-9cef-20fca4bc0dca', 'cbe56852-6afe-47fe-9b75-cbdb6d7a6182', 'indoor-plants', 'Indoor Plants', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"house plants",succulents}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('41f6259c-f734-46bd-90d9-2a1e3730c2bb', '8293d007-57e9-4b1d-bb42-e9ce68982de3', 'protein-powder', 'Protein Powder', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{whey,"protein shake"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('42013b0c-8388-43ad-a5f2-89218482f8d8', '845d993a-6c61-486e-a025-8f954d2ba5ee', 'chicken-thighs', 'Chicken Thighs', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"thigh fillet"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('420d415c-b675-4e02-b204-fd62b680ed7e', '7a25b8d6-4aa3-4c81-a0f0-00f2dcaeb104', 'baby-carriers', 'Baby Carriers', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{carrier,sling}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4249e05d-8a38-49e0-be25-e3b95a54346e', 'a251cf4d-0ed6-4858-8af7-d9a670e312c1', 'sports-shoes', 'Sports Shoes', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{runners,trainers,"running shoes"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('42bce05b-2422-4dc7-b9fa-a96057d26175', '64e3c037-39b6-46ba-a2f2-6130c7131207', 'shade-and-umbrellas', 'Shade & Umbrellas', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"shade sail","market umbrella",gazebo}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('42d188e3-5f80-4255-b458-4e14f72bab8b', '820c1f30-4863-47e2-8896-16aeace0eed7', 'plant-based-mince-and-burgers', 'Plant-Based Mince & Burgers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vegan burger"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('42edfd8d-d9af-4843-a2e9-f469350d6c56', '0d15b8fa-f746-4a6e-9845-747069f0766a', 'laptops', 'Laptops', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"notebook computer",macbook}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('437e8628-f0b6-4d35-970e-7148ba10422a', '1893d738-ac19-470e-b360-245bc9c1c9de', 'fitness-trackers', 'Fitness Trackers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{fitbit}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('43d4ab89-4e31-4ea3-b146-f721dd3bf2e6', '62dd7baf-75b2-45a7-9921-50e090760460', 'whisky', 'Whisky', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{whiskey,scotch,bourbon}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('43dc05b1-7b2c-449d-b459-57075555d63f', '78fbc638-c7b5-4aef-a7d8-ea871d69620a', 'kids-vitamins', 'Kids'' Vitamins', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"gummy vitamins"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('440b4080-331f-4234-a641-e7bfa755e885', '1945e880-a2ee-47be-bbe1-7c17baf150c0', 'laundry-powder-and-capsules', 'Laundry Powder & Capsules', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"washing powder","laundry pods"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4434a391-f064-487a-af56-ee5b310b8a27', '12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', 'sparkling-wine-and-champagne', 'Sparkling Wine & Champagne', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{champagne,prosecco,bubbles}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('44449efb-8563-4d03-b66b-573c74cd22db', 'cbe56852-6afe-47fe-9b75-cbdb6d7a6182', 'seedlings', 'Seedlings', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vegetable seedlings","herb seedlings"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('44572436-e41f-4710-9c27-a6cafaddc14c', '12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', 'dessert-and-fortified-wine', 'Dessert & Fortified Wine', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{port,sherry,moscato}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('44c9aa55-cae2-415f-869d-09c01fe35a48', '688501a1-7e3e-48cf-9f1f-300df2067ec2', 'european-foods', 'European Foods', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{italian,european,greek}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('451982ec-db68-4bb5-99ca-f04df70af732', '688501a1-7e3e-48cf-9f1f-300df2067ec2', 'indian-foods', 'Indian Foods', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{indian,curry}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('451fc9c6-b0f2-40c8-bf6d-1e2166011d7a', '167cea1d-401b-4adb-b351-17e56cde56ed', 'toothpaste', 'Toothpaste', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('45255aa1-4cb3-4a72-a242-f85bb11dd434', '6ab152af-b030-4b1f-8033-2a277a0eb097', 'pain-relief', 'Pain Relief', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{paracetamol,ibuprofen,panadol,nurofen}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('45318fe2-8d8c-4bdd-bb33-762611583fbc', '69fe7ad6-4458-45cc-ab98-5a94092130a1', 'canned-soup', 'Canned Soup', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{soup,"tinned soup"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('453f7568-a5c5-4e47-aa94-5c3cb6b956a1', '6ced9889-d80f-4650-b032-bce8c0a2acb3', 'chocolate-bars', 'Chocolate Bars', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"chocolate bar"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('45703cf8-9a35-4bec-9da6-f6f88dfa54ea', 'bb8dffe1-43a9-4f66-b125-94989f978329', 'honey', 'Honey', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{manuka}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('45ffc1b5-ebc7-49b0-8d5a-51ea3cda29d8', '7a25b8d6-4aa3-4c81-a0f0-00f2dcaeb104', 'prams-and-strollers', 'Prams & Strollers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pram,stroller}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4621b754-6f0c-4924-87c6-d00e097d1e84', 'f080cf1a-7237-4025-87f5-2297beae5d85', 'cookware-sets', 'Cookware Sets', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4669310e-779f-42d4-adc7-41c9f40e643c', '3b3ef903-55c4-4ae4-bcd4-11aeb165405e', 'beef-mince', 'Beef Mince', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mince,"ground beef"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('469bc439-ec08-4ff7-8f74-369701943331', '351f34a2-2a8a-48bd-afc8-3d5bbfca3398', 'mixers', 'Mixers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tonic,"soda water","ginger ale"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('46a097fe-3578-49cd-9c27-5fcbd7444c4f', 'ca80459d-7824-4eb8-a40a-ef7a3a7a4740', 'gift-hampers', 'Gift Hampers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{hamper}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('47cb7b73-9b7b-4ee9-8b18-f46d5534e6e6', 'de05ffa1-7a82-4bfc-bf7c-22207e6dcccf', 'disinfectants-and-bleach', 'Disinfectants & Bleach', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bleach,disinfectant}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4831b977-b129-41aa-8159-ea4e97ad85cd', '49ddb078-2949-403e-ae10-99e789726b66', 'bread-rolls', 'Bread Rolls', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{rolls}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4857d486-687f-4027-9ca3-e701c39fabde', '62dd7baf-75b2-45a7-9921-50e090760460', 'vodka', 'Vodka', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4878e0e6-c87f-4168-b120-42fb35adb1d6', 'a13a9c9f-0d10-4e05-9e0e-312d8c53be77', 'measuring-and-levelling', 'Measuring & Levelling', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"tape measure","spirit level"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('488ad920-a519-446c-b4fa-c559410fb655', '9afd5835-7e23-4978-b588-d4f4d90cfe12', 'potato-chips', 'Potato Chips', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"potato crisps",chips}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('48f56ad8-0ba8-437e-8d64-d3d7bc8e3d91', 'cf827953-6774-4b28-acfe-9a91cb03a231', 'jewellery', 'Jewellery', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{earrings,necklace,bracelet}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4b3de37d-1f91-4a99-b512-e0ec643bcd51', '4afed016-0c9d-42e1-8153-2fffd918e7ac', 'kids-shoes', 'Kids'' Shoes', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"school shoes"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4d110d1a-87f7-4cd2-951a-0fb1e3aada69', 'cb19446d-0624-497b-a12d-49aa368006ab', 'flour', 'Flour', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"plain flour","self raising flour"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4d1b3ac9-cb41-4681-8655-10dfe91b2264', '37e3f9b9-3d93-45d8-ab91-80a6b2322f6a', 'camping-cooking', 'Camping Cooking', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"camp stove","gas cooker"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4d4901f8-b2b0-45e9-8b37-6b8eec86ffce', 'c9c3052a-5524-45a6-acad-5c62475172a7', 'chargers-and-cables', 'Chargers & Cables', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'cable', NULL, '{charger,"usb charger","wall charger","usb cable","phone charger","lightning cable"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('504fa257-d107-4bd3-8004-fe74a61b23a6', 'd8ee17f9-b6e4-46d2-9f23-f2cd55a70a3a', 'baby-wipes', 'Baby Wipes', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{wipes}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('50b2633d-e8b0-4a98-890b-70c6eacb7d8d', 'bb7632bc-3b36-4b99-9c4c-d2bac85161d1', 'soil-and-potting-mix', 'Soil & Potting Mix', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"potting mix",compost}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('50e505b4-0e1f-4631-aa2c-0338e604b285', '0d15b8fa-f746-4a6e-9845-747069f0766a', 'keyboards-and-mice', 'Keyboards & Mice', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{keyboard,mouse}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('50e69206-940f-48c9-83d1-f5812bdccc00', 'c99c2a78-bc63-4372-b0d0-f4f0a46251b2', 'ice-cream-tubs', 'Ice Cream Tubs', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"ice cream tub"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('524763cd-cbad-4515-977d-833c854a0cbf', 'cb19446d-0624-497b-a12d-49aa368006ab', 'cake-decorating', 'Cake Decorating', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sprinkles,icing,"food colouring"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('52ba7045-5133-4f23-932f-e6b574289899', 'fe68e527-0d69-4adb-b73a-1e33395896fe', 'coffee-machines', 'Coffee Machines', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"espresso machine","coffee maker"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('52ee74fe-0c26-4ddd-ad3a-8df8ae256b8f', 'aae091f3-6c42-496b-9903-fd9b3282256c', 'family-meals', 'Family Meals', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"family dinner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('52f58117-721a-45e2-8194-0097a2730fb6', '29751e11-a0d3-4685-b71e-046f2d4d506b', 'surf-and-paddle', 'Surf & Paddle', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bodyboard,"paddle board"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5306ff83-d949-4861-9f0a-cb8c58aeda7e', '5328257d-712b-48bd-8cea-ff800e8f3a40', 'mayonnaise-and-dressings', 'Mayonnaise & Dressings', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mayo,"salad dressing",aioli}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5402b706-52fa-4793-82d9-e8731291fdeb', '9832f4fa-4fec-48bd-991d-529b62c034b2', 'conditioner', 'Conditioner', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5440251b-480b-4dd3-b16f-6897ad81ec9b', 'bc29b211-d447-4f4d-bf37-7fff8761fe4a', 'baby-health', 'Baby Health', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baby thermometer","teething gel"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('545bd2ac-4ea9-4d06-9fcd-951484f52558', '83383193-26f5-4b17-8d4c-e87e8b64a011', 'dried-fruit', 'Dried Fruit', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sultanas,raisins,dates,"dried apricots"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('54ecdd42-9181-4da5-9307-b70e462723cd', '0b063291-5d5c-4c00-a4ce-8a902f526036', 'football-and-rugby', 'Football & Rugby', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{footy,afl,"rugby ball"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('56380fc6-30b7-4f36-8c0c-d00fb1e517e8', '8a9124ea-99b7-4bb0-89cd-db8a30da6452', 'international-beer', 'International Beer', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"imported beer"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('56b14f97-c946-4e94-a120-5a06e80c56ba', '9bc7769c-df82-4b31-bdac-c6f00dbc5960', 'tissues', 'Tissues', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"facial tissues",kleenex}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('56da3b5f-1358-4618-bde7-b5c8eae7df16', '69fe7ad6-4458-45cc-ab98-5a94092130a1', 'canned-fish-and-seafood', 'Canned Fish & Seafood', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tuna,"salmon can",sardines}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('56de74c9-7266-45ec-b4fd-7e2d3d241ff5', 'bc29b211-d447-4f4d-bf37-7fff8761fe4a', 'safety-gates-and-locks', 'Safety Gates & Locks', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baby gate","cabinet locks"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('56e28734-3e41-4c66-8290-8348484cfea1', '42f5b377-713a-41d3-9e77-fd429d7e2e81', 'fresh-juices-and-smoothies', 'Fresh Juices & Smoothies', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{smoothie,"cold pressed juice"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('574288f9-f194-4c09-9a32-222566286a95', 'c9c3052a-5524-45a6-acad-5c62475172a7', 'power-banks', 'Power Banks', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"portable charger","battery pack"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('57f02095-0efa-4e84-af2c-7548aa3e0feb', '67ad2f6b-024e-426f-8e7e-0914bedd7a19', 'utensils', 'Utensils', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{spatula,tongs,ladle}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('58150af9-95b2-44ad-b1a7-fc3fb430f389', 'b8283b5f-1648-4772-8f1a-bad59d6feb18', 'rice-crackers-and-cakes', 'Rice Crackers & Cakes', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"rice crackers","rice cakes"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5879e684-e0fb-48ef-90e7-8570701765fb', 'cf827953-6774-4b28-acfe-9a91cb03a231', 'sunglasses', 'Sunglasses', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sunnies}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('59222fa7-0301-4f7c-98ee-1d05a9e6c2c5', '4709837e-ce56-4dbd-82b5-bca62bae6fed', 'breastfeeding', 'Breastfeeding', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"breast pump","nursing pads"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5936a7f4-55d2-40b9-90df-81e59f5b3365', '0d15b8fa-f746-4a6e-9845-747069f0766a', 'tablets', 'Tablets', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{ipad,tablet}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('595008d6-9632-4c62-a237-f9d0e58dc064', 'aaad4e65-0cad-4d7d-ba86-45d49197acca', 'halloween', 'Halloween', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{costume}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5969271d-997e-4888-b66b-15e979b4fa89', 'f91a8efd-9969-46ab-9449-cdd56850df7d', 'brushes-and-rollers', 'Brushes & Rollers', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"paint brush",roller}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5ac22230-725d-4a1a-8f0f-99bc864bab68', 'cb37849f-9004-4cc9-b350-259ca8f0b487', 'wall-plugs-and-anchors', 'Wall Plugs & Anchors', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"wall plugs",anchors}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5ba35995-436c-4b07-ad91-238a8be17f22', '1ec1fd65-6500-4fe6-956f-c27e1f346425', 'gaming-accessories', 'Gaming Accessories', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{controller,"gaming headset"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5d05db70-7037-4ee4-9e96-9583903237a7', '9efe8435-4ec0-4065-bbd7-5ffd34d74cf4', 'deodorant', 'Deodorant', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{antiperspirant,"roll on"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5eb83e8f-8964-443b-a845-408e4e4686a3', '7b8c2167-3e5c-4f17-a58c-53fe9a3a08ed', 'single-serve-frozen-meals', 'Single-Serve Frozen Meals', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"frozen meal for one"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5f72c2a0-5752-4883-a562-64c1beb49869', '0b41bb0b-61ac-465a-8987-65544c5b8959', 'cling-wrap-and-foil', 'Cling Wrap & Foil', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"glad wrap","aluminium foil"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5f794641-3c26-4a56-aab3-48119f0b97e2', '4afed016-0c9d-42e1-8153-2fffd918e7ac', 'thongs-and-slippers', 'Thongs & Slippers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"flip flops",slides,slippers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('5fa29870-3445-4d89-819e-4d79c1650db7', 'fd4e78d8-9ac1-4d23-a586-871f1812ccc3', 'ham', 'Ham', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"leg ham","shaved ham"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('603a7fdf-8d34-48c4-82e2-838badb5c627', '15731435-69db-4c7b-8469-299fc8e44940', 'specialty-cheese', 'Specialty Cheese', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"gourmet cheese","entertaining cheese"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('60a419e5-768f-40ad-a4f6-1a6a7a93fa1e', 'c513f182-6f86-4ff8-85dc-b88a71309a59', 'seasoning-mixes', 'Seasoning Mixes', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"taco seasoning",rub}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('60ba63a1-9e9f-4832-911b-3ca11cca292e', '7a25b8d6-4aa3-4c81-a0f0-00f2dcaeb104', 'car-seats', 'Car Seats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baby capsule","booster seat"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('60bb4951-ad48-47dc-96d6-0895967ff8d9', '62dd7baf-75b2-45a7-9921-50e090760460', 'brandy-and-cognac', 'Brandy & Cognac', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{brandy,cognac}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('611ddf93-5a8e-4cae-a386-257ac38aabce', '83383193-26f5-4b17-8d4c-e87e8b64a011', 'seeds', 'Seeds', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{chia,flaxseed,"sunflower seeds",pepitas}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('616dc461-fcb2-48b7-8eef-6775958d2a65', 'deacfac2-dff5-4c92-b8c2-735dbf0419dc', 'shaving-cream-and-gel', 'Shaving Cream & Gel', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"shaving foam"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('617a18d5-2ddc-4f79-89cd-485dac2e56b8', '0b063291-5d5c-4c00-a4ce-8a902f526036', 'basketball-and-netball', 'Basketball & Netball', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{basketball,netball}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('621d1290-0f9a-44c6-98ac-181291869161', '15eb3adb-2e94-4267-b12e-decdf06bf10f', 'taps-and-fittings', 'Taps & Fittings', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tap,"tap washer"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('62d59469-e6d6-43fe-a317-26cabe20b687', 'c9c3052a-5524-45a6-acad-5c62475172a7', 'mobile-phones', 'Mobile Phones', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{smartphone,iphone,samsung,mobile}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('62e0f13f-5579-4e42-8dc8-47f39c5e8d5c', '416dbdd7-d2da-4f84-a24a-f0ee567a0a92', 'gluten-free-bread', 'Gluten-Free Bread', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"gluten free bread"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('63c88ac7-882c-4134-8ddb-991513d0d4e5', '9d60f437-5909-417e-bd1f-2af9b192d2a4', 'light-globes', 'Light Globes', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"light bulb","led globe"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('63ecbd5f-1255-47e8-8420-90f3a0e5f144', '5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', 'mens-underwear-and-socks', 'Men''s Underwear & Socks', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{boxers,trunks,socks}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('64285526-f2ed-4e21-bd7e-ce7c9361d2b1', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'potatoes-onions-and-garlic', 'Potatoes, Onions & Garlic', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{potato,onion,garlic}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6435c194-7259-4ac3-81d4-b13bb75050bf', '78fbc638-c7b5-4aef-a7d8-ea871d69620a', 'multivitamins', 'Multivitamins', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{multivitamin}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('643f5645-0fb7-4053-b5d6-63b92fb27700', 'b8d61770-799d-4d7d-9721-c79f3637293a', 'flavoured-yoghurt', 'Flavoured Yoghurt', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"fruit yoghurt"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('650352a7-e9eb-44cb-bd80-a498a5ebaf22', '3e452d8b-0c34-4240-8fb2-d1e4d03340f7', 'girls-clothing', 'Girls'' Clothing', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{girls}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6609a3b5-5984-4ae9-9b57-bb3de38b8a92', 'cf827953-6774-4b28-acfe-9a91cb03a231', 'umbrellas', 'Umbrellas', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{umbrella}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6625e71b-7856-4827-b505-b5edc053a562', '1c916dc4-f57e-4549-9125-26ca995d086a', 'non-alcoholic-spirits', 'Non-Alcoholic Spirits', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"zero proof"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('66d94a73-5dbe-4644-8a66-c1a56e039d84', '62dd7baf-75b2-45a7-9921-50e090760460', 'tequila-and-mezcal', 'Tequila & Mezcal', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tequila,mezcal}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('66e04734-120d-4eb2-b36b-2de72b0ad93d', '9832f4fa-4fec-48bd-991d-529b62c034b2', 'hair-colour', 'Hair Colour', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"hair dye"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('677d3fe1-6189-4db1-8a4c-28eb206d28d9', '167cea1d-401b-4adb-b351-17e56cde56ed', 'toothbrushes', 'Toothbrushes', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{toothbrush}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('67932a71-c89b-4262-a3b7-55b1eb1b31f9', '48be3099-3c73-4024-9f25-5979fb4b419c', 'infant-formula', 'Infant Formula', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{formula}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6889a40e-f326-4178-8a8d-002ee409457e', '1a36b355-d5ad-4e1d-97ce-e243ade7fe55', 'bedroom-furniture', 'Bedroom Furniture', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bedside table","chest of drawers"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('699fbd16-d353-4935-a205-5f20f3db3ad7', 'd7512c07-313c-4b46-a516-3ba736905849', 'gloves-and-eye-protection', 'Gloves & Eye Protection', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"safety glasses","work gloves"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6c749341-7595-4a93-ab17-46b86069e09b', '4709837e-ce56-4dbd-82b5-bca62bae6fed', 'bottles-and-teats', 'Bottles & Teats', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baby bottle",teats}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6dc4cdac-da5b-47ad-aa1a-feaef17fcb6f', '5af6e2fa-cea2-428b-883e-279fa7ea91d9', 'salad-bags-and-kits', 'Salad Bags & Kits', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{salad,"salad mix"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6e00d2bc-5789-44ea-abc6-0eaf50f51607', '61a5a614-11c7-408f-8162-edfdf4d80166', 'lactose-free-milk', 'Lactose Free Milk', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lactose-free}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6e690136-7e95-4da4-b1c7-1fc01b1f0a48', 'fe68e527-0d69-4adb-b73a-1e33395896fe', 'kettles-and-toasters', 'Kettles & Toasters', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{kettle,toaster}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6e6a4e4e-0ee6-43c8-8560-4358619cc3cc', '81dba3b6-3782-4d30-b283-6aac53a41932', 'markers-and-highlighters', 'Markers & Highlighters', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{highlighter,marker,texta}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6e7af6e8-3922-4548-9be0-887313f618b9', '0b063291-5d5c-4c00-a4ce-8a902f526036', 'soccer', 'Soccer', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"soccer ball"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6eb6ec31-b598-41a7-aae7-8c37ea3ac406', '8a9124ea-99b7-4bb0-89cd-db8a30da6452', 'low-and-mid-strength-beer', 'Low & Mid Strength Beer', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"mid strength","light beer"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6f3f7ab2-cd30-45ff-b92c-4b65f9d9e155', '1ec1fd65-6500-4fe6-956f-c27e1f346425', 'video-games', 'Video Games', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{games}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6f9c226a-c241-401d-9bcd-7c022221890f', '7052173c-60ea-4967-964d-f0266bfbca5e', 'hutches-and-bedding', 'Hutches & Bedding', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{hutch,bedding}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('6fa605b7-f55a-418f-a457-6850c0b226bf', '20b48801-febd-45a3-8900-79ff87a15b81', 'flavoured-water', 'Flavoured Water', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vitamin water"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('700e22e6-f3c9-4875-9710-5e48a1f617a6', 'b874b1f2-ceeb-4ffb-8cfc-7a82ac822173', 'pet-supplements', 'Pet Supplements', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"joint supplement"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('70a315f5-9441-47db-937a-6835b932233c', '2587bdac-5a79-4bc7-a81c-22d664af36bc', 'womens-fragrance', 'Women''s Fragrance', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{perfume}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('70cb174b-58be-4b5e-94dd-c93c00a02ac9', '15d22293-d640-4a09-a6e5-21eb5132501a', 'sanders-and-grinders', 'Sanders & Grinders', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sander,"angle grinder"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('70ee72ce-fccc-4e7d-ad96-d6241aee090d', '15eb3adb-2e94-4267-b12e-decdf06bf10f', 'sealants-and-adhesives', 'Sealants & Adhesives', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{silicone,glue,sealant}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7131e213-5a10-47e4-b377-6b9a4d9fad4f', 'f5f2d96f-3021-46cc-8056-b9cfd2103928', 'coffee-pods-and-capsules', 'Coffee Pods & Capsules', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{nespresso,capsules,pods}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('720bc8e7-d8f7-43e7-af53-73243e9ba42b', 'e70bf655-9a1e-4897-83a9-ceb83e08ef14', 'shelving-and-storage', 'Shelving & Storage', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{shelving,"garage storage"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('728ebc87-b1c5-4cd5-9a24-bbc2dcddf9fd', '688501a1-7e3e-48cf-9f1f-300df2067ec2', 'asian-foods', 'Asian Foods', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{asian,japanese,chinese,thai,korean}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('730e51e2-aacf-492d-ab7c-8d4ae45ca63d', '48be3099-3c73-4024-9f25-5979fb4b419c', 'toddler-milk', 'Toddler Milk', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"toddler formula"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('73303c75-2c0e-4aaf-a651-fa73825bb779', 'c513f182-6f86-4ff8-85dc-b88a71309a59', 'stock-and-gravy', 'Stock & Gravy', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{stock,broth,gravy,bouillon}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('74928988-8d73-4f97-90c5-04ac562fe4f4', '67ad2f6b-024e-426f-8e7e-0914bedd7a19', 'kitchen-gadgets', 'Kitchen Gadgets', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{peeler,grater,"can opener"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('754676e4-fa9d-4486-99bd-192674db1da1', '15731435-69db-4c7b-8469-299fc8e44940', 'sliced-cheese', 'Sliced Cheese', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cheese slices"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('761b0d69-210e-4911-a7ba-44ea97d2b3e6', '7a8ce3a5-3104-4138-b7b8-b7c6eaf66a43', 'water-toys', 'Water Toys', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"water gun","pool toys"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7627e833-1054-46f7-a01b-cd22fd30c997', 'cbe56852-6afe-47fe-9b75-cbdb6d7a6182', 'outdoor-plants', 'Outdoor Plants', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{shrubs,flowers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('76e3cbb9-8d15-4109-9b55-40a40652c617', 'aaad4e65-0cad-4d7d-ba86-45d49197acca', 'christmas', 'Christmas', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{xmas,"christmas decorations"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('77c78d53-d769-46b0-ac39-ac17e7dbc178', 'b30f819f-360c-45a3-aa24-8d69703e9acf', 'cutlery', 'Cutlery', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{forks,spoons,knives}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('780c17fb-7465-41eb-8459-c1e2f92237b1', '5d8a308b-7ea1-4c38-9c23-b679b0db5033', 'files-and-folders', 'Files & Folders', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{folder,binder,"lever arch"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('78e73978-cb71-458e-85f5-e4f11aacfa2a', '78fbc638-c7b5-4aef-a7d8-ea871d69620a', 'herbal-supplements', 'Herbal Supplements', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{turmeric,echinacea,magnesium}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('78f3a7a8-b803-43b0-8789-77347de079fa', '69fe7ad6-4458-45cc-ab98-5a94092130a1', 'canned-vegetables', 'Canned Vegetables', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"tinned vegetables","canned corn"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('79674125-baa3-4708-b953-979721f7d13e', '4c03bdda-111d-4dbd-88c2-fb1841f63f25', 'sparkling-mineral-water-flavoured', 'Sparkling Mineral Water Flavoured', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"flavoured mineral water"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('79a8f13d-0f39-401f-9c98-ec36584193b3', '3b3ef903-55c4-4ae4-bcd4-11aeb165405e', 'diced-and-stir-fry-beef', 'Diced & Stir-Fry Beef', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"diced beef","beef strips"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('79f3637c-a992-4be9-957a-fc931e1ea391', 'de05ffa1-7a82-4bfc-bf7c-22207e6dcccf', 'glass-cleaners', 'Glass Cleaners', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{windex,"window cleaner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7a010620-bc23-4098-866b-14f58cf926fa', 'f5f2d96f-3021-46cc-8056-b9cfd2103928', 'coffee-beans', 'Coffee Beans', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"whole bean",beans}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7a67b194-75fc-4174-8a03-d802429620ae', '7a8ce3a5-3104-4138-b7b8-b7c6eaf66a43', 'sports-toys', 'Sports Toys', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{frisbee,"kids cricket set"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7dec6ca2-0710-46c5-a3f6-5a00d96845c8', '12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', 'white-wine', 'White Wine', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sauvignon blanc",chardonnay,riesling,"pinot grigio"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7e0aa179-40d2-453d-8688-85aea254761a', '709f39e5-0433-4781-9030-9670c42ec466', 'cage-free-and-barn-eggs', 'Cage-Free & Barn Eggs', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"barn laid","cage free"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7e83a340-4299-4e6d-8a31-fd91a5e27e8d', '50f671c9-f40d-47a0-a7b5-73cba00e3741', 'vacuums-and-floor-care', 'Vacuums & Floor Care', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{vacuum,"stick vac","robot vacuum"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7fd33324-31b5-4c3a-804c-cbad5ff30865', '9d60f437-5909-417e-bd1f-2af9b192d2a4', 'batteries', 'Batteries', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"aa batteries","aaa batteries"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('800c1ef9-4bfb-48fa-a4f5-fcde41ddbc2f', '5ef90fee-01af-432a-974c-f38819aa7f0b', 'card-games', 'Card Games', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{uno,"playing cards"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('816834b4-4caf-45ed-bdca-e4cdafcb8d2d', '69fe7ad6-4458-45cc-ab98-5a94092130a1', 'canned-beans-and-legumes', 'Canned Beans & Legumes', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{chickpeas,"baked beans",lentils,"kidney beans"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('816c47da-1375-4dc0-a178-ac1577e30b65', 'aae091f3-6c42-496b-9903-fd9b3282256c', 'single-serve-meals', 'Single-Serve Meals', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"meal for one"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('82d47766-b307-48b7-a85c-a4c6c6388af1', '287bae7b-1ae9-4f9d-a1ba-3f5550d269a8', 'dog-food', 'Dog Food', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dog food"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('82dc03b9-cb41-4a68-9416-f5366f867fe0', '71a116bf-0ab0-40de-96a0-dd76e9a8d8fa', 'bacon', 'Bacon', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{rashers,"streaky bacon"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8332ebec-ed16-4adf-828b-e3ba6abfae0c', '387f17c4-dbd5-4940-a5cb-5b0797ed4306', 'fruit-juice', 'Fruit Juice', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"orange juice","apple juice"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('83a1cc99-92b1-44f5-bd17-3655979fefcd', '387f17c4-dbd5-4940-a5cb-5b0797ed4306', 'vegetable-juice', 'Vegetable Juice', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"tomato juice"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('840232b8-da74-438b-8d36-5317ccd5b57b', '3f8e3985-1186-486c-9c3e-33c14298c4bf', 'quilts-and-doonas', 'Quilts & Doonas', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{quilt,doona,duvet,"quilt cover"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8402d26d-42b1-4873-97d8-169b89484bea', '709f39e5-0433-4781-9030-9670c42ec466', 'free-range-eggs', 'Free Range Eggs', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{free-range}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8419acfb-7ec3-442d-a082-192e04ac0659', '5328257d-712b-48bd-8cea-ff800e8f3a40', 'soy-and-asian-sauces', 'Soy & Asian Sauces', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"soy sauce","fish sauce","oyster sauce",sriracha}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8437fd9b-ed1c-4b57-af71-7bbe6bab04f3', 'd8ee17f9-b6e4-46d2-9f23-f2cd55a70a3a', 'nappies', 'Nappies', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{diapers,nappy}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('843fa42f-d1bf-4ff4-af37-3e78b2fd4cf1', '416dbdd7-d2da-4f84-a24a-f0ee567a0a92', 'wholemeal-and-multigrain', 'Wholemeal & Multigrain', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{wholemeal,multigrain,wholegrain}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('84dae04b-9bb9-48d2-b1e4-0e3c3f508f5e', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'tropical-fruit', 'Tropical Fruit', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mango,pineapple,papaya,kiwi}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('853a7a72-a43c-4522-91f4-d1fadfdb0d00', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'cucumber-and-zucchini', 'Cucumber & Zucchini', 90, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cucumber,zucchini}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('859ed307-6cd1-477c-90e4-48a3b3f2069d', '84c4a9a8-2dfd-435a-9b76-46bbacd48a79', 'coolant-and-fluids', 'Coolant & Fluids', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{coolant,"windscreen wash","brake fluid"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8603f90a-4cab-4ca6-806d-86ca3009adaa', '688501a1-7e3e-48cf-9f1f-300df2067ec2', 'mexican-foods', 'Mexican Foods', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mexican,taco,burrito,salsa}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('862300ae-bd91-45d6-8647-3333d7c68db8', '15ff53bf-a2e2-4ebc-8f0b-fc9d5655f4af', 'smoked-fish', 'Smoked Fish', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"smoked salmon"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('863555dc-96ef-41ac-b526-129bb920a895', 'f91a8efd-9969-46ab-9449-cdd56850df7d', 'tape-and-drop-sheets', 'Tape & Drop Sheets', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"masking tape","painters tape","drop sheet"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('86f8b7e2-842d-472f-946e-69f0eaf49adf', '3b3ef903-55c4-4ae4-bcd4-11aeb165405e', 'beef-roasts', 'Beef Roasts', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"roast beef",brisket}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('87d060df-fcb5-4b11-981e-4772561eac8e', 'cf827953-6774-4b28-acfe-9a91cb03a231', 'hats-and-caps', 'Hats & Caps', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cap,beanie,hat}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('885891ef-6910-4639-8a5e-df036a571444', '58b2b291-19e9-4d08-b28f-6138de34d6b8', 'bird-accessories', 'Bird Accessories', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bird cage"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8a10fa08-bec5-4572-9352-9c45ad5e0460', 'f080cf1a-7237-4025-87f5-2297beae5d85', 'frying-pans', 'Frying Pans', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{frypan,skillet}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8a277ccb-40b3-4a2c-b5fa-a9f80703c413', '6039ac6d-6786-42e6-ac52-b73c511074de', 'hoses-and-watering', 'Hoses & Watering', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{hose,sprinkler,"watering can"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8a951b94-81a6-43d3-abe6-2bef5ef7c234', '44ad6eb3-e91e-4617-a9ad-4be19c0f5ed1', 'womens-tops', 'Women''s Tops', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{t-shirt,blouse,tank}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8b3cb06f-b5f8-4b57-8e81-6c02154d5836', '21b24302-0158-4ce9-a088-99d445dd8e8e', 'bikes', 'Bikes', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bicycle,bike}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8b6b095a-dc6a-4eff-907f-7bf2b1752e21', 'c756cc2e-da1d-45e9-bf9a-6872b5930c37', 'resistance-bands', 'Resistance Bands', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"resistance band"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8cec2da4-354e-47da-897e-004af4fb698a', '50f671c9-f40d-47a0-a7b5-73cba00e3741', 'heating-and-cooling', 'Heating & Cooling', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{heater,fan,"air conditioner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8d03b9a1-c50c-4a69-99c9-c0bce176d7e3', 'de05ffa1-7a82-4bfc-bf7c-22207e6dcccf', 'bathroom-cleaners', 'Bathroom Cleaners', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"toilet cleaner","mould remover"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8db1d451-3a00-4956-99cc-19d6cc6f3a89', 'b874b1f2-ceeb-4ffb-8cfc-7a82ac822173', 'flea-and-tick', 'Flea & Tick', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"flea treatment",tick}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8db6d6a1-8bc3-4c2c-8de3-507bc906b2a0', '37e3f9b9-3d93-45d8-ab91-80a6b2322f6a', 'coolers-and-eskies', 'Coolers & Eskies', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{esky,cooler}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8e27818b-6028-4ed6-864c-602014aa439d', '14f2bf0f-98ac-4c98-a579-9c7ca528704d', 'camera-accessories', 'Camera Accessories', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tripod,"camera bag"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8e5144b1-2d46-4c6c-813f-b40cb42125bb', '29751e11-a0d3-4685-b71e-046f2d4d506b', 'swimming', 'Swimming', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{goggles,swimwear}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('8e815eaf-0f10-4bf0-9173-94d6b963708a', '2c10e65a-1261-4061-86a2-7f5b0fb2bd2e', 'jerky', 'Jerky', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"beef jerky",biltong}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('902a3849-916e-4451-a8dc-767f21cd2951', '9832f4fa-4fec-48bd-991d-529b62c034b2', 'shampoo', 'Shampoo', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9040c364-60ba-4f2f-80c5-bc7fe854f983', '5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', 'mens-shirts', 'Men''s Shirts', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"business shirt",flannel}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('90f8d6a2-6452-4ee8-8e3d-e0933293120d', '9f05c3e8-59cb-467e-b857-d9ce86b25811', 'tv-cables-and-mounts', 'TV Cables & Mounts', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"hdmi cable","wall mount"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('916202d9-9c30-4675-bde7-8e29d4cf6343', '5bcc3438-c494-49af-a884-88e9eb2cb53c', 'bathroom-accessories', 'Bathroom Accessories', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"soap dispenser","toothbrush holder","shower curtain"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('91ef9268-7170-4613-baf5-f24a86ec5dad', '48be3099-3c73-4024-9f25-5979fb4b419c', 'baby-snacks', 'Baby Snacks', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"teething rusks",puffs}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9470bc30-0ce5-422a-a2b9-961b0236bdac', 'ae971cbb-6c0e-4188-ac89-617c94bb0580', 'iced-tea', 'Iced Tea', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"ice tea"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('94d7d8f6-985b-47ab-a085-80acb798f7e7', '12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', 'red-wine', 'Red Wine', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{shiraz,cabernet,merlot,"pinot noir"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('95138f3b-3431-46d8-8216-857528fd2069', '7939964a-c0dc-437f-bf81-257a7e814e05', 'candles-and-cake-toppers', 'Candles & Cake Toppers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"birthday candles","cake topper"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('95331eab-9618-461c-9ab1-69d5ee5151cc', 'f080cf1a-7237-4025-87f5-2297beae5d85', 'saucepans-and-stockpots', 'Saucepans & Stockpots', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{saucepan,pot}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('95bb2dd9-21b5-4732-a32a-094f8c63acc9', '5af6e2fa-cea2-428b-883e-279fa7ea91d9', 'fresh-herbs', 'Fresh Herbs', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{basil,coriander,parsley,mint}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('95facb19-d878-4c2b-9cd0-209194acdfa2', '9bc7769c-df82-4b31-bdac-c6f00dbc5960', 'paper-towels', 'Paper Towels', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"paper towel","kitchen roll"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9621a40c-e22d-4a84-ba7b-a4c90ad5e86e', '6f5030d2-9fbc-4e01-8256-2690a1efb764', 'sleepwear-and-swaddles', 'Sleepwear & Swaddles', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{swaddle,"sleeping bag"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9662b423-a83d-453e-b7a9-07db168af151', '6039ac6d-6786-42e6-ac52-b73c511074de', 'lawn-mowers-and-trimmers', 'Lawn Mowers & Trimmers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"lawn mower","whipper snipper",edger,blower}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9783dbff-3959-464c-85d5-7ec38886815a', 'b8d61770-799d-4d7d-9721-c79f3637293a', 'yoghurt-drinks', 'Yoghurt Drinks', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"drinking yoghurt",kefir}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('979c2d11-5bc7-4179-b281-5be5450a58b4', '15d22293-d640-4a09-a6e5-21eb5132501a', 'drills-and-drivers', 'Drills & Drivers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{drill,"impact driver"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('97ed7542-e312-4f05-8689-3593a3114f86', '1945e880-a2ee-47be-bbe1-7c17baf150c0', 'fabric-softener', 'Fabric Softener', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{softener}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('97ee4b40-1d8e-4c0c-bec2-81fa4f19cabc', 'b8283b5f-1648-4772-8f1a-bad59d6feb18', 'crackers', 'Crackers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"water crackers","savoury biscuits"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('98227067-5e8c-4656-a0df-ed311a1a39a7', '3f8e3985-1186-486c-9c3e-33c14298c4bf', 'sheets', 'Sheets', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sheet set","fitted sheet"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('986b6c47-9496-4408-bbbb-b9497982f61f', '6039ac6d-6786-42e6-ac52-b73c511074de', 'wheelbarrows-and-carts', 'Wheelbarrows & Carts', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{wheelbarrow}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('98bb24c4-b6b3-4ebe-96b0-d27f77153fee', '9f05c3e8-59cb-467e-b857-d9ce86b25811', 'tvs', 'TVs', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{television,"smart tv"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('98bc3d66-e246-4c8f-9cf7-f7268ad96099', '37e3f9b9-3d93-45d8-ab91-80a6b2322f6a', 'tents-and-shelters', 'Tents & Shelters', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tent,swag}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('995f647a-a51f-42b9-a96a-bb9e37675a53', '3a8bba6c-e063-40fb-8903-6b3e6982d608', 'essential-oils', 'Essential Oils', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{aromatherapy}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('999d222c-4f54-4830-bba2-258bf5212f8f', 'dfb9df14-68ab-4f46-adc1-95ed656ad784', 'headphones-and-earbuds', 'Headphones & Earbuds', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{headphones,earbuds,airpods}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9a85c58c-15ab-423b-bc60-b9187c32a1e3', '67ad2f6b-024e-426f-8e7e-0914bedd7a19', 'knives-and-chopping-boards', 'Knives & Chopping Boards', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{knife,"chopping board"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9a9bb646-7089-439f-a7e4-314d1698efe8', '44ad6eb3-e91e-4617-a9ad-4be19c0f5ed1', 'womens-sleepwear', 'Women''s Sleepwear', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pyjamas,nightie}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9c2efab6-5166-4c08-b5fb-a0ba2902438e', 'b30f819f-360c-45a3-aa24-8d69703e9acf', 'glassware', 'Glassware', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{glasses,tumblers,"wine glasses"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9c86f397-044f-415f-9343-7288358fb4a9', 'de05ffa1-7a82-4bfc-bf7c-22207e6dcccf', 'floor-cleaners', 'Floor Cleaners', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"floor cleaner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9c998625-cdba-455c-b885-014be2f83ec1', '1c916dc4-f57e-4549-9125-26ca995d086a', 'non-alcoholic-beer', 'Non-Alcoholic Beer', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"zero beer","alcohol free beer"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9cfed162-d8c5-4084-b364-9cec6fa922cd', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'melons', 'Melons', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{watermelon,rockmelon,honeydew}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9d2c4e34-f8de-4015-b96e-09810dcb03bd', 'b874b1f2-ceeb-4ffb-8cfc-7a82ac822173', 'worming', 'Worming', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{wormer}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9d46d441-5fbf-4751-852d-3b27cabe36a8', '6e4f9599-0d65-4430-af4b-350681fcefc9', 'calculators', 'Calculators', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{calculator}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9dd51715-77ab-44b0-a177-f5f5433b7baa', '6ab152af-b030-4b1f-8033-2a277a0eb097', 'digestive-health', 'Digestive Health', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{antacid,laxative,rehydration}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9e504758-503a-41e8-923a-c8acb9cfa0c4', 'cbe56852-6afe-47fe-9b75-cbdb6d7a6182', 'seeds-and-bulbs', 'Seeds & Bulbs', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{seeds,bulbs}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9e55ebfe-b084-42cc-8b43-582e4ada3017', '48be3099-3c73-4024-9f25-5979fb4b419c', 'baby-food-pouches-and-jars', 'Baby Food Pouches & Jars', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pouches,puree}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9ed13109-82bc-4b23-aa08-1a9dbfa1b0cb', 'c99c2a78-bc63-4372-b0d0-f4f0a46251b2', 'dairy-free-ice-cream', 'Dairy-Free Ice Cream', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vegan ice cream",sorbet}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9f40ea24-c2dc-455a-8b74-5ce38160842d', '8a9124ea-99b7-4bb0-89cd-db8a30da6452', 'craft-beer', 'Craft Beer', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{ipa,"pale ale",craft}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9f775a98-8777-4905-99d5-08765d0a326d', '8293d007-57e9-4b1d-bb42-e9ce68982de3', 'pre-and-post-workout', 'Pre & Post Workout', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"pre workout",creatine,bcaa}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('9fd3408b-ee74-4e06-b93b-fcb989342a74', '845d993a-6c61-486e-a025-8f954d2ba5ee', 'chicken-mince-and-sausages', 'Chicken Mince & Sausages', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"chicken mince"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a04eed81-bdb5-43fa-bbad-c9f28a308d68', 'f91a8efd-9969-46ab-9449-cdd56850df7d', 'exterior-paint', 'Exterior Paint', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"outdoor paint","deck stain"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a1210d70-ea3d-4b51-bbc5-dd518715c5cb', '8a9124ea-99b7-4bb0-89cd-db8a30da6452', 'australian-beer', 'Australian Beer', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lager,ale}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a181ca61-24b0-4893-b6d4-3e00600fd677', 'a015c2d3-4ffe-43f3-b83e-b18be4353617', 'containers', 'Containers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tupperware,"food container"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a1a91a2f-f3b2-474e-9018-eb6306554494', '9486cefa-99fc-4c46-ac61-8c4b9bb5518b', 'clocks', 'Clocks', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"wall clock"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a27126e0-1f01-465e-b3d2-315cecc5ad51', '6ced9889-d80f-4650-b032-bce8c0a2acb3', 'chocolate-bags-and-sharepacks', 'Chocolate Bags & Sharepacks', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"share pack","fun size"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a32d2a79-ec84-416d-aec7-2567f0e96c8e', '6ced9889-d80f-4650-b032-bce8c0a2acb3', 'boxed-chocolates', 'Boxed Chocolates', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"chocolate box","gift chocolates"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a348eb6a-81f4-4360-b244-b0f74d9650e3', '15731435-69db-4c7b-8469-299fc8e44940', 'cream-cheese-and-spreadable', 'Cream Cheese & Spreadable', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cream cheese",philadelphia}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a3a093bc-1ab3-42b3-aac8-23409e344d9b', 'bb7632bc-3b36-4b99-9c4c-d2bac85161d1', 'fertiliser-and-plant-food', 'Fertiliser & Plant Food', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{fertiliser,seasol,"plant food"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a3eca03a-bcaa-47cd-a740-8f52d8eaa8a2', '6ced9889-d80f-4650-b032-bce8c0a2acb3', 'chocolate-blocks', 'Chocolate Blocks', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"block chocolate"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a40383da-8de0-463d-b094-de828100508b', 'f5074a63-93a9-4bec-9fe1-dfa9385049f3', 'energy-drinks', 'Energy Drinks', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"red bull",monster,"energy drink"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a419a28f-e18f-4c77-aa32-29811acc38a0', 'dfb9df14-68ab-4f46-adc1-95ed656ad784', 'radios', 'Radios', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{radio,dab}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a5507761-e842-43e8-a67b-a02f0c1cf6e8', '3a8bba6c-e063-40fb-8903-6b3e6982d608', 'bath-salts-and-bombs', 'Bath Salts & Bombs', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bath bomb","epsom salts"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a598df25-c997-4bdf-a294-1dbbe41b26a7', '73b9c05e-40e3-45ee-b59c-6515f06f4e82', 'cleansers-and-toners', 'Cleansers & Toners', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"face wash",cleanser,toner,"micellar water"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a669484c-1d40-4316-a23d-38a553b4a3d3', 'b4f294b9-fe67-40cf-8fa4-c42be62326c7', 'oats-and-porridge', 'Oats & Porridge', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{oats,porridge,"rolled oats"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a79e48a8-e227-41ba-b313-e7c6a61762ca', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'pumpkin', 'Pumpkin', 100, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{squash}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('a8c3d739-0845-4756-98d9-ab109533a4e1', '8293d007-57e9-4b1d-bb42-e9ce68982de3', 'protein-bars-and-snacks', 'Protein Bars & Snacks', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"protein bar"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('aa4711ca-9c93-4d1f-92dc-c1fa3bb64769', '4afed016-0c9d-42e1-8153-2fffd918e7ac', 'womens-shoes', 'Women''s Shoes', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{heels,flats,sneakers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('aa54b736-355c-4a38-b783-a3a7eb0122d5', '7939964a-c0dc-437f-bf81-257a7e814e05', 'party-plates-cups-and-napkins', 'Party Plates, Cups & Napkins', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"paper plates","disposable cups"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('aaeeb9e0-4ab1-4cec-872a-8b2a39cb3aa4', 'c513f182-6f86-4ff8-85dc-b88a71309a59', 'salt-and-pepper', 'Salt & Pepper', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{salt,pepper}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ab8768b4-a54a-491a-ae8f-00c98063fa03', '1ec1fd65-6500-4fe6-956f-c27e1f346425', 'consoles', 'Consoles', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{playstation,xbox,"nintendo switch"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ac0b0cbc-5627-40fa-8b43-064818a33364', '64e3c037-39b6-46ba-a2f2-6130c7131207', 'outdoor-lighting', 'Outdoor Lighting', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"solar lights","fairy lights"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ac8a8179-e4e6-43aa-86a5-6fdc8de17d18', 'c33693ba-3b54-433f-9de0-a4f59ec13b9e', 'lamb-chops-and-cutlets', 'Lamb Chops & Cutlets', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"lamb chops",cutlets}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ad4df34a-dd2c-499a-ac08-a5062ffbf182', '76466590-8075-4d4a-a8ab-16c6b028c712', 'cleaning-gloves', 'Cleaning Gloves', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"rubber gloves"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('adb36d64-6452-45de-aa18-f5330af8bf7c', '1893d738-ac19-470e-b360-245bc9c1c9de', 'smart-watches', 'Smart Watches', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"apple watch",smartwatch}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ae92a94e-de04-4240-9819-587748f492e1', '4afed016-0c9d-42e1-8153-2fffd918e7ac', 'mens-shoes', 'Men''s Shoes', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{boots,sneakers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ae93e170-c17b-44a9-8913-fe5afed5a117', '6ab152af-b030-4b1f-8033-2a277a0eb097', 'allergy-and-hay-fever', 'Allergy & Hay Fever', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{antihistamine,hayfever}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('af41d80d-bdae-489e-8527-bb20c6b915e9', '71a116bf-0ab0-40de-96a0-dd76e9a8d8fa', 'pork-mince-and-sausages', 'Pork Mince & Sausages', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"pork mince"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('af481ead-5da5-45ba-a0b4-d12a527a5ace', 'b8d61770-799d-4d7d-9721-c79f3637293a', 'kids-yoghurt', 'Kids'' Yoghurt', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"yoghurt pouch","kids yogurt"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('afd1f927-e12b-417b-8b81-7d0941d9cdc4', '6e4f9599-0d65-4430-af4b-350681fcefc9', 'pencil-cases', 'Pencil Cases', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"pencil case"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('aff60502-812d-49d6-a9ac-5cae5dbad1c2', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'mushrooms', 'Mushrooms', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mushroom}', 'chilled', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b05c56f7-2f3a-446c-bf76-138426f8dd79', 'aae091f3-6c42-496b-9903-fd9b3282256c', 'fresh-soups', 'Fresh Soups', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{soup}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b05d03ef-8fe8-4cfb-8f10-50077ed39cc2', '0b41bb0b-61ac-465a-8987-65544c5b8959', 'zip-lock-and-food-bags', 'Zip-Lock & Food Bags', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{ziplock,"sandwich bags"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b0717854-780c-45c7-8e5d-be8544a746fa', '62dd7baf-75b2-45a7-9921-50e090760460', 'rum', 'Rum', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"spiced rum"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b096005b-98b5-4c95-8e76-91fdcad41911', 'd550df31-0b17-4da6-8bbc-3d0885fd3b6d', 'lollies', 'Lollies', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lollies,gummies,"jelly beans",licorice}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b09c2783-29af-478f-88bf-29c0da4ac2cd', '71a116bf-0ab0-40de-96a0-dd76e9a8d8fa', 'pork-ribs', 'Pork Ribs', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{ribs}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b0bad1f5-3cf0-49d1-909f-453e2572b4e7', 'fe68e527-0d69-4adb-b73a-1e33395896fe', 'air-fryers-and-cookers', 'Air Fryers & Cookers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"air fryer","slow cooker","rice cooker","pressure cooker"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b11b7692-10e6-45c2-b59c-1a7f09e323fb', '820c1f30-4863-47e2-8896-16aeace0eed7', 'plant-based-sausages', 'Plant-Based Sausages', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vegan sausages"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b2964b0c-48b6-4d40-bcd9-facf48b81a8e', 'c513f182-6f86-4ff8-85dc-b88a71309a59', 'herbs-and-spices', 'Herbs & Spices', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{spices,paprika,cumin,cinnamon,oregano}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b2f6b2d7-c04d-4653-93ff-ce4f0a61e506', '15d22293-d640-4a09-a6e5-21eb5132501a', 'saws', 'Saws', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"circular saw",jigsaw}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b3efa9a2-50b8-410a-b6da-32d948009393', '7e373f5d-55c4-402c-ae8d-605d94d3f642', 'cakes', 'Cakes', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"mud cake",sponge,"birthday cake"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b49ab51d-5885-4bfd-b8da-763f7078526e', 'bb8dffe1-43a9-4f66-b125-94989f978329', 'peanut-butter-and-nut-spreads', 'Peanut Butter & Nut Spreads', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"peanut butter","almond butter"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b51e3bf7-999b-45dc-bbfa-9cf0073d03a0', 'c99c2a78-bc63-4372-b0d0-f4f0a46251b2', 'ice-creams-and-sticks', 'Ice Creams & Sticks', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"ice block","icy pole","choc top",magnum}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b635a9b6-b78b-4f6b-b40d-a8ae422620da', 'fd4e78d8-9ac1-4d23-a586-871f1812ccc3', 'salami-and-cured-meats', 'Salami & Cured Meats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{salami,prosciutto,chorizo,pepperoni}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b8094ce5-5982-43eb-b993-ecf21115e5ee', '15731435-69db-4c7b-8469-299fc8e44940', 'grated-and-shredded-cheese', 'Grated & Shredded Cheese', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"grated cheese","shredded cheese",mozzarella}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b91cebfe-aa0c-4988-8c02-b9e201a5d487', 'd8ee17f9-b6e4-46d2-9f23-f2cd55a70a3a', 'nappy-bags-and-changing', 'Nappy Bags & Changing', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"change mat","nappy bags"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b92443bf-0a69-4315-bb96-f95efa20e243', '1a36b355-d5ad-4e1d-97ce-e243ade7fe55', 'kids-furniture', 'Kids'' Furniture', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"kids table"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b97abebe-85c0-4e0d-a039-e549c3c0638e', '7939964a-c0dc-437f-bf81-257a7e814e05', 'party-decorations', 'Party Decorations', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{banner,streamers}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ba1f8f02-e26e-4b0b-ae49-275dd57406cc', '4c03bdda-111d-4dbd-88c2-fb1841f63f25', 'cola', 'Cola', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{coke,pepsi,"cola soft drink"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bade622f-3a36-4e89-834e-f90902d219e6', '688501a1-7e3e-48cf-9f1f-300df2067ec2', 'middle-eastern-foods', 'Middle Eastern Foods', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"middle eastern",tahini}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bb5811cf-6c17-4104-8d47-9e7be0c14349', 'c33693ba-3b54-433f-9de0-a4f59ec13b9e', 'lamb-roasts', 'Lamb Roasts', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"leg of lamb","lamb shoulder"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bb8cbb48-408b-40c4-a12b-3fe75b701ff6', 'bb8dffe1-43a9-4f66-b125-94989f978329', 'vegemite-and-savoury-spreads', 'Vegemite & Savoury Spreads', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{vegemite,marmite}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bbdf2228-3d7e-424b-99a9-0ebe8a2d1566', 'ff07f8ea-0666-4ed0-8127-a4e0e4921c24', 'dishwasher-tablets-and-powder', 'Dishwasher Tablets & Powder', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dishwasher tablets",finish}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bc6259a6-b71f-4705-a93e-2ae4f63d5e70', '76466590-8075-4d4a-a8ab-16c6b028c712', 'mops-and-brooms', 'Mops & Brooms', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mop,broom,dustpan}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bc8019f2-6756-4fe7-9fcd-82ef57b9b41c', '5ef90fee-01af-432a-974c-f38819aa7f0b', 'board-games', 'Board Games', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"board game",monopoly}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('be6682af-b04c-44f5-91e3-2fa18b706757', '3b3ef903-55c4-4ae4-bcd4-11aeb165405e', 'beef-sausages-and-burgers', 'Beef Sausages & Burgers', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sausages,snags,"burger patties"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('be9284f2-0258-41d8-8c27-7f344ef9d51c', 'c756cc2e-da1d-45e9-bf9a-6872b5930c37', 'weights-and-dumbbells', 'Weights & Dumbbells', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{dumbbell,kettlebell,weights}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('beccc0ae-3c2d-458c-a35e-7a64b4aa13d6', '12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', 'cask-wine', 'Cask Wine', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{goon,"bag in box"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bf1d1bdb-856a-47ab-ab4d-4de6753b58f4', '20b48801-febd-45a3-8900-79ff87a15b81', 'sparkling-water', 'Sparkling Water', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"soda water","mineral water"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bf64a82e-fac6-4467-a631-8acfc017504a', '3e452d8b-0c34-4240-8fb2-d1e4d03340f7', 'boys-clothing', 'Boys'' Clothing', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{boys}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c00f7c95-4d52-4bbc-9662-8d0bfd2fc1d4', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'tomatoes', 'Tomatoes', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{tomato,"cherry tomatoes","roma tomatoes"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c0590e0a-360e-4660-8026-a6f5664955f1', 'dbaf5f70-3d37-47e0-a216-2636645d09c5', 'hooks-and-racks', 'Hooks & Racks', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{hooks,"coat rack"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c09ce503-97aa-4e59-b51c-5b50346adb68', '42f5b377-713a-41d3-9e77-fd429d7e2e81', 'cut-fruit', 'Cut Fruit', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"fruit salad"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c0bf10cd-d8c5-4e06-9164-2b0cc2dd34ca', '92978d0d-4795-4f0f-8bd2-e14cb426761d', 'cat-treats', 'Cat Treats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c0f7a6c3-a8a0-41db-a535-b69e9c6530cc', 'ae8ebe20-92e5-4edc-98f3-3fcee05d41a2', 'vinegar', 'Vinegar', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{balsamic,"apple cider vinegar"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c1b54e48-c0c8-4328-8d59-96a837cf03d2', 'e3711e74-f449-4d74-96ab-bca1ef26909e', 'paints', 'Paints', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"acrylic paint",watercolour}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c1beb7e5-08d7-44b6-bacf-39057806d7fe', 'e3711e74-f449-4d74-96ab-bca1ef26909e', 'drawing-and-sketching', 'Drawing & Sketching', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sketchbook,"coloured pencils"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c22cb7d3-05db-4593-bbd1-c224bcf915d9', '61a5a614-11c7-408f-8162-edfdf4d80166', 'flavoured-milk', 'Flavoured Milk', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"chocolate milk","strawberry milk"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c33e33c1-86f8-4484-a063-db5c07ae41c1', '183e9af6-31db-482e-9b9c-e15ec05e2935', 'emergency-kits', 'Emergency Kits', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"roadside kit","first aid kit"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c3f842d9-4a14-408c-be54-330605817aea', 'd7512c07-313c-4b46-a516-3ba736905849', 'workwear', 'Workwear', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"hi vis","work boots"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c417da67-a633-4c88-9afb-ee9f42661eef', 'b6206435-09db-4de0-9d64-5919d300088d', 'sticky-notes', 'Sticky Notes', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{post-it}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c47d9676-3b58-40ee-a998-511c5f343f35', '62dd7baf-75b2-45a7-9921-50e090760460', 'liqueurs', 'Liqueurs', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{baileys,schnapps}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c5912f1b-16a9-45d0-b2fe-fde0694df543', '9486cefa-99fc-4c46-ac61-8c4b9bb5518b', 'cushions', 'Cushions', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cushion}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c666526f-8bde-4708-9308-ab8afc5766fa', '9afd5835-7e23-4978-b588-d4f4d90cfe12', 'corn-chips', 'Corn Chips', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"tortilla chips",doritos}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c6d97f8a-acf5-4cf4-9abb-944bcfc9a346', 'a015c2d3-4ffe-43f3-b83e-b18be4353617', 'jars-and-canisters', 'Jars & Canisters', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{jar,canister}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c6e0e7fa-7399-4776-ab40-c72815e0ae0f', '9832f4fa-4fec-48bd-991d-529b62c034b2', 'hair-styling', 'Hair Styling', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"hair gel",hairspray,mousse,wax}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c75eb56f-e072-446a-a12d-08006961ae70', '5328257d-712b-48bd-8cea-ff800e8f3a40', 'hot-sauce', 'Hot Sauce', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"chilli sauce",tabasco}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c8964bc2-c682-49ef-8db1-d0944e91adaa', '29165967-abff-4ac9-af94-e59603292b34', 'grains-and-quinoa', 'Grains & Quinoa', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{quinoa,couscous,barley}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c8cbb352-7c5c-4e7b-930d-3f0999db9367', '44ad6eb3-e91e-4617-a9ad-4be19c0f5ed1', 'dresses-and-skirts', 'Dresses & Skirts', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{dress,skirt}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c985785d-da08-4932-9337-eed2085c9696', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'beans-peas-and-corn', 'Beans, Peas & Corn', 80, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{corn,peas,"green beans"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('c9f3d71e-ce0d-4eac-928e-c146256413fe', '5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', 'mens-pants-and-jeans', 'Men''s Pants & Jeans', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{chinos,jeans}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ca7f2b76-9498-4ea9-92b2-ff8f0d72a035', '236309ed-53b2-4c95-aea1-7cb132688af4', 'cream', 'Cream', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"thickened cream","pouring cream"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cb538c0a-cdae-4925-911b-3b9ef541157b', '6389acf8-c9e0-4b0a-87d8-ea0039bb98f4', 'extension-leads-and-power-boards', 'Extension Leads & Power Boards', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"power board","extension cord"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cc851fca-3b36-4d46-ae68-39c71a0cb4b5', 'cae432dc-6edd-4b9f-b067-3bdc02126a30', 'car-wash-and-wax', 'Car Wash & Wax', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"car wash",wax,polish}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cd6f9773-57bf-4f34-a8fc-d727d5e09008', 'f5f2d96f-3021-46cc-8056-b9cfd2103928', 'instant-coffee', 'Instant Coffee', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{instant}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ce586f4f-125c-40df-aafd-d29d5947fbff', '416dbdd7-d2da-4f84-a24a-f0ee567a0a92', 'specialty-bread', 'Specialty Bread', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{rye,ciabatta,"turkish bread",baguette}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cec56a62-ff1c-4714-9055-c4e66b5e7b03', '61a5a614-11c7-408f-8162-edfdf4d80166', 'long-life-milk', 'Long Life Milk', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"uht milk"}', 'ambient', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ced6fab6-af10-46d1-9be8-e17dc6e5e6dd', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'broccoli-and-cauliflower', 'Broccoli & Cauliflower', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{broccoli,cauliflower}', 'chilled', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cfbf8a51-6f61-473c-a9d8-87ee01cbee27', 'a251cf4d-0ed6-4858-8af7-d9a670e312c1', 'womens-activewear', 'Women''s Activewear', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{leggings,"sports bra"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d00c072a-d394-4339-91f9-86e1d0c0c373', '4f1d51a3-d74d-4bd4-90d5-03ac48ada3e4', 'fish-food', 'Fish Food', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"fish flakes"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d1c048f6-f349-4c49-9d0b-f07a22d2d1a2', '5d8a308b-7ea1-4c38-9c23-b679b0db5033', 'desk-organisers', 'Desk Organisers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"desk tidy"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d27cdb86-0741-441c-b856-53d49447fc65', '1a36b355-d5ad-4e1d-97ce-e243ade7fe55', 'living-room-furniture', 'Living Room Furniture', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sofa,"coffee table","tv unit"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d4ee567f-d1c2-453a-9bf4-b041805ecae0', 'bb8dffe1-43a9-4f66-b125-94989f978329', 'jam-and-marmalade', 'Jam & Marmalade', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{jam,marmalade,conserve}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d5043ccb-a16f-4ad6-81c6-a69c3f78de68', '44ad6eb3-e91e-4617-a9ad-4be19c0f5ed1', 'womens-underwear-and-socks', 'Women''s Underwear & Socks', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bra,knickers,socks}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d53887d3-c937-45fc-ad57-b8a7d16e7fea', '81dba3b6-3782-4d30-b283-6aac53a41932', 'pencils', 'Pencils', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pencil,"lead pencil"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d5a2f39f-06b7-410d-8e5f-eb35950b9b94', 'a015c2d3-4ffe-43f3-b83e-b18be4353617', 'lunch-boxes-and-drink-bottles', 'Lunch Boxes & Drink Bottles', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"lunch box","water bottle",bento}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d5b74238-470c-4d5c-8f7d-eed6cc0893cb', '15ff53bf-a2e2-4ebc-8f0b-fc9d5655f4af', 'shellfish-and-molluscs', 'Shellfish & Molluscs', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mussels,oysters,scallops,calamari,squid}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d5b80c26-3ae8-4f84-8e96-dd00c358f69d', '0b41bb0b-61ac-465a-8987-65544c5b8959', 'baking-paper', 'Baking Paper', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{parchment}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d61cecf7-90ba-44b1-a70a-acbc5bf2ac76', '351f34a2-2a8a-48bd-afc8-3d5bbfca3398', 'party-ice', 'Party Ice', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{ice,"bag of ice"}', 'frozen', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d6491f92-2cbe-4358-af46-299413fb648f', '287bae7b-1ae9-4f9d-a1ba-3f5550d269a8', 'dog-treats', 'Dog Treats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dog chews",bones}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d74fb4ee-c33b-488f-a321-7702a11fef33', '3e452d8b-0c34-4240-8fb2-d1e4d03340f7', 'kids-underwear-and-socks', 'Kids'' Underwear & Socks', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"kids socks"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d76447bb-144c-4f17-842b-48bc27d71328', '287bae7b-1ae9-4f9d-a1ba-3f5550d269a8', 'dog-health-and-grooming', 'Dog Health & Grooming', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dog shampoo","dog brush"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d7b2b906-f5f3-4777-bcb4-f78bfd39eadc', '14f2bf0f-98ac-4c98-a579-9c7ca528704d', 'digital-cameras', 'Digital Cameras', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{camera}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d80293ad-e5cc-4cd5-8099-618b791530bd', '12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', 'rose', 'Rosé', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{rose,"rose wine"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d8fa7139-7a12-4f9d-bf79-6c1efc772d9a', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'capsicum-chilli-and-eggplant', 'Capsicum, Chilli & Eggplant', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{capsicum,chilli,eggplant}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d9d1a189-6c7a-45f3-bdb9-d0ee5ce41ce6', '3197ca63-1484-4b15-8560-676d81193b4b', 'pads-and-liners', 'Pads & Liners', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sanitary pads",liners}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('da258392-6f87-47f6-ae06-a8cf07a17b9a', '387f17c4-dbd5-4940-a5cb-5b0797ed4306', 'cordial', 'Cordial', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{squash,syrup}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('db82430b-2247-4363-9f8b-173d0e257abf', '416dbdd7-d2da-4f84-a24a-f0ee567a0a92', 'white-bread', 'White Bread', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sandwich bread","white loaf"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dbc82cdc-4730-489e-8661-1559aad831b8', '0b41bb0b-61ac-465a-8987-65544c5b8959', 'bin-liners', 'Bin Liners', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"garbage bags","bin bags"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dc14e430-4557-4e5f-94e3-8458fa96c0f6', '5328257d-712b-48bd-8cea-ff800e8f3a40', 'mustard-and-relish', 'Mustard & Relish', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{mustard,relish,chutney,pickles}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dcd95890-f1f9-40e0-8e7c-e54879f1667c', 'b8283b5f-1648-4772-8f1a-bad59d6feb18', 'sweet-biscuits', 'Sweet Biscuits', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cookies,"tim tams",shortbread}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dcdf29fb-ec63-47a9-a33f-a8b33242bc3d', '50f671c9-f40d-47a0-a7b5-73cba00e3741', 'irons-and-garment-care', 'Irons & Garment Care', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{iron,steamer}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('de1f18ab-c5a3-4aff-988d-d520feccb68e', '5d8a308b-7ea1-4c38-9c23-b679b0db5033', 'tape-and-glue', 'Tape & Glue', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sticky tape","glue stick"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('de3db8c1-b3ed-400d-a709-aa00df4d2c80', 'ae971cbb-6c0e-4188-ac89-617c94bb0580', 'green-and-herbal-tea', 'Green & Herbal Tea', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"green tea",chamomile,"peppermint tea"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('de9df12d-76c1-476c-88ae-6d362e1a4c5b', 'cb19446d-0624-497b-a12d-49aa368006ab', 'baking-mixes', 'Baking Mixes', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cake mix","pancake mix","brownie mix"}', NULL, 'taxable', NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dea543f0-00b7-45f8-8c7c-adfdfa7f58d5', 'fd4e78d8-9ac1-4d23-a586-871f1812ccc3', 'sliced-chicken-and-turkey', 'Sliced Chicken & Turkey', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{turkey,"chicken slices"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('df3a179a-3713-404a-94ff-3b73fa882d9d', '78fbc638-c7b5-4aef-a7d8-ea871d69620a', 'probiotics', 'Probiotics', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"gut health"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('df6c82ab-a435-4de5-8b74-38d1832a5e3a', '2c10e65a-1261-4061-86a2-7f5b0fb2bd2e', 'snack-nuts', 'Snack Nuts', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"salted nuts","roasted nuts","trail mix"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('df743a11-85df-4b5e-92df-eff70ed2e8cf', '29165967-abff-4ac9-af94-e59603292b34', 'rice', 'Rice', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{basmati,"jasmine rice","brown rice"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('df87cbc7-a542-45f3-bd72-629cbfb99603', '7052173c-60ea-4967-964d-f0266bfbca5e', 'small-animal-food', 'Small Animal Food', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"rabbit food","guinea pig food"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('dfef332a-d93e-4d1b-950a-fb28fe3e80c1', 'd550df31-0b17-4da6-8bbc-3d0885fd3b6d', 'mints-and-gum', 'Mints & Gum', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"chewing gum",mints}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e160a8f0-3696-403d-ae81-4dfccea5b082', '73b9c05e-40e3-45ee-b59c-6515f06f4e82', 'moisturisers', 'Moisturisers', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{moisturiser,"face cream","night cream"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e17939df-3789-4039-8838-9ee3e7e13dda', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'citrus', 'Citrus', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'citrus', NULL, '{oranges,lemons,limes,mandarins}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e189cfc2-b566-4603-a8d5-7a79e4ea5b5c', '61a5a614-11c7-408f-8162-edfdf4d80166', 'full-cream-milk', 'Full Cream Milk', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"whole milk"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e19ef964-c578-4417-ad5a-7b3b0ef3b5d5', '287bae7b-1ae9-4f9d-a1ba-3f5550d269a8', 'dog-accessories', 'Dog Accessories', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e286af8e-7505-4f24-af32-569c8d7743f8', '61a5a614-11c7-408f-8162-edfdf4d80166', 'reduced-fat-and-skim-milk', 'Reduced Fat & Skim Milk', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"light milk","skim milk","lite milk"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e2cc939b-1aab-46f5-b196-2c9f061948bd', 'b6206435-09db-4de0-9d64-5919d300088d', 'notebooks-and-journals', 'Notebooks & Journals', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{notebook,journal,diary}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e2d63ba2-495f-45fe-9502-251c333eb296', 'c9c3052a-5524-45a6-acad-5c62475172a7', 'cases-and-screen-protectors', 'Cases & Screen Protectors', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"phone case","screen protector"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e360f900-9a20-4492-9fbd-55fee78e6943', 'fb0a146f-7297-4054-8f33-77ac3a5c2678', 'grapes', 'Grapes', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{grape}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e3bb092b-b510-4ffb-8580-ce0c1e8d69fe', 'c33693ba-3b54-433f-9de0-a4f59ec13b9e', 'lamb-mince-and-diced', 'Lamb Mince & Diced', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"lamb mince"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e3bdb4a5-bad8-4f05-8a8e-abf701f0fd68', 'ca80459d-7824-4eb8-a40a-ef7a3a7a4740', 'gift-sets', 'Gift Sets', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"gift set"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e4199cbe-adf2-47b8-bcdb-9ed8351bfaf4', '3197ca63-1484-4b15-8560-676d81193b4b', 'period-underwear', 'Period Underwear', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"period pants"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e45cb15d-c0a1-4223-8be1-6f1a93794cad', '73b9c05e-40e3-45ee-b59c-6515f06f4e82', 'serums-and-treatments', 'Serums & Treatments', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{serum,retinol,"vitamin c serum"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e4e98796-dc2f-4bdb-b6af-296795eb4960', '6039ac6d-6786-42e6-ac52-b73c511074de', 'hand-garden-tools', 'Hand Garden Tools', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{trowel,secateurs,pruners}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e4fe4664-5c18-4a71-b4ad-68aeaf6c14cf', '76466590-8075-4d4a-a8ab-16c6b028c712', 'sponges-and-cloths', 'Sponges & Cloths', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sponge,"microfibre cloth",scourer}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e5274cec-8668-4adb-9101-bf2f45c0cc51', '3f8e3985-1186-486c-9c3e-33c14298c4bf', 'blankets-and-throws', 'Blankets & Throws', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{blanket,throw}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e557f68e-36ce-430e-b1ac-8292a9fa9738', 'f4696a5d-28b7-4709-bb6c-a87fb0f61a81', 'seat-covers-and-mats', 'Seat Covers & Mats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"car mats","seat cover"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e6718604-d5e8-4c3b-9c53-bb5b68def5cc', '1945e880-a2ee-47be-bbe1-7c17baf150c0', 'stain-removers', 'Stain Removers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{napisan,"stain remover"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e734017e-13f1-4305-a005-732917ed1fc0', 'dbaf5f70-3d37-47e0-a216-2636645d09c5', 'wardrobe-organisers', 'Wardrobe Organisers', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{hangers,"shoe rack"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e735c658-041e-4a69-b702-1d9888eba7d9', 'bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'leafy-greens', 'Leafy Greens', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{spinach,kale,lettuce}', 'chilled', NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e76821e2-1c2a-4f51-a0a3-7c8db01ff84b', '61a5a614-11c7-408f-8162-edfdf4d80166', 'plant-based-milk', 'Plant-Based Milk', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"plant milk","milk alternative"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e78f23ba-e852-43a0-ad78-3c5504d18e4c', '5af6e2fa-cea2-428b-883e-279fa7ea91d9', 'sprouts-and-microgreens', 'Sprouts & Microgreens', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e7b5c143-d30f-4bb8-8941-cd20596b1c6c', 'cb19446d-0624-497b-a12d-49aa368006ab', 'baking-ingredients', 'Baking Ingredients', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baking powder",yeast,cocoa,"vanilla essence","chocolate chips"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e7fd1492-b95a-44dd-8ccc-dfcf1784af49', '709f39e5-0433-4781-9030-9670c42ec466', 'specialty-eggs', 'Specialty Eggs', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"duck eggs","quail eggs"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e87cef95-ee1c-48d6-8d77-cf130d474394', 'f4696a5d-28b7-4709-bb6c-a87fb0f61a81', 'phone-holders-and-car-chargers', 'Phone Holders & Car Chargers', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"car phone holder","car charger"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', '92978d0d-4795-4f0f-8bd2-e14cb426761d', 'cat-food', 'Cat Food', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cat food"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e9c5217a-3b1f-45e7-93c8-5d14638e2c65', '73b9c05e-40e3-45ee-b59c-6515f06f4e82', 'sun-care', 'Sun Care', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sunscreen,sunblock,spf}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('e9e59c27-1ec7-413f-babc-d4a0bfadb914', '845d993a-6c61-486e-a025-8f954d2ba5ee', 'whole-chicken', 'Whole Chicken', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"whole bird"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('eb1a8889-8e26-4855-aa66-4bc836bc6a08', '5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', 'mens-sleepwear', 'Men''s Sleepwear', 70, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{pyjamas}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ec229ece-cbfe-4a02-8ed5-4bfc115cf37d', '15731435-69db-4c7b-8469-299fc8e44940', 'block-cheese', 'Block Cheese', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{cheddar,"tasty cheese"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ed054715-14cc-4983-996d-4185d7183031', 'd8ee17f9-b6e4-46d2-9f23-f2cd55a70a3a', 'nappy-pants', 'Nappy Pants', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"training pants","pull ups"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ed326ff7-cd12-458b-9cdb-7f4a95921f65', '76466590-8075-4d4a-a8ab-16c6b028c712', 'buckets-and-brushes', 'Buckets & Brushes', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bucket,"scrubbing brush"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('edc022f5-95a6-4a1c-b2d7-29861eba8d43', '483d3f86-55e8-4177-aebc-ed35a4ed56c6', 'nails', 'Nails', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"nail polish","nail care"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ef515957-9cfa-4234-9324-1236a5d079ad', '5328257d-712b-48bd-8cea-ff800e8f3a40', 'cooking-sauces-and-pastes', 'Cooking Sauces & Pastes', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"curry paste","simmer sauce","stir fry sauce"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('efc27a16-228c-4ec4-bda9-2e021865c241', 'cf827953-6774-4b28-acfe-9a91cb03a231', 'watches', 'Watches', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', 'watch', NULL, '{watch}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f02c5e74-b0fe-4dc9-bf66-cca79d74c775', '44ad6eb3-e91e-4617-a9ad-4be19c0f5ed1', 'womens-jumpers-and-jackets', 'Women''s Jumpers & Jackets', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{jumper,cardigan,jacket,hoodie}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f03d52d3-0c96-41e6-8cce-8bb914c46fdf', '7e373f5d-55c4-402c-ae8d-605d94d3f642', 'slices-and-brownies', 'Slices & Brownies', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{brownie,slice}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f1210dc2-c9c4-42db-b67b-547b7ae30e63', '78fbc638-c7b5-4aef-a7d8-ea871d69620a', 'vitamin-c-and-immunity', 'Vitamin C & Immunity', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"vitamin c",zinc,immune}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f18f2789-fc15-4b20-be51-4d3ab7dbd8fa', 'cf827953-6774-4b28-acfe-9a91cb03a231', 'bags-and-wallets', 'Bags & Wallets', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{handbag,backpack,wallet}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f1aafe3d-f2a7-41eb-b0dc-4641c9deddc8', '5328257d-712b-48bd-8cea-ff800e8f3a40', 'pasta-sauce', 'Pasta Sauce', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"bolognese sauce",pesto,napoletana,passata,"tomato pasta sauce"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f24f1293-0c27-4936-bf7c-3ee34c54c5e9', 'b8d61770-799d-4d7d-9721-c79f3637293a', 'dairy-free-yoghurt', 'Dairy-Free Yoghurt', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"coconut yoghurt","vegan yoghurt"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f38e5043-10ca-4f88-a92a-aa179b0d43a2', 'f080cf1a-7237-4025-87f5-2297beae5d85', 'bakeware', 'Bakeware', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"baking tray","cake tin","muffin tray"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f40d1e17-7f78-4ac6-81c1-05b017ea1aee', '15d22293-d640-4a09-a6e5-21eb5132501a', 'tool-batteries-and-chargers', 'Tool Batteries & Chargers', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"18v battery","tool battery"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f464e5bc-b20e-4861-aff6-241867c5ecbb', '37e3f9b9-3d93-45d8-ab91-80a6b2322f6a', 'sleeping-bags-and-mats', 'Sleeping Bags & Mats', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sleeping bag","air mattress"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f4bf8768-68f7-4e4e-bbc1-58cd3621a5cd', '416dbdd7-d2da-4f84-a24a-f0ee567a0a92', 'sourdough', 'Sourdough', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sour dough"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f4e66591-dc1e-4886-a4d3-6d79c0b3bbb0', 'cb19446d-0624-497b-a12d-49aa368006ab', 'sugar-and-sweeteners', 'Sugar & Sweeteners', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{sugar,stevia,sweetener,"caster sugar"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f511579d-bf17-4f20-9947-4feb7c6871b3', 'f4696a5d-28b7-4709-bb6c-a87fb0f61a81', 'sunshades', 'Sunshades', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"windscreen sunshade"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f52bb681-e366-4d9c-a4bf-806ab9a76d41', '4709837e-ce56-4dbd-82b5-bca62bae6fed', 'bibs-and-dinnerware', 'Bibs & Dinnerware', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{bib,"baby bowl"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f5a6a300-fac2-438c-8ca1-5f345fcde7f6', '3197ca63-1484-4b15-8560-676d81193b4b', 'tampons', 'Tampons', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f7037bf6-648a-4a27-acea-09dc6b8363fd', 'b4637ce6-c3b9-4b3f-b8d9-171930cec8db', 'security-cameras', 'Security Cameras', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"doorbell camera",cctv}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f7241e6a-f4ed-4187-8823-1aa6d5e4d7fb', '9486cefa-99fc-4c46-ac61-8c4b9bb5518b', 'lighting', 'Lighting', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{lamp,"table lamp"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f74b3fd7-b7bc-4f8e-93bb-00a4ef3f4b34', 'de05ffa1-7a82-4bfc-bf7c-22207e6dcccf', 'kitchen-cleaners', 'Kitchen Cleaners', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{degreaser,"oven cleaner"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f8531d9c-e89c-4a6b-8211-cf2fdf1d7ee4', '29165967-abff-4ac9-af94-e59603292b34', 'noodles', 'Noodles', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"instant noodles","rice noodles",ramen,udon}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f870a8a0-4647-4b68-91b4-fafc120be8f6', '5ef90fee-01af-432a-974c-f38819aa7f0b', 'jigsaw-puzzles', 'Jigsaw Puzzles', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{jigsaw,puzzle}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f8be9f76-2afc-485e-8ec9-a31579fc5d3e', 'bb7632bc-3b36-4b99-9c4c-d2bac85161d1', 'pest-and-weed-control', 'Pest & Weed Control', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"weed killer","snail pellets"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f8e5311f-c28a-4776-83de-2b70180fc769', 'a13a9c9f-0d10-4e05-9e0e-312d8c53be77', 'screwdrivers-and-spanners', 'Screwdrivers & Spanners', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{screwdriver,spanner,wrench}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f9d1921d-ef88-4ea3-bfff-117bb7433deb', '5348f5aa-47b2-495e-82c3-00dc0ea4a3cb', 'mens-shorts', 'Men''s Shorts', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{shorts,boardshorts}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fa7e451b-5b92-4216-8226-7457dae6b6b1', '71a116bf-0ab0-40de-96a0-dd76e9a8d8fa', 'pork-roasts', 'Pork Roasts', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"pork belly","pork shoulder"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fbb4eadd-b24d-4650-b13a-3392da897dbe', '9832f4fa-4fec-48bd-991d-529b62c034b2', 'hair-accessories', 'Hair Accessories', 50, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"hair ties",brushes,combs,clips}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fc9abd5b-33e4-455c-8cd2-99a790930b58', '69fe7ad6-4458-45cc-ab98-5a94092130a1', 'canned-tomatoes', 'Canned Tomatoes', 60, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"diced tomatoes",passata,"tomato paste"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('fd09af3d-bfd2-4616-ba61-c7def11a5b90', 'b4637ce6-c3b9-4b3f-b8d9-171930cec8db', 'smart-plugs-and-hubs', 'Smart Plugs & Hubs', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"smart plug","google home",alexa}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0bb664c0-dfc3-4299-acb9-c3e2c55ec2e4', '603a7fdf-8d34-48c4-82e2-838badb5c627', 'blue-cheese', 'Blue Cheese', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{gorgonzola}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('0c2ecae0-8608-471f-8af1-6d22a1c1bd55', '82d47766-b307-48b7-a85c-a4c6c6388af1', 'puppy-food', 'Puppy Food', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{puppy}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('12c8602f-a72e-4779-b856-7d7f127aa255', 'e76821e2-1c2a-4f51-a0a3-7c8db01ff84b', 'other-plant-milks', 'Other Plant Milks', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"coconut milk drink","rice milk"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('1b7ee24c-90ed-452d-9b43-6388d118c5bf', '2d50f1e9-367e-4568-b729-5cfb3f219052', 'webcams-and-headsets', 'Webcams & Headsets', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{webcam,headset}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('29dbd241-d6c6-41ef-819a-f958c41f1aa0', '603a7fdf-8d34-48c4-82e2-838badb5c627', 'brie-and-camembert', 'Brie & Camembert', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{brie,camembert}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('36f7788c-0777-417e-ae61-ea129e524674', '2d50f1e9-367e-4568-b729-5cfb3f219052', 'storage-and-memory', 'Storage & Memory', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3f045281-0841-4c86-ba2a-dc8e43930e51', 'e19ef964-c578-4417-ad5a-7b3b0ef3b5d5', 'dog-bowls-and-feeders', 'Dog Bowls & Feeders', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dog bowl"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('4987ed19-b26c-4f98-8fcf-02825e0f680e', '0dbf0bf3-6e3e-4707-ac9b-2f3ce01c2abd', 'antiseptics-and-wound-care', 'Antiseptics & Wound Care', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{antiseptic,betadine}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('506df47f-0c2d-4e9f-9a66-7098f265737b', 'e76821e2-1c2a-4f51-a0a3-7c8db01ff84b', 'soy-milk', 'Soy Milk', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{soy}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('57652041-d54b-4a96-84a6-bae7ccfa2751', 'e19ef964-c578-4417-ad5a-7b3b0ef3b5d5', 'dog-beds-and-crates', 'Dog Beds & Crates', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"dog bed",crate}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('66235223-3bb9-497e-a6a1-52207338855b', '82d47766-b307-48b7-a85c-a4c6c6388af1', 'wet-dog-food', 'Wet Dog Food', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"canned dog food","dog rolls"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('763c2e37-960e-42ff-9c6c-83a444e8c359', '603a7fdf-8d34-48c4-82e2-838badb5c627', 'feta-and-haloumi', 'Feta & Haloumi', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{feta,haloumi,halloumi}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('7e695353-f4f3-496d-996d-5c51148e72de', '677d3fe1-6189-4db1-8a4c-28eb206d28d9', 'electric-toothbrushes', 'Electric Toothbrushes', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"electric toothbrush",oral-b}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('99b18514-1b3c-495c-8971-deb16203387d', '2d50f1e9-367e-4568-b729-5cfb3f219052', 'laptop-bags-and-sleeves', 'Laptop Bags & Sleeves', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"laptop bag"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('ae49af14-da3b-4840-a3bd-f553d67a2413', 'e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', 'kitten-food', 'Kitten Food', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{kitten}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b185bb45-abe1-4d4d-899f-c29517917c7c', '0dbf0bf3-6e3e-4707-ac9b-2f3ce01c2abd', 'bandages-and-plasters', 'Bandages & Plasters', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{band-aid,plasters,bandaids}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b187e0e5-9991-4f9b-bd9a-b6c958c08c77', 'e19ef964-c578-4417-ad5a-7b3b0ef3b5d5', 'collars-and-leads', 'Collars & Leads', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{leash,collar,harness}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b5d348cb-1ab7-4d7c-b190-933d2ab62f5a', '603a7fdf-8d34-48c4-82e2-838badb5c627', 'parmesan-and-hard-cheese', 'Parmesan & Hard Cheese', 40, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{parmesan,pecorino}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('b82a6230-3f5b-4da6-b325-546331c32523', 'e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', 'dry-cat-food', 'Dry Cat Food', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cat biscuits"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('bce5a8f2-d414-44f0-8647-221fdd19c368', 'e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', 'wet-cat-food', 'Wet Cat Food', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"cat pouches","canned cat food"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('d1ac250f-5748-46f6-9495-6aaa980b229d', 'e76821e2-1c2a-4f51-a0a3-7c8db01ff84b', 'oat-milk', 'Oat Milk', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{oat}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('edf628ba-9253-41a4-999f-68163072480b', '677d3fe1-6189-4db1-8a4c-28eb206d28d9', 'manual-toothbrushes', 'Manual Toothbrushes', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f134e73f-a74f-4663-9dc8-1e03344ce39b', 'e76821e2-1c2a-4f51-a0a3-7c8db01ff84b', 'almond-milk', 'Almond Milk', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{almond}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('f1cdcdec-55ae-4870-baa4-b2ea9d2290d7', '82d47766-b307-48b7-a85c-a4c6c6388af1', 'dry-dog-food', 'Dry Dog Food', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{kibble,"dog biscuits"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('3def08e0-91fd-4e46-9be6-f702f2828c98', '36f7788c-0777-417e-ae61-ea129e524674', 'external-drives', 'External Drives', 30, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"external hard drive",ssd}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('49316399-9ae4-4ab1-a32e-af8a6d65f7db', '36f7788c-0777-417e-ae61-ea129e524674', 'memory-cards', 'Memory Cards', 20, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"sd card","micro sd"}', NULL, NULL, NULL);
INSERT INTO public.category (id, parent_id, key, name, "position", status, created_at, updated_at, icon, image_key, synonyms, default_storage, default_gst_status, default_age_restricted) VALUES ('cf26d1c9-6fc4-4e84-8373-7d10769abc2c', '36f7788c-0777-417e-ae61-ea129e524674', 'usb-drives', 'USB Drives', 10, 'active', '2026-12-19 12:25:30.334345+00', '2026-12-19 12:25:30.334345+00', NULL, NULL, '{"usb stick","thumb drive","flash drive"}', NULL, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('46639ab1-03b7-41bf-9152-5a4c48acbd7f', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bfbb69a-3c63-432c-9a63-83336087be6d', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('965593c2-2b7a-4620-8050-8966f73b1a35', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('192b32ff-c652-4d09-a251-bdcb03c0d6ae', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f92e807e-59a0-4cab-a550-cda3de2610be', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4635c341-a284-4200-b558-22b2d2925291', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f8080386-e82f-4fd7-94cf-989daae46750', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('31d06abf-7726-4434-a22d-98d0e59932ff', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b384a159-c8e7-46e9-bbab-eaaef3cb382a', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('678d06fa-c563-46fd-9c14-00e325edb383', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5b756c67-bf1a-4f8a-9551-c22a5d73e64d', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('c70ccb07-84a9-40f2-a078-7db25c9f0ae6', '06cd3ca5-29dd-4358-9699-17b6cb4d866d', 'optional', false, 'Product details', 99);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('fb0a146f-7297-4054-8f33-77ac3a5c2678', '2b758020-a57e-4291-9cae-4d1e2bca4538', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('fb0a146f-7297-4054-8f33-77ac3a5c2678', 'c3106df4-35f1-485a-98e6-ca97de041b8d', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('fb0a146f-7297-4054-8f33-77ac3a5c2678', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('bff4bec5-3cf4-4529-a8d5-10f29b2a1236', '2b758020-a57e-4291-9cae-4d1e2bca4538', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('bff4bec5-3cf4-4529-a8d5-10f29b2a1236', 'c3106df4-35f1-485a-98e6-ca97de041b8d', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('bff4bec5-3cf4-4529-a8d5-10f29b2a1236', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', 'b25347a2-fea6-4b04-a561-4063741b44b3', 'recommended', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', '43096b08-557a-484f-b0cf-e75c9b31524e', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', 'b79d09dd-0a77-4446-baaf-f0672e97c15f', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('15ff53bf-a2e2-4ebc-8f0b-fc9d5655f4af', 'b25347a2-fea6-4b04-a561-4063741b44b3', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e63b64a9-1066-462b-8b4a-374439c8cb4d', 'c58b1c3f-3cc1-49a8-a18f-015c700b26df', 'optional', false, 'Product details', 60);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b5eb0fee-cf1f-4eed-b028-dd031a4d041b', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('61a5a614-11c7-408f-8162-edfdf4d80166', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'recommended', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('61a5a614-11c7-408f-8162-edfdf4d80166', '01a51d2b-b409-4a6f-99ad-c3fca6839988', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e76821e2-1c2a-4f51-a0a3-7c8db01ff84b', '01a51d2b-b409-4a6f-99ad-c3fca6839988', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e76821e2-1c2a-4f51-a0a3-7c8db01ff84b', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('15731435-69db-4c7b-8469-299fc8e44940', '01a51d2b-b409-4a6f-99ad-c3fca6839988', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b8d61770-799d-4d7d-9721-c79f3637293a', '2b23cb21-a0d2-4df5-8555-d29a8deeb673', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('709f39e5-0433-4781-9030-9670c42ec466', '43096b08-557a-484f-b0cf-e75c9b31524e', 'recommended', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2c179653-b496-493a-bcf9-0c3d83222397', 'c58b1c3f-3cc1-49a8-a18f-015c700b26df', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dd9d25a6-dbb1-4d4a-be36-f2073ce4d656', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5328257d-712b-48bd-8cea-ff800e8f3a40', 'cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('688501a1-7e3e-48cf-9f1f-300df2067ec2', 'cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5528b705-b109-45a4-84d0-e746f4448440', 'c58b1c3f-3cc1-49a8-a18f-015c700b26df', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f3e49362-4dce-4a9e-9c84-e497137adfe8', '17d446ca-748c-45a5-9739-8b95eebd0835', 'recommended', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1abf72e7-ba91-436d-92bd-de01226f638e', '1ed024e6-43a5-4f3d-981e-e6760985defc', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f5f2d96f-3021-46cc-8056-b9cfd2103928', 'fd35283f-2e39-4d0e-a2e8-c9a4d55986ad', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', 'cd3e4999-a575-4e60-bdef-68bd484aa1b0', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be2678f6-5832-4121-b3f9-842838027b3c', 'c58b1c3f-3cc1-49a8-a18f-015c700b26df', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bfbb69a-3c63-432c-9a63-83336087be6d', '88b8b214-6f0f-4f8d-bc0b-046d2c7a3170', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bfbb69a-3c63-432c-9a63-83336087be6d', 'cb138713-2388-418c-a5b9-afbe23f555a5', 'recommended', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bfbb69a-3c63-432c-9a63-83336087be6d', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'recommended', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bfbb69a-3c63-432c-9a63-83336087be6d', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'recommended', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bfbb69a-3c63-432c-9a63-83336087be6d', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', '4a62c0ef-02ed-45a5-a35f-581c64a8b13b', 'recommended', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', 'bde7df79-20cc-4d41-8720-0b1cdea6a32c', 'optional', false, 'Product details', 60);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('12ad5b38-1213-4f14-8bbd-3f2d7adef5ea', '47470ec7-6922-4a59-b03e-a483e790857a', 'optional', false, 'Product details', 70);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('8a9124ea-99b7-4bb0-89cd-db8a30da6452', '36db3b5e-f894-4a7c-9b13-36e7971c7e11', 'recommended', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '3cbe12a3-5315-45e5-8416-e5cf2cbbbb93', 'recommended', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', 'a661d4dd-73db-46a4-9008-e9bc23a4ecce', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '3ce9d21e-f47d-47b2-ac04-8e6a338710ad', 'recommended', false, 'Use & safety', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'recommended', false, 'Use & safety', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '1c529f81-8f23-40c3-8793-80640bafd01e', 'optional', false, 'Use & safety', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'optional', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'optional', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', 'b0f18212-9eab-4853-9c5a-b13268c3ac31', 'optional', false, 'Ingredients & allergens', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f29dacfb-cf14-4c42-b468-1db527363b70', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('78fbc638-c7b5-4aef-a7d8-ea871d69620a', '1c529f81-8f23-40c3-8793-80640bafd01e', 'recommended', false, 'Use & safety', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6ab152af-b030-4b1f-8033-2a277a0eb097', '1c529f81-8f23-40c3-8793-80640bafd01e', 'required', false, 'Use & safety', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6ab152af-b030-4b1f-8033-2a277a0eb097', '7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'required', false, 'Use & safety', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6ab152af-b030-4b1f-8033-2a277a0eb097', '17d446ca-748c-45a5-9739-8b95eebd0835', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('8293d007-57e9-4b1d-bb42-e9ce68982de3', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('8293d007-57e9-4b1d-bb42-e9ce68982de3', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', '7bfc8265-8170-4fc9-ada0-dabf86cc69a5', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', 'a7633ed0-adc0-46b0-9cb3-539cb458cfc2', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', '3ce9d21e-f47d-47b2-ac04-8e6a338710ad', 'optional', false, 'Use & safety', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f79a3dca-671f-4841-b447-8f32fabefe91', '7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'optional', false, 'Use & safety', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('73b9c05e-40e3-45ee-b59c-6515f06f4e82', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'recommended', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e9c5217a-3b1f-45e7-93c8-5d14638e2c65', 'b7bc256b-4bb2-4fba-aab2-98f9eca09ac2', 'required', false, 'Product details', 4);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9efe8435-4ec0-4065-bbd7-5ffd34d74cf4', '29a60a8b-5950-41f8-9710-fa83b7fd2465', 'optional', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9832f4fa-4fec-48bd-991d-529b62c034b2', '8f897ec4-a427-4690-ac9b-564d5c1e4a5a', 'recommended', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('483d3f86-55e8-4177-aebc-ed35a4ed56c6', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('483d3f86-55e8-4177-aebc-ed35a4ed56c6', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('677d3fe1-6189-4db1-8a4c-28eb206d28d9', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('677d3fe1-6189-4db1-8a4c-28eb206d28d9', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 60);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('3197ca63-1484-4b15-8560-676d81193b4b', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'recommended', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('965593c2-2b7a-4620-8050-8966f73b1a35', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', 'recommended', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('965593c2-2b7a-4620-8050-8966f73b1a35', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d8ee17f9-b6e4-46d2-9f23-f2cd55a70a3a', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'recommended', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('8437fd9b-ed1c-4b57-af71-7bbe6bab04f3', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'required', false, 'Size & fit', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('ed054715-14cc-4983-996d-4185d7183031', 'db00e4cc-04b2-42a9-b6e6-2bdac9a089ab', 'required', false, 'Size & fit', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d8ee17f9-b6e4-46d2-9f23-f2cd55a70a3a', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'required', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', '0ec312d9-05c6-4b75-b0c0-e03e0fa0cd0a', 'recommended', false, 'Nutrition', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', 'b5cabfe4-b8d8-45f4-bf9d-995259d15106', 'required', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('48be3099-3c73-4024-9f25-5979fb4b419c', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6f5030d2-9fbc-4e01-8256-2690a1efb764', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', 'required', false, 'Size & fit', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6f5030d2-9fbc-4e01-8256-2690a1efb764', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('7a25b8d6-4aa3-4c81-a0f0-00f2dcaeb104', '580fefe6-6bd8-4496-a6d7-215720f9d84e', 'optional', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('7a25b8d6-4aa3-4c81-a0f0-00f2dcaeb104', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('192b32ff-c652-4d09-a251-bdcb03c0d6ae', '847ed9b7-3bf6-420d-b73e-beed1b303c5e', 'required', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('192b32ff-c652-4d09-a251-bdcb03c0d6ae', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('82d47766-b307-48b7-a85c-a4c6c6388af1', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('82d47766-b307-48b7-a85c-a4c6c6388af1', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('82d47766-b307-48b7-a85c-a4c6c6388af1', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d6491f92-2cbe-4358-af46-299413fb648f', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d6491f92-2cbe-4358-af46-299413fb648f', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d6491f92-2cbe-4358-af46-299413fb648f', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('c0bf10cd-d8c5-4e06-9164-2b0cc2dd34ca', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('c0bf10cd-d8c5-4e06-9164-2b0cc2dd34ca', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('c0bf10cd-d8c5-4e06-9164-2b0cc2dd34ca', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('077282df-72c5-4818-b9c9-6c8a09d041b9', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('077282df-72c5-4818-b9c9-6c8a09d041b9', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('077282df-72c5-4818-b9c9-6c8a09d041b9', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d00c072a-d394-4339-91f9-86e1d0c0c373', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d00c072a-d394-4339-91f9-86e1d0c0c373', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('d00c072a-d394-4339-91f9-86e1d0c0c373', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('df87cbc7-a542-45f3-bd72-629cbfb99603', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'recommended', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('df87cbc7-a542-45f3-bd72-629cbfb99603', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('df87cbc7-a542-45f3-bd72-629cbfb99603', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('82d47766-b307-48b7-a85c-a4c6c6388af1', 'beed8d80-ef23-4a43-a4fc-fb404b3ef0db', 'recommended', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e986c404-5ddf-4cc3-ab92-47c5c6f16d2a', 'beed8d80-ef23-4a43-a4fc-fb404b3ef0db', 'recommended', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('287bae7b-1ae9-4f9d-a1ba-3f5550d269a8', '79d4ac7a-4522-4f41-98ff-2e63f56195f3', 'optional', false, 'Product details', 25);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', '53485256-da5b-4c89-86f1-630df5639212', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', '3ce9d21e-f47d-47b2-ac04-8e6a338710ad', 'optional', false, 'Use & safety', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('94ef8270-0ffb-49a2-a8cc-fde2f2a484f2', '7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'optional', false, 'Use & safety', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bc7769c-df82-4b31-bdac-c6f00dbc5960', '25240360-3403-4890-b923-17f34a2265a4', 'recommended', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('16ee75d6-43a7-48bd-acdf-5f56529a4a9f', '79b7a90f-32d0-4d3c-b218-6f0ab764e4dd', 'recommended', false, 'Product details', 6);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('95facb19-d878-4c2b-9cd0-209194acdfa2', '79b7a90f-32d0-4d3c-b218-6f0ab764e4dd', 'optional', false, 'Product details', 6);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9bc7769c-df82-4b31-bdac-c6f00dbc5960', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9d60f437-5909-417e-bd1f-2af9b192d2a4', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9d60f437-5909-417e-bd1f-2af9b192d2a4', '77179c91-1108-4f5b-b770-d596a2b4d58a', 'optional', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('9d60f437-5909-417e-bd1f-2af9b192d2a4', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f92e807e-59a0-4cab-a550-cda3de2610be', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'recommended', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f92e807e-59a0-4cab-a550-cda3de2610be', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f92e807e-59a0-4cab-a550-cda3de2610be', '70566f53-f18f-4503-8947-8174fff2f1e2', 'optional', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f92e807e-59a0-4cab-a550-cda3de2610be', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'optional', false, 'Specifications', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f080cf1a-7237-4025-87f5-2297beae5d85', 'fc620bb1-0a8b-46e1-89a7-14e4a1e09416', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f080cf1a-7237-4025-87f5-2297beae5d85', '8fdefc05-5dd4-496f-af92-e07eb7b13c60', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f080cf1a-7237-4025-87f5-2297beae5d85', '20d41fcd-f60a-4422-a572-fda7fe43ce80', 'recommended', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('95331eab-9618-461c-9ab1-69d5ee5151cc', '96e02ac2-abd4-4906-b7f4-5641feb19b43', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('a015c2d3-4ffe-43f3-b83e-b18be4353617', '96e02ac2-abd4-4906-b7f4-5641feb19b43', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('a015c2d3-4ffe-43f3-b83e-b18be4353617', 'fc620bb1-0a8b-46e1-89a7-14e4a1e09416', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('a015c2d3-4ffe-43f3-b83e-b18be4353617', '186d3c3c-6832-464b-bbd2-3daae9fe5d54', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b30f819f-360c-45a3-aa24-8d69703e9acf', 'fc620bb1-0a8b-46e1-89a7-14e4a1e09416', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b30f819f-360c-45a3-aa24-8d69703e9acf', '186d3c3c-6832-464b-bbd2-3daae9fe5d54', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b30f819f-360c-45a3-aa24-8d69703e9acf', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'optional', false, 'Product details', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('fe68e527-0d69-4adb-b73a-1e33395896fe', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('fe68e527-0d69-4adb-b73a-1e33395896fe', '96e02ac2-abd4-4906-b7f4-5641feb19b43', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('fe68e527-0d69-4adb-b73a-1e33395896fe', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'recommended', false, 'Specifications', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('50f671c9-f40d-47a0-a7b5-73cba00e3741', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('50f671c9-f40d-47a0-a7b5-73cba00e3741', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'optional', false, 'Specifications', 25);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('50f671c9-f40d-47a0-a7b5-73cba00e3741', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('50f671c9-f40d-47a0-a7b5-73cba00e3741', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'recommended', false, 'Specifications', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('3f8e3985-1186-486c-9c3e-33c14298c4bf', '6cbf58e6-012f-4446-b725-de87463ccfc1', 'required', false, 'Size & fit', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('98227067-5e8c-4656-a0df-ed311a1a39a7', '0777b51b-a8aa-40d2-b588-8b289dbdc023', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('3f8c2388-0882-460d-8309-c49636548cef', '6cbf58e6-012f-4446-b725-de87463ccfc1', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e5274cec-8668-4adb-9101-bf2f45c0cc51', '6cbf58e6-012f-4446-b725-de87463ccfc1', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1a36b355-d5ad-4e1d-97ce-e243ade7fe55', '094071c6-7c40-4ba7-84bc-4d83a6456c8b', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1a36b355-d5ad-4e1d-97ce-e243ade7fe55', '580fefe6-6bd8-4496-a6d7-215720f9d84e', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1a36b355-d5ad-4e1d-97ce-e243ade7fe55', '70566f53-f18f-4503-8947-8174fff2f1e2', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4635c341-a284-4200-b558-22b2d2925291', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4635c341-a284-4200-b558-22b2d2925291', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'recommended', false, 'Specifications', 90);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4635c341-a284-4200-b558-22b2d2925291', 'eccfb831-f2b8-4098-a7c8-5bda325f2f04', 'optional', false, 'Specifications', 80);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4635c341-a284-4200-b558-22b2d2925291', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'optional', false, 'Specifications', 70);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4d4901f8-b2b0-45e9-8b37-6b8eec86ffce', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4d4901f8-b2b0-45e9-8b37-6b8eec86ffce', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('574288f9-f194-4c09-9a32-222566286a95', '7cf5bd4e-06ef-4550-81bb-517f8ee4a384', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('574288f9-f194-4c09-9a32-222566286a95', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('574288f9-f194-4c09-9a32-222566286a95', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('62d59469-e6d6-43fe-a317-26cabe20b687', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('62d59469-e6d6-43fe-a317-26cabe20b687', 'f888511c-8e9f-460b-9a28-fb540606400a', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('62d59469-e6d6-43fe-a317-26cabe20b687', '7cf5bd4e-06ef-4550-81bb-517f8ee4a384', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('0d15b8fa-f746-4a6e-9845-747069f0766a', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', 'recommended', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('0d15b8fa-f746-4a6e-9845-747069f0766a', 'f888511c-8e9f-460b-9a28-fb540606400a', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2d50f1e9-367e-4568-b729-5cfb3f219052', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2d50f1e9-367e-4568-b729-5cfb3f219052', 'f888511c-8e9f-460b-9a28-fb540606400a', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('36f7788c-0777-417e-ae61-ea129e524674', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('36f7788c-0777-417e-ae61-ea129e524674', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('50e505b4-0e1f-4631-aa2c-0338e604b285', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('50e505b4-0e1f-4631-aa2c-0338e604b285', 'f888511c-8e9f-460b-9a28-fb540606400a', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('50e505b4-0e1f-4631-aa2c-0338e604b285', '1e0d7c46-2f05-47cf-be7f-ed509336d972', 'recommended', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('163e5a9b-09d6-4742-b3d0-75994da1d782', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('163e5a9b-09d6-4742-b3d0-75994da1d782', 'f888511c-8e9f-460b-9a28-fb540606400a', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('163e5a9b-09d6-4742-b3d0-75994da1d782', 'fd6aa866-651b-4365-82ad-d1226a1d4d7b', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('98bb24c4-b6b3-4ebe-96b0-d27f77153fee', 'f888511c-8e9f-460b-9a28-fb540606400a', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('98bb24c4-b6b3-4ebe-96b0-d27f77153fee', 'fd6aa866-651b-4365-82ad-d1226a1d4d7b', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('98bb24c4-b6b3-4ebe-96b0-d27f77153fee', '46f48cfd-b86e-4cf5-9250-4fd4e2449b01', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('181ed8c5-46c4-4008-ac20-f9acfacb395f', '1e0d7c46-2f05-47cf-be7f-ed509336d972', 'optional', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('181ed8c5-46c4-4008-ac20-f9acfacb395f', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dfb9df14-68ab-4f46-adc1-95ed656ad784', '1e0d7c46-2f05-47cf-be7f-ed509336d972', 'recommended', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('dfb9df14-68ab-4f46-adc1-95ed656ad784', '140a8265-da8d-4d04-af01-4373e54184af', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('999d222c-4f54-4830-bba2-258bf5212f8f', '968460cd-76b5-4edd-b957-ecd85be146ea', 'recommended', false, 'Specifications', 15);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('999d222c-4f54-4830-bba2-258bf5212f8f', 'c0428eff-2f1d-4b1e-9c1d-111f595e7bee', 'optional', false, 'Specifications', 25);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1893d738-ac19-470e-b360-245bc9c1c9de', '140a8265-da8d-4d04-af01-4373e54184af', 'recommended', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1893d738-ac19-470e-b360-245bc9c1c9de', 'f888511c-8e9f-460b-9a28-fb540606400a', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('1ec1fd65-6500-4fe6-956f-c27e1f346425', '9516d110-bb56-44de-9c56-ef12a6d22c34', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('ab8768b4-a54a-491a-ae8f-00c98063fa03', 'c9d122ae-4161-4c1f-9825-1f5cbaa0fd12', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('14f2bf0f-98ac-4c98-a579-9c7ca528704d', '140a8265-da8d-4d04-af01-4373e54184af', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b4637ce6-c3b9-4b3f-b8d9-171930cec8db', '1e0d7c46-2f05-47cf-be7f-ed509336d972', 'optional', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f8080386-e82f-4fd7-94cf-989daae46750', '96ebcc89-82f2-4683-a835-c5d4b20b2e9d', 'required', false, 'Use & safety', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f8080386-e82f-4fd7-94cf-989daae46750', '12099ed7-f94e-48bf-9976-73f6e06d95c6', 'optional', false, 'Use & safety', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f8080386-e82f-4fd7-94cf-989daae46750', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f8080386-e82f-4fd7-94cf-989daae46750', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f8080386-e82f-4fd7-94cf-989daae46750', '7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'optional', false, 'Use & safety', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('3365942f-8075-4b88-8a56-897e57b623e1', 'e3d9268e-cf0c-49ed-953f-5d951b5ec64a', 'recommended', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5ef90fee-01af-432a-974c-f38819aa7f0b', '7bfacdc1-4205-4d36-b28a-3dd9b42a442b', 'recommended', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f870a8a0-4647-4b68-91b4-fafc120be8f6', 'e3d9268e-cf0c-49ed-953f-5d951b5ec64a', 'required', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f870a8a0-4647-4b68-91b4-fafc120be8f6', '7bfacdc1-4205-4d36-b28a-3dd9b42a442b', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', '5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'recommended', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', '7571f1aa-fa57-4faf-a896-1457187cf077', 'recommended', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'recommended', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6f0ca6b1-011f-4ed3-a0ad-1e041567e8bd', 'eaabb907-c663-48ad-b934-e9ad3005c543', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('3e452d8b-0c34-4240-8fb2-d1e4d03340f7', 'a6e3e2bb-2ade-49b8-8694-164bddfb19db', 'required', false, 'Size & fit', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4afed016-0c9d-42e1-8153-2fffd918e7ac', 'd6860b2a-8232-4b83-838d-056d7eb96fba', 'required', false, 'Size & fit', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', '70566f53-f18f-4503-8947-8174fff2f1e2', 'optional', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('42fdbba1-cd1a-4647-bf06-5c21aeb4eab4', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'optional', false, 'Specifications', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('cbe56852-6afe-47fe-9b75-cbdb6d7a6182', '5522c0fb-2f0b-46e0-8e9a-ee3945f05cec', 'recommended', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('cbe56852-6afe-47fe-9b75-cbdb6d7a6182', '8f736bbc-8745-439c-a7b9-03dcf68d29e0', 'recommended', false, 'Product details', 6);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('cbe56852-6afe-47fe-9b75-cbdb6d7a6182', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('cbe56852-6afe-47fe-9b75-cbdb6d7a6182', '16ba70ba-5478-4d69-9bdc-f69a148970bb', NULL, true, NULL, NULL);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('bb7632bc-3b36-4b99-9c4c-d2bac85161d1', '7678b7b4-9493-4dbe-9857-c56267e48e65', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('bb7632bc-3b36-4b99-9c4c-d2bac85161d1', '3ce9d21e-f47d-47b2-ac04-8e6a338710ad', 'recommended', false, 'Use & safety', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('bb7632bc-3b36-4b99-9c4c-d2bac85161d1', '7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'recommended', false, 'Use & safety', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('bb7632bc-3b36-4b99-9c4c-d2bac85161d1', '2f36e5ca-4d8d-4d9b-bfff-46d1e2dace6d', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6039ac6d-6786-42e6-ac52-b73c511074de', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6039ac6d-6786-42e6-ac52-b73c511074de', '77179c91-1108-4f5b-b770-d596a2b4d58a', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('64e3c037-39b6-46ba-a2f2-6130c7131207', '8f736bbc-8745-439c-a7b9-03dcf68d29e0', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('64e3c037-39b6-46ba-a2f2-6130c7131207', '094071c6-7c40-4ba7-84bc-4d83a6456c8b', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('37e3f9b9-3d93-45d8-ab91-80a6b2322f6a', '96e02ac2-abd4-4906-b7f4-5641feb19b43', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('37e3f9b9-3d93-45d8-ab91-80a6b2322f6a', '4f998a20-f2ea-45f7-b699-c1aa47f2d02e', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('31d06abf-7726-4434-a22d-98d0e59932ff', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'recommended', false, 'Specifications', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('31d06abf-7726-4434-a22d-98d0e59932ff', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('31d06abf-7726-4434-a22d-98d0e59932ff', '70566f53-f18f-4503-8947-8174fff2f1e2', 'optional', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('15d22293-d640-4a09-a6e5-21eb5132501a', 'a7681999-0b4a-48c9-95d3-088400b52ab4', 'required', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('15d22293-d640-4a09-a6e5-21eb5132501a', '77179c91-1108-4f5b-b770-d596a2b4d58a', 'recommended', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('15d22293-d640-4a09-a6e5-21eb5132501a', 'eccfb831-f2b8-4098-a7c8-5bda325f2f04', 'recommended', false, 'Specifications', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('15d22293-d640-4a09-a6e5-21eb5132501a', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'optional', false, 'Specifications', 35);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('249fdb21-3878-41ac-91d4-53ad51b009ef', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'recommended', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('a04eed81-bdb5-43fa-bbad-c9f28a308d68', '514e3b6a-373f-4d51-ab44-b06ae747fee6', 'recommended', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f91a8efd-9969-46ab-9449-cdd56850df7d', '7678b7b4-9493-4dbe-9857-c56267e48e65', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('f91a8efd-9969-46ab-9449-cdd56850df7d', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 15);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e70bf655-9a1e-4897-83a9-ceb83e08ef14', '580fefe6-6bd8-4496-a6d7-215720f9d84e', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('cb37849f-9004-4cc9-b350-259ca8f0b487', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'recommended', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6389acf8-c9e0-4b0a-87d8-ea0039bb98f4', '1259829a-8a14-43cb-a05a-3096b6eeec78', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b384a159-c8e7-46e9-bbab-eaaef3cb382a', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b384a159-c8e7-46e9-bbab-eaaef3cb382a', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('32163fbb-a6ec-4fbc-bd82-64956dc83bd9', '31be5999-758e-4e68-a141-60a0323b4149', 'recommended', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('6e6a4e4e-0ee6-43c8-8560-4358619cc3cc', '31be5999-758e-4e68-a141-60a0323b4149', 'optional', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b6206435-09db-4de0-9d64-5919d300088d', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'recommended', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b6206435-09db-4de0-9d64-5919d300088d', '5a13add1-ebba-4efd-8615-a5cc092e63d9', 'optional', false, 'Product details', 6);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('e2cc939b-1aab-46f5-b196-2c9f061948bd', 'fc0e873a-abba-4bb2-be5a-731ef504f2c9', 'recommended', false, 'Product details', 7);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('23a2779b-17b2-49c7-8201-585ee480ace8', 'fc0e873a-abba-4bb2-be5a-731ef504f2c9', 'optional', false, 'Product details', 7);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('23a2779b-17b2-49c7-8201-585ee480ace8', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'optional', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('eaf87f0f-a244-43ef-8cc4-8aaae4737cf4', 'd6bb086f-25b4-46bf-b773-d09eac5f88c4', 'optional', false, 'Product details', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b96f7802-eede-4e6f-b58b-8c1d75f04e7c', '094071c6-7c40-4ba7-84bc-4d83a6456c8b', 'recommended', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b96f7802-eede-4e6f-b58b-8c1d75f04e7c', '70566f53-f18f-4503-8947-8174fff2f1e2', 'recommended', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('b96f7802-eede-4e6f-b58b-8c1d75f04e7c', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('678d06fa-c563-46fd-9c14-00e325edb383', '5aa332f9-2d99-40e9-bca6-4ad73a146f57', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('678d06fa-c563-46fd-9c14-00e325edb383', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('678d06fa-c563-46fd-9c14-00e325edb383', '8fb2a65f-d96e-424c-a134-7a41a5f9cd26', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('4249e05d-8a38-49e0-be25-e3b95a54346e', 'd6860b2a-8232-4b83-838d-056d7eb96fba', 'required', false, 'Size & fit', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('be9284f2-0258-41d8-8c27-7f344ef9d51c', '4f998a20-f2ea-45f7-b699-c1aa47f2d02e', 'required', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5b756c67-bf1a-4f8a-9551-c22a5d73e64d', '982b083b-4b8c-47a3-972d-2de5d3b5fc36', 'recommended', false, 'Specifications', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('5b756c67-bf1a-4f8a-9551-c22a5d73e64d', '16ba70ba-5478-4d69-9bdc-f69a148970bb', 'optional', false, 'Specifications', 50);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('84c4a9a8-2dfd-435a-9b76-46bbacd48a79', '3ce9d21e-f47d-47b2-ac04-8e6a338710ad', 'optional', false, 'Use & safety', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('84c4a9a8-2dfd-435a-9b76-46bbacd48a79', '7aa6b4f3-04f5-49ff-b046-16fc46b1f955', 'recommended', false, 'Use & safety', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('2817d84e-a69e-49d9-9053-1e14e2acee45', '7a01cc82-de28-482a-beca-f9a72234e4de', 'required', false, 'Specifications', 5);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('cae432dc-6edd-4b9f-b067-3bdc02126a30', 'fc1f0c55-34cf-4c48-b7d8-e23425f21be5', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('183e9af6-31db-482e-9b9c-e15ec05e2935', '77179c91-1108-4f5b-b770-d596a2b4d58a', 'optional', false, 'Specifications', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('183e9af6-31db-482e-9b9c-e15ec05e2935', '7cf5bd4e-06ef-4550-81bb-517f8ee4a384', 'optional', false, 'Specifications', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('c70ccb07-84a9-40f2-a078-7db25c9f0ae6', '36da27e5-bc43-4c9a-a37e-bab2902c6265', 'optional', false, 'Product details', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('c70ccb07-84a9-40f2-a078-7db25c9f0ae6', '7571f1aa-fa57-4faf-a896-1457187cf077', 'optional', false, 'Product details', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('c70ccb07-84a9-40f2-a078-7db25c9f0ae6', '2ea57aac-a751-47ec-bcad-fddf4462dbb0', 'optional', false, 'Product details', 30);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('ca80459d-7824-4eb8-a40a-ef7a3a7a4740', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'optional', false, 'Ingredients & allergens', 10);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('ca80459d-7824-4eb8-a40a-ef7a3a7a4740', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'optional', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('469bc439-ec08-4ff7-8f74-369701943331', '17d446ca-748c-45a5-9739-8b95eebd0835', 'optional', false, 'Product details', 40);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('469bc439-ec08-4ff7-8f74-369701943331', 'c3106df4-35f1-485a-98e6-ca97de041b8d', 'optional', false, 'Ingredients & allergens', 20);
INSERT INTO public.category_attribute (category_id, attribute_id, level, hidden, section, "position") VALUES ('469bc439-ec08-4ff7-8f74-369701943331', '2b758020-a57e-4291-9cae-4d1e2bca4538', 'optional', false, 'Ingredients & allergens', 10);
INSERT INTO public.order_policy (singleton, minimum_subtotal_amount, currency, max_line_quantity, max_distinct_items, updated_by, updated_at) VALUES (true, 0.00, 'AUD', 99, 100, NULL, '2026-10-23 14:24:23.682075+00');
INSERT INTO public.points_settings (id, cents_per_point, expiry_months, csa_credit_limit_points, warning_days, hold_minutes, updated_by, updated_at) VALUES (1, 1, 12, 2000, 30, 30, 'migration', '2026-10-23 14:24:24.342209+00');
INSERT INTO public.promotion_skin (id, name, layout, settings, version, created_by, updated_by, created_at, updated_at) VALUES ('6905aff3-80b5-479b-8344-71da1072d0b7', 'Classic', 'classic', '{}', 1, 'migration:095', NULL, '2026-10-23 14:24:24.671939+00', '2026-10-23 14:24:24.671939+00');
INSERT INTO public.promotion_skin (id, name, layout, settings, version, created_by, updated_by, created_at, updated_at) VALUES ('073ee152-7ead-49d9-94af-f897ca1c35da', 'Panel — Effy blue', 'panel', '{"chip": {"fill": "#ffffff", "show": true, "text": "#ffffff", "style": "dashed"}, "align": "start", "label": {"show": true, "size": "xs", "words": "auto", "colour": "#ffffff", "tracking": "wide"}, "shape": {"radius": "xl", "outline": null, "spacing": "regular"}, "button": {"fill": "#ffffff", "icon": true, "text": "#111827", "style": "filled", "words": "auto"}, "headline": {"size": "xl", "lines": 2, "colour": "#ffffff", "weight": "semibold"}, "background": {"colour": "#1d4ed8", "picture": "none"}, "supporting": {"show": true, "size": "sm", "lines": 2, "colour": "#ffffff", "weight": "regular"}, "decorations": {"set": "food", "show": true, "colour": "#ffffff", "strength": 0.2}}', 1, 'migration:095', NULL, '2026-10-23 14:24:24.672574+00', '2026-10-23 14:24:24.672574+00');
INSERT INTO public.promotion_skin (id, name, layout, settings, version, created_by, updated_by, created_at, updated_at) VALUES ('9cce1ae2-a6e5-4cd6-81da-a2f210a30584', 'Header card — Effy orange', 'header_card', '{"body": {"colour": "#ffffff", "tagColour": "#18181b"}, "chip": {"fill": "#f4f4f5", "show": false, "text": "#18181b", "style": "filled"}, "align": "start", "label": {"show": true, "size": "xs", "words": "auto", "colour": "#ffffff", "tracking": "wide"}, "shape": {"radius": "xl", "outline": null, "spacing": "regular"}, "button": {"fill": "#ffffff", "icon": true, "text": "#1d4ed8", "style": "link", "words": "auto"}, "headline": {"size": "xl", "lines": 2, "colour": "#ffffff", "weight": "semibold"}, "background": {"colour": "#c2410c", "picture": "none"}, "supporting": {"show": true, "size": "sm", "lines": 2, "colour": "#52525b", "weight": "regular"}, "decorations": {"set": "food", "show": true, "colour": "#ffffff", "strength": 0.2}}', 1, 'migration:095', NULL, '2026-10-23 14:24:24.672574+00', '2026-10-23 14:24:24.672574+00');
INSERT INTO public.promotion_skin (id, name, layout, settings, version, created_by, updated_by, created_at, updated_at) VALUES ('08e7235d-7846-48c8-ad6c-f051f5afd286', 'Full picture — dark tint', 'full_picture', '{"chip": {"fill": "#ffffff", "show": true, "text": "#ffffff", "style": "dashed"}, "align": "start", "label": {"show": true, "size": "xs", "words": "auto", "colour": "#ffffff", "tracking": "wide"}, "shape": {"radius": "xl", "outline": null, "spacing": "regular"}, "button": {"fill": "#ffffff", "icon": true, "text": "#111827", "style": "filled", "words": "auto"}, "headline": {"size": "xl", "lines": 2, "colour": "#ffffff", "weight": "semibold"}, "background": {"tint": {"colour": "#000000", "strength": 0.6}, "colour": "#18181b", "picture": "show"}, "supporting": {"show": true, "size": "sm", "lines": 2, "colour": "#ffffff", "weight": "regular"}, "textCorner": "bottom-start", "decorations": {"set": "food", "show": false, "colour": "#ffffff", "strength": 0.2}}', 1, 'migration:095', NULL, '2026-10-23 14:24:24.672574+00', '2026-10-23 14:24:24.672574+00');
INSERT INTO public.promotion_skin (id, name, layout, settings, version, created_by, updated_by, created_at, updated_at) VALUES ('cb97a603-70b8-4736-a7ab-b55cf3a3cb10', 'Picture beside — white', 'picture_beside', '{"chip": {"fill": "#ffffff", "show": true, "text": "#18181b", "style": "dashed"}, "align": "start", "label": {"show": true, "size": "xs", "words": "auto", "colour": "#1d4ed8", "tracking": "wide"}, "shape": {"radius": "xl", "outline": "#e4e4e7", "spacing": "regular"}, "button": {"fill": "#1d4ed8", "icon": true, "text": "#ffffff", "style": "filled", "words": "auto"}, "headline": {"size": "xl", "lines": 2, "colour": "#18181b", "weight": "semibold"}, "background": {"colour": "#ffffff", "picture": "show"}, "pictureFit": "cover", "supporting": {"show": true, "size": "sm", "lines": 2, "colour": "#52525b", "weight": "regular"}, "decorations": {"set": "food", "show": false, "colour": "#ffffff", "strength": 0.2}, "pictureSide": "end"}', 1, 'migration:095', NULL, '2026-10-23 14:24:24.672574+00', '2026-10-23 14:24:24.672574+00');
INSERT INTO public.promotion_skin (id, name, layout, settings, version, created_by, updated_by, created_at, updated_at) VALUES ('b050729f-ecfb-4be9-9411-9a8584b3b664', 'Tile — Effy blue', 'tile', '{"chip": {"fill": "#ffffff", "show": false, "text": "#ffffff", "style": "dashed"}, "align": "start", "label": {"show": true, "size": "xs", "words": "auto", "colour": "#ffffff", "tracking": "wide"}, "shape": {"radius": "xl", "outline": null, "spacing": "regular"}, "button": {"fill": "#ffffff", "icon": true, "text": "#111827", "style": "none", "words": "auto"}, "headline": {"size": "lg", "lines": 2, "colour": "#ffffff", "weight": "semibold"}, "background": {"colour": "#1d4ed8", "picture": "none"}, "supporting": {"show": false, "size": "sm", "lines": 2, "colour": "#ffffff", "weight": "regular"}, "decorations": {"set": "food", "show": true, "colour": "#ffffff", "strength": 0.2}}', 1, 'migration:095', NULL, '2026-10-23 14:24:24.672574+00', '2026-10-23 14:24:24.672574+00');
INSERT INTO public.promotion_skin (id, name, layout, settings, version, created_by, updated_by, created_at, updated_at) VALUES ('3f91136e-e47e-49f6-b917-e3ecdd13c543', 'Strip — Effy blue', 'strip', '{"chip": {"fill": "#ffffff", "show": true, "text": "#ffffff", "style": "dashed"}, "align": "start", "label": {"show": false, "size": "xs", "words": "auto", "colour": "#ffffff", "tracking": "wide"}, "shape": {"radius": "lg", "outline": null, "spacing": "compact"}, "button": {"fill": "#ffffff", "icon": true, "text": "#ffffff", "style": "link", "words": "auto"}, "headline": {"size": "md", "lines": 1, "colour": "#ffffff", "weight": "semibold"}, "background": {"colour": "#1d4ed8", "picture": "none"}, "supporting": {"show": false, "size": "sm", "lines": 2, "colour": "#ffffff", "weight": "regular"}, "decorations": {"set": "food", "show": false, "colour": "#ffffff", "strength": 0.2}}', 1, 'migration:095', NULL, '2026-10-23 14:24:24.672574+00', '2026-10-23 14:24:24.672574+00');
INSERT INTO public.promotion_group (id, key, name, description, sort, created_at, updated_at, size, default_skin_id, default_code_skin_id) VALUES ('841eec3f-0fbe-4075-ac4c-9b44ac6f367a', 'home-hero', 'Home hero', 'The carousel at the top of Home.', 10, '2026-10-23 14:24:24.653011+00', '2026-10-23 14:24:24.653011+00', 'large', '6905aff3-80b5-479b-8344-71da1072d0b7', NULL);
INSERT INTO public.promotion_group (id, key, name, description, sort, created_at, updated_at, size, default_skin_id, default_code_skin_id) VALUES ('517e35de-e163-482c-81db-32ec58549e22', 'home-side', 'Home side cards', 'The cards beside the Home carousel (website) and under it (app).', 20, '2026-10-23 14:24:24.653011+00', '2026-10-23 14:24:24.653011+00', 'medium', '6905aff3-80b5-479b-8344-71da1072d0b7', NULL);
INSERT INTO public.promotion_group (id, key, name, description, sort, created_at, updated_at, size, default_skin_id, default_code_skin_id) VALUES ('6eafad41-aa40-4b5e-a00e-ce1b5ec7bc79', 'home-between', 'Between Home sections', 'Banners between the rails on Home.', 30, '2026-10-23 14:24:24.653011+00', '2026-10-23 14:24:24.653011+00', 'medium', '6905aff3-80b5-479b-8344-71da1072d0b7', NULL);
INSERT INTO public.promotion_group (id, key, name, description, sort, created_at, updated_at, size, default_skin_id, default_code_skin_id) VALUES ('ed04b70c-ad9e-4a29-9462-b03b912ddbc0', 'offers', 'Offers page', 'Everything on the Offers page.', 40, '2026-10-23 14:24:24.653011+00', '2026-10-23 14:24:24.653011+00', 'medium', '6905aff3-80b5-479b-8344-71da1072d0b7', NULL);
INSERT INTO public.promotion_group (id, key, name, description, sort, created_at, updated_at, size, default_skin_id, default_code_skin_id) VALUES ('a18672d2-f57f-47b9-a6ad-9406eafb5820', 'cart', 'Cart suggestions', 'Offers suggested in the cart.', 50, '2026-10-23 14:24:24.653011+00', '2026-10-23 14:24:24.653011+00', 'strip', '6905aff3-80b5-479b-8344-71da1072d0b7', NULL);
INSERT INTO public.promotion_group (id, key, name, description, sort, created_at, updated_at, size, default_skin_id, default_code_skin_id) VALUES ('e934eb2f-598b-4ad0-8201-a3e60c067ef9', 'mega-nav', 'Aisles menu', 'The offers in the website''s All aisles menu.', 60, '2026-10-23 14:24:24.674157+00', '2026-10-23 14:24:24.674157+00', 'small', '6905aff3-80b5-479b-8344-71da1072d0b7', NULL);
INSERT INTO public.notification_settings (id, promo_push_per_day, promo_push_per_week, updated_by, updated_at, max_recipients_per_message) VALUES (1, 1, 3, 'migration', '2026-12-19 12:25:30.49486+00', 20000);
INSERT INTO public.housekeeping_settings (id, abandon_after_min, updated_by, updated_at) VALUES (1, 1440, 'migration', '2026-12-19 12:25:30.507519+00');
INSERT INTO public.notification_badge_sweep (id, swept_to) VALUES (1, '2026-12-19 12:25:30.528443+00');
INSERT INTO public.review_access (ends_at, turned_on_at, turned_on_by, updated_at, set_key, end_noted_at) VALUES (NULL, NULL, NULL, '2026-12-19 12:25:30.560399+00', 'apple', NULL);
INSERT INTO public.review_access (ends_at, turned_on_at, turned_on_by, updated_at, set_key, end_noted_at) VALUES (NULL, NULL, NULL, '2026-12-19 12:25:30.572838+00', 'google', NULL);
INSERT INTO public.review_upkeep_state (id, last_pass_at, last_daily_at, last_outcome) VALUES (1, NULL, NULL, '{}');

SELECT public.rebuild_category_derived();
-- +goose StatementEnd
