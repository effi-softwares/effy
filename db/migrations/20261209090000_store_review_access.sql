-- 129: store reviewer access (constitution v4.4.0). Four review accounts (a customer and a driver per store) at the
-- approved hello+ addresses; one switch with an end date; a reusable code for the two review drivers, kept only as a
-- keyed digest; demo work at a hidden demo shop; review orders with no packages. The one writer of every review_* table
-- is `@effy/edge-shared/review` (`review.guard.test.ts`). Nothing here is written by effy_shopper: commerce only reads
-- whether a customer is a review account and stamps `order.review` on its own order.

-- +goose Up

-- One row. On = ends_at > now() (`review_access_on()`), never stored, so the end needs no job.
CREATE TABLE public.review_access (
    id smallint PRIMARY KEY DEFAULT 1,
    ends_at timestamptz,
    turned_on_at timestamptz,
    turned_on_by text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT review_access_one_ck CHECK (id = 1),
    CONSTRAINT review_access_pair_ck CHECK ((ends_at IS NULL) = (turned_on_at IS NULL) AND (ends_at IS NULL) = (turned_on_by IS NULL)),
    -- The page allows a date at most 30 days ahead, ending 23:59 that day on Effy's clock: never more than 31 days.
    CONSTRAINT review_access_end_ck CHECK (ends_at IS NULL OR ends_at <= turned_on_at + interval '31 days')
);
INSERT INTO public.review_access (id) VALUES (1);

-- +goose StatementBegin
CREATE FUNCTION public.review_access_on() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT COALESCE((SELECT ra.ends_at > now() FROM public.review_access ra WHERE ra.id = 1), false) $$;
-- +goose StatementEnd

-- Append-only: the page's activity log. Never a code.
CREATE TABLE public.review_access_change (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT now(),
    actor_sub text,
    kind text NOT NULL,
    slot text,
    ends_at timestamptz,
    detail jsonb NOT NULL DEFAULT '{}'::jsonb,
    CONSTRAINT review_access_change_kind_ck CHECK (kind IN (
        'turned_on', 'end_changed', 'turned_off', 'ended_by_date',
        'marked', 'unmarked', 'code_set', 'demo_reset', 'history_reset')),
    CONSTRAINT review_access_change_slot_ck CHECK (slot IS NULL OR slot IN ('apple-customer', 'google-customer', 'apple-driver', 'google-driver')),
    CONSTRAINT review_access_change_actor_ck CHECK (actor_sub IS NOT NULL OR kind = 'ended_by_date')
);
CREATE INDEX review_access_change_at_idx ON public.review_access_change (at DESC, id DESC);

-- The marks. One row per slot; the address check is the service's (the slot's address = the account's email).
CREATE TABLE public.review_account (
    slot text PRIMARY KEY,
    customer_id uuid UNIQUE REFERENCES public.customer (id) ON DELETE CASCADE,
    driver_id uuid UNIQUE REFERENCES public.driver (id) ON DELETE CASCADE,
    marked_at timestamptz NOT NULL DEFAULT now(),
    marked_by text NOT NULL,
    CONSTRAINT review_account_slot_ck CHECK (slot IN ('apple-customer', 'google-customer', 'apple-driver', 'google-driver')),
    CONSTRAINT review_account_target_ck CHECK (
        (slot LIKE '%-customer' AND customer_id IS NOT NULL AND driver_id IS NULL)
        OR (slot LIKE '%-driver' AND driver_id IS NOT NULL AND customer_id IS NULL))
);

-- A review driver's code, as a keyed digest only (HMAC-SHA256 of 'review:<code>' under the OTP key).
CREATE TABLE public.review_driver_code (
    driver_id uuid PRIMARY KEY REFERENCES public.driver (id) ON DELETE CASCADE,
    digest text NOT NULL,
    set_at timestamptz NOT NULL DEFAULT now(),
    set_by text NOT NULL,
    CONSTRAINT review_driver_code_digest_ck CHECK (digest ~ '^[0-9a-f]{64}$')
);

-- One review driver's demo work: a collection round and a delivery round, replaced when finished, idle or reset.
CREATE TABLE public.review_demo_set (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    driver_id uuid NOT NULL REFERENCES public.driver (id) ON DELETE CASCADE,
    collection_round_id uuid REFERENCES public.driver_round (id),
    delivery_round_id uuid REFERENCES public.driver_round (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_touched_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    end_reason text,
    CONSTRAINT review_demo_set_end_ck CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
    CONSTRAINT review_demo_set_reason_ck CHECK (end_reason IS NULL OR end_reason IN ('finished', 'idle', 'reset', 'unmarked', 'access_off'))
);
CREATE UNIQUE INDEX review_demo_set_one_open_uq ON public.review_demo_set (driver_id) WHERE ended_at IS NULL;

-- The upkeep's own memory: when it last ran, and its daily part.
CREATE TABLE public.review_upkeep_state (
    id smallint PRIMARY KEY DEFAULT 1,
    last_pass_at timestamptz,
    last_daily_at timestamptz,
    last_ended_at timestamptz,
    last_outcome jsonb NOT NULL DEFAULT '{}'::jsonb,
    CONSTRAINT review_upkeep_state_one_ck CHECK (id = 1)
);
INSERT INTO public.review_upkeep_state (id) VALUES (1);

-- A review order (placed by a review customer: no packages), a history order, or demo work.
ALTER TABLE public."order" ADD COLUMN review text;
ALTER TABLE public."order" ADD CONSTRAINT order_review_ck CHECK (review IN ('order', 'history', 'demo_work'));
CREATE INDEX order_review_idx ON public."order" (review, placed_at) WHERE review IS NOT NULL;

-- Fixed at insert: no UPDATE names the column (`review.guard.test.ts`; the platform keeps triggers to analytics).

-- The hidden demo shop: at most one.
ALTER TABLE public.shop ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX shop_one_demo_uq ON public.shop (is_demo) WHERE is_demo;

-- The demo postcode: Effy delivers there only for review customers. Never in a group.
ALTER TABLE public.delivery_zone_postcode ADD COLUMN review_only boolean NOT NULL DEFAULT false;
ALTER TABLE public.delivery_zone_postcode ADD CONSTRAINT delivery_zone_postcode_review_only_ck CHECK (NOT review_only OR zone_id IS NULL);

-- The daily top-up of review customers' points.
ALTER TABLE public.points_entry DROP CONSTRAINT points_entry_reason_check;
-- One line: points/vocabulary.test.ts reads the last definition of this check.
ALTER TABLE public.points_entry ADD CONSTRAINT points_entry_reason_check CHECK (reason = ANY (ARRAY['late_delivery', 'missing_item', 'quality_issue', 'goodwill', 'correction', 'other', 'credited_in_error', 'courier_override_compensation', 'spent', 'returned', 'expired', 'forfeited', 'review_top_up']));

-- Coverage gains one input: a review_only postcode is Effy's only for a review customer; for everyone else it answers
-- exactly as a postcode nobody delivers to. Every other answer is unchanged.
DROP FUNCTION public.coverage_for_postcode(text);
-- +goose StatementBegin
CREATE FUNCTION public.coverage_for_postcode(p_postcode text, p_review boolean DEFAULT false)
    RETURNS TABLE(kind text, reason text, distance_km numeric, group_id uuid, group_name text, today_offered boolean)
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
    v_reason text;
BEGIN
    -- 129: the demo postcode, for anyone but a review customer.
    IF NOT p_review AND EXISTS (SELECT 1 FROM public.delivery_zone_postcode zp WHERE zp.postcode = p_postcode AND zp.review_only) THEN
        RETURN QUERY SELECT 'none'::text, 'unknown_postcode'::text, NULL::numeric, NULL::uuid, NULL::text, true;
        RETURN;
    END IF;
    -- On Effy's list: delivered by Effy. Nothing else is consulted (not the group's status, not a courier
    -- exclusion, not a shop).
    RETURN QUERY
        SELECT 'effy'::text, 'listed'::text, zp.distance_km, z.id, z.name, zp.today_offered
          FROM public.delivery_zone_postcode zp
          LEFT JOIN public.delivery_zone z ON z.id = zp.zone_id AND z.status = 'active'
         WHERE zp.postcode = p_postcode;
    IF FOUND THEN
        RETURN;
    END IF;
    -- Not listed: today_offered is true so that it restricts nothing.
    v_reason := public.courier_reaches_postcode(p_postcode);
    RETURN QUERY SELECT CASE WHEN v_reason = 'courier_offered' THEN 'courier' ELSE 'none' END,
                        v_reason, NULL::numeric, NULL::uuid, NULL::text, true;
END
$$;
-- +goose StatementEnd

-- commerce (effy_shopper) reads whether a customer is marked; it writes none of these.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.review_access FROM effy_shopper;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.review_access_change FROM effy_shopper;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.review_account FROM effy_shopper;
REVOKE ALL ON TABLE public.review_driver_code FROM effy_shopper;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.review_demo_set FROM effy_shopper;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.review_upkeep_state FROM effy_shopper;

-- +goose Down
DROP FUNCTION public.coverage_for_postcode(text, boolean);
-- +goose StatementBegin
CREATE FUNCTION public.coverage_for_postcode(p_postcode text)
    RETURNS TABLE(kind text, reason text, distance_km numeric, group_id uuid, group_name text, today_offered boolean)
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
    v_reason text;
BEGIN
    RETURN QUERY
        SELECT 'effy'::text, 'listed'::text, zp.distance_km, z.id, z.name, zp.today_offered
          FROM public.delivery_zone_postcode zp
          LEFT JOIN public.delivery_zone z ON z.id = zp.zone_id AND z.status = 'active'
         WHERE zp.postcode = p_postcode;
    IF FOUND THEN
        RETURN;
    END IF;
    v_reason := public.courier_reaches_postcode(p_postcode);
    RETURN QUERY SELECT CASE WHEN v_reason = 'courier_offered' THEN 'courier' ELSE 'none' END,
                        v_reason, NULL::numeric, NULL::uuid, NULL::text, true;
END
$$;
-- +goose StatementEnd
DELETE FROM public.points_entry WHERE reason = 'review_top_up';
ALTER TABLE public.points_entry DROP CONSTRAINT points_entry_reason_check;
ALTER TABLE public.points_entry ADD CONSTRAINT points_entry_reason_check CHECK (reason = ANY (ARRAY[
    'late_delivery', 'missing_item', 'quality_issue', 'goodwill', 'correction', 'other', 'credited_in_error',
    'courier_override_compensation', 'spent', 'returned', 'expired', 'forfeited']));
DELETE FROM public.delivery_zone_postcode WHERE review_only;
ALTER TABLE public.delivery_zone_postcode DROP CONSTRAINT delivery_zone_postcode_review_only_ck;
ALTER TABLE public.delivery_zone_postcode DROP COLUMN review_only;
DROP INDEX public.shop_one_demo_uq;
ALTER TABLE public.shop DROP COLUMN is_demo;
DROP INDEX public.order_review_idx;
ALTER TABLE public."order" DROP CONSTRAINT order_review_ck;
ALTER TABLE public."order" DROP COLUMN review;
DROP TABLE public.review_upkeep_state;
DROP TABLE public.review_demo_set;
DROP TABLE public.review_driver_code;
DROP TABLE public.review_account;
DROP TABLE public.review_access_change;
DROP FUNCTION public.review_access_on();
DROP TABLE public.review_access;
