-- 133 Delivery days and checkout (specs/133-delivery-days-checkout; warehouse programme spec A, constitution v4.8.0).
--
-- Windows, slots, surcharges, postcode groups, courier services and consignments, moving an order between Effy and a
-- courier, the per-package delivery promise and checkout stock holds are REMOVED (no legacy). In their place:
--   • delivery_settings: one daily cut-off, a daily order limit, days a customer may choose ahead, the delivery attempts
--     limit, the courier switch and its estimate wording, the pricing point (distances are measured from it, no hub) and
--     the simulator's cost model. Closed weekdays and closed dates keep their meaning under honest names.
--   • order.delivery_date + delivery_choice (next | chosen): an Effy order's day. A day's load is COUNTED from these rows
--     (`order_delivery_day_load_idx`) under a per-day advisory lock at the payment intent - never stored elsewhere.
--   • order_item.to_buy_quantity: what the shelf did not hold at payment (stock never blocks a sale).
--   • order_delivery_day_change: the append-only record of a day changed after the intent.
--
-- ⚠ DEV ORDERS ARE PURGED FIRST: run `make purge-orders ENV=dev`. This migration refuses while any order exists - it
-- never deletes business data itself.

-- +goose Up

-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public."order") THEN
        RAISE EXCEPTION '133: orders exist - run `make purge-orders ENV=<env>` first (dev data is dummy; this migration drops what they hold)';
    END IF;
END
$$;
-- +goose StatementEnd

-- ── delivery_settings ────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.delivery_settings ADD COLUMN cutoff_time time NOT NULL DEFAULT '11:00';
ALTER TABLE public.delivery_settings ADD COLUMN daily_order_limit integer NOT NULL DEFAULT 1000;
ALTER TABLE public.delivery_settings ADD COLUMN days_ahead integer NOT NULL DEFAULT 7;
ALTER TABLE public.delivery_settings ADD COLUMN attempts_limit integer NOT NULL DEFAULT 3;
ALTER TABLE public.delivery_settings ADD COLUMN courier_estimate text NOT NULL DEFAULT 'usually 3-5 business days';
ALTER TABLE public.delivery_settings ADD COLUMN pricing_latitude numeric(9,6);
ALTER TABLE public.delivery_settings ADD COLUMN pricing_longitude numeric(9,6);
UPDATE public.delivery_settings SET pricing_latitude = hub_latitude, pricing_longitude = hub_longitude;
ALTER TABLE public.delivery_settings ALTER COLUMN pricing_latitude SET NOT NULL;
ALTER TABLE public.delivery_settings ALTER COLUMN pricing_longitude SET NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN cost_driver_per_hour numeric(12,2) NOT NULL DEFAULT 36.00;
ALTER TABLE public.delivery_settings ADD COLUMN cost_van_per_hour numeric(12,2) NOT NULL DEFAULT 18.00;
ALTER TABLE public.delivery_settings ADD COLUMN cost_drops_per_hour numeric(6,2) NOT NULL DEFAULT 5;

ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_daily_limit_ck CHECK (daily_order_limit BETWEEN 1 AND 100000);
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_days_ahead_ck CHECK (days_ahead BETWEEN 0 AND 30);
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_attempts_ck CHECK (attempts_limit BETWEEN 1 AND 10);
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_courier_estimate_ck
    CHECK (btrim(courier_estimate) = courier_estimate AND courier_estimate <> '' AND char_length(courier_estimate) <= 80);
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_pricing_point_ck
    CHECK (pricing_latitude BETWEEN -90 AND 90 AND pricing_longitude BETWEEN -180 AND 180);
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_cost_model_ck
    CHECK (cost_driver_per_hour >= 0 AND cost_van_per_hour >= 0 AND cost_drops_per_hour > 0);

ALTER TABLE public.delivery_settings RENAME COLUMN standard_no_delivery_weekdays TO closed_weekdays;
ALTER TABLE public.delivery_settings RENAME CONSTRAINT delivery_settings_weekdays_ck TO delivery_settings_closed_weekdays_ck;

ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_asap_estimate_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_courier_collection_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_effy_lookahead_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_legacy_alert_days_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_sameday_prep_buffer_min_check;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_slot_hold_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_turnaround_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_hub_address_ck;
ALTER TABLE public.delivery_settings
    DROP COLUMN hub_latitude,
    DROP COLUMN hub_longitude,
    DROP COLUMN hub_address,
    DROP COLUMN sameday_prep_buffer_min,
    DROP COLUMN slot_hold_min,
    DROP COLUMN sameday_hub_turnaround_min,
    DROP COLUMN effy_lookahead_days,
    DROP COLUMN courier_when_no_windows,
    DROP COLUMN courier_collection_default,
    DROP COLUMN legacy_orders_alert_days,
    DROP COLUMN asap_estimate;

-- Closed dates: the same rows under an honest name (the "standard" day it once meant is gone).
ALTER TABLE public.delivery_non_delivery_date RENAME TO delivery_closed_date;
ALTER TABLE public.delivery_closed_date RENAME CONSTRAINT delivery_non_delivery_date_pkey TO delivery_closed_date_pkey;
ALTER TABLE public.delivery_closed_date RENAME COLUMN label TO note;
UPDATE public.delivery_closed_date SET note = NULL WHERE note IS NOT NULL AND (btrim(note) = '' OR char_length(note) > 200);
ALTER TABLE public.delivery_closed_date ADD CONSTRAINT delivery_closed_date_note_ck
    CHECK (note IS NULL OR (btrim(note) <> '' AND char_length(note) <= 200));

-- ── order, order_item, the day-change record ─────────────────────────────────────────────────────────────────────────
ALTER TABLE public."order" ADD COLUMN delivery_date date;
ALTER TABLE public."order" ADD COLUMN delivery_choice text;
ALTER TABLE public."order" ADD CONSTRAINT order_delivery_choice_ck
    CHECK ((delivery_choice IS NULL OR delivery_choice IN ('next', 'chosen')) AND ((delivery_date IS NULL) = (delivery_choice IS NULL)));
ALTER TABLE public."order" ADD CONSTRAINT order_paid_effy_day_ck
    CHECK (NOT (status = 'paid' AND delivery_type = 'effy') OR delivery_date IS NOT NULL);
ALTER TABLE public."order" ADD CONSTRAINT order_courier_no_day_ck
    CHECK (delivery_type IS DISTINCT FROM 'courier' OR delivery_date IS NULL);

ALTER TABLE public."order" DROP CONSTRAINT order_asap_estimate_ck;
ALTER TABLE public."order" DROP CONSTRAINT order_courier_collection_ck;
ALTER TABLE public."order" DROP CONSTRAINT order_delivery_promise_ck;
ALTER TABLE public."order" DROP CONSTRAINT order_delivery_promise_effy_ck;
ALTER TABLE public."order" DROP CONSTRAINT order_delivery_type_pair_ck;
ALTER TABLE public."order" DROP CONSTRAINT order_delivery_type_reason_ck;
ALTER TABLE public."order"
    DROP COLUMN delivery_promise,
    DROP COLUMN asap_estimate,
    DROP COLUMN courier_service_id,
    DROP COLUMN courier_collection,
    DROP COLUMN delivery_type_reason;

-- A day's load: Effy orders being paid for or paid, never a review order. Counted, never stored.
CREATE INDEX order_delivery_day_load_idx ON public."order" (delivery_date)
    WHERE delivery_type = 'effy' AND status IN ('pending_payment', 'paid') AND review IS NULL;

-- A package carries no delivery word of its own any more ("same_day" / "standard" were the window era's).
ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_delivery_method_check;
ALTER TABLE public.shop_fulfillment DROP COLUMN delivery_method;

ALTER TABLE public.order_item ADD COLUMN to_buy_quantity integer;
ALTER TABLE public.order_item ADD CONSTRAINT order_item_to_buy_ck
    CHECK (to_buy_quantity IS NULL OR (to_buy_quantity >= 0 AND to_buy_quantity <= quantity));

CREATE TABLE public.order_delivery_day_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES public."order"(id) ON DELETE CASCADE,
    from_date date NOT NULL,
    to_date date NOT NULL,
    actor_kind text NOT NULL,
    actor_sub text,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_delivery_day_change_moves_ck CHECK (from_date <> to_date),
    CONSTRAINT order_delivery_day_change_actor_ck CHECK (
        (actor_kind = 'staff' AND actor_sub IS NOT NULL AND reason IS NOT NULL AND btrim(reason) <> '' AND char_length(reason) <= 500)
        OR (actor_kind = 'checkout' AND actor_sub IS NULL AND reason IS NULL))
);
CREATE INDEX order_delivery_day_change_order_idx ON public.order_delivery_day_change (order_id, created_at);
-- Append-only by grant (no trigger). One writer: @effy/edge-shared/delivery `changeDeliveryDay`.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.order_delivery_day_change FROM effy_shopper;

-- ── fee plans ────────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.delivery_fee_plan DROP CONSTRAINT delivery_fee_plan_courier_shape_ck;
ALTER TABLE public.delivery_fee_plan DROP CONSTRAINT delivery_fee_plan_today_premium_ck;
ALTER TABLE public.delivery_fee_plan DROP CONSTRAINT delivery_fee_plan_today_premium_step_ck;
ALTER TABLE public.delivery_fee_plan DROP COLUMN today_premium_amount;
ALTER TABLE public.delivery_fee_plan ADD COLUMN max_parcel_grams integer;
-- Plans are configuration, kept across the purge: an existing courier plan gets the launch parcel limit.
UPDATE public.delivery_fee_plan SET max_parcel_grams = 22000 WHERE kind = 'courier';
ALTER TABLE public.delivery_fee_plan ADD CONSTRAINT delivery_fee_plan_parcel_ck
    CHECK (max_parcel_grams IS NULL OR max_parcel_grams BETWEEN 1 AND 100000);
ALTER TABLE public.delivery_fee_plan ADD CONSTRAINT delivery_fee_plan_courier_shape_ck CHECK (
    (kind = 'effy' AND max_parcel_grams IS NULL)
    OR (kind = 'courier' AND max_parcel_grams IS NOT NULL AND small_order_under_amount IS NULL AND small_order_fee_amount IS NULL));

-- ── the coverage list (no groups, no per-postcode "today") ───────────────────────────────────────────────────────────
-- Clearances move to "everywhere" until spec C removes them (dev only); a zone-scoped row would collide once NULLed.
DELETE FROM public.driver_zone_capability WHERE zone_id IS NOT NULL;
UPDATE public.round_stop SET zone_id = NULL WHERE zone_id IS NOT NULL;
ALTER TABLE public.delivery_zone_postcode DROP COLUMN zone_id;
ALTER TABLE public.delivery_zone_postcode DROP COLUMN today_offered;

-- ── functions ────────────────────────────────────────────────────────────────────────────────────────────────────────
DROP FUNCTION public.coverage_for_postcode(text, boolean);
DROP FUNCTION public.courier_reaches_postcode(text);
DROP FUNCTION public.courier_delivery_state();
DROP FUNCTION public.courier_parcel_collection(text, text);

-- +goose StatementBegin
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
-- +goose StatementEnd

-- +goose StatementBegin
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
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.coverage_computed_distance_km(p_postcode text) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
    SELECT round(public.haversine_km(s.pricing_latitude, s.pricing_longitude, l.latitude, l.longitude), 2)
      FROM public.delivery_settings s
      CROSS JOIN LATERAL (
          SELECT latitude, longitude
            FROM public.locality
           WHERE postcode = p_postcode AND latitude IS NOT NULL AND longitude IS NOT NULL
           ORDER BY address_count DESC, name
           LIMIT 1
      ) l
     WHERE s.id = 1;
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION public.coverage_for_postcode(p_postcode text, p_review boolean DEFAULT false)
    RETURNS TABLE(kind text, reason text, distance_km numeric)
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
-- +goose StatementEnd

-- Plan gaps: no window premiums; a courier plan's heaviest band must price its largest parcel.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.delivery_plan_gaps(p_plan uuid) RETURNS TABLE(code text, blocking boolean, detail jsonb)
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
-- +goose StatementEnd

-- ── removed outright ─────────────────────────────────────────────────────────────────────────────────────────────────
DROP VIEW public.delivery_slot_load;
DROP TABLE public.delivery_override;
DROP TABLE public.order_delivery_type_change;
DROP TABLE public.courier_consignment_event;
DROP TABLE public.courier_consignment;
DROP TABLE public.carrier_handoff;
DROP TABLE public.order_courier_collection_change;
DROP TABLE public.courier_excluded_postcode;
DROP TABLE public.courier_service;
DROP TABLE public.delivery_slot_premium;
DROP TABLE public.delivery_slot_booking;
DROP TABLE public.order_package_delivery;
DROP TABLE public.delivery_slot;
-- CASCADE drops only the two foreign keys still pointing here (clearances, round stops; both columns now NULL).
DROP TABLE public.delivery_zone CASCADE;
DROP TABLE public.stock_hold;

ALTER TABLE public.housekeeping_settings DROP CONSTRAINT housekeeping_settings_stock_hold_check;
ALTER TABLE public.housekeeping_settings DROP COLUMN stock_hold_min;

-- The refund that paid compensation for a move to courier (081) has no writer any more.
ALTER TABLE public.refund DROP CONSTRAINT refund_delivery_reason_ck;
ALTER TABLE public.refund DROP CONSTRAINT refund_kind_check;
ALTER TABLE public.refund ADD CONSTRAINT refund_kind_check
    CHECK (kind = ANY (ARRAY['item', 'goodwill', 'cancellation', 'external', 'unplaced']));
ALTER TABLE public.refund DROP CONSTRAINT refund_reason_check;
ALTER TABLE public.refund ADD CONSTRAINT refund_reason_check
    CHECK (reason = ANY (ARRAY['item_not_supplied', 'item_unusable', 'order_cancelled', 'goodwill', 'external', 'order_abandoned']));

-- No writer of a courier override remains (and the purge left no row carrying it). One line: points/vocabulary.test.ts
-- reads the last definition of this check.
ALTER TABLE public.points_entry DROP CONSTRAINT points_entry_reason_check;
ALTER TABLE public.points_entry ADD CONSTRAINT points_entry_reason_check CHECK (reason = ANY (ARRAY['late_delivery', 'missing_item', 'quality_issue', 'goodwill', 'correction', 'other', 'credited_in_error', 'spent', 'returned', 'expired', 'forfeited', 'review_top_up']));

-- "Sent by courier" had one sender (the consignment writer, gone); B-09 brings a courier notice back with its own words.
DELETE FROM public.notification WHERE type = 'order_with_courier';
ALTER TABLE public.notification DROP CONSTRAINT notification_type_check;
ALTER TABLE public.notification ADD CONSTRAINT notification_type_check CHECK (type = ANY (ARRAY[
    'order_paid', 'order_ready', 'order_out_for_delivery', 'order_delivered', 'shop_new_order', 'run_assigned',
    'shop_awaiting_pick', 'shop_out_of_stock', 'shop_low_stock', 'shop_refund_proposed', 'shop_product_approved',
    'shop_product_sent_back', 'points_credited', 'points_expiring', 'order_delivery_changed',
    'run_changed', 'run_withdrawn', 'run_opens_soon',
    'shop_product_held', 'shop_product_released', 'shop_product_added_by_effy', 'shop_products_imported',
    'driver_runs_today',
    'customer_message', 'driver_message', 'shop_message',
    'run_open', 'run_overdue', 'run_go_ahead', 'delivery_report_closed', 'package_hold_settled', 'vehicle_cleared',
    'vehicle_changed', 'duty_ended', 'returns_due', 'driver_test',
    'order_refunded', 'order_cancelled', 'order_items_unavailable', 'order_delivery_failed', 'order_running_late',
    'driver_pin_set', 'driver_pin_changed', 'driver_pin_cleared']));

-- +goose Down
-- Restores the shape before 133, not its data (dev only; orders were purged before Up).
ALTER TABLE public.notification DROP CONSTRAINT notification_type_check;
ALTER TABLE public.notification ADD CONSTRAINT notification_type_check CHECK (type = ANY (ARRAY[
    'order_paid', 'order_ready', 'order_out_for_delivery', 'order_delivered', 'shop_new_order', 'run_assigned',
    'shop_awaiting_pick', 'shop_out_of_stock', 'shop_low_stock', 'shop_refund_proposed', 'shop_product_approved',
    'shop_product_sent_back', 'points_credited', 'points_expiring', 'order_with_courier', 'order_delivery_changed',
    'run_changed', 'run_withdrawn', 'run_opens_soon',
    'shop_product_held', 'shop_product_released', 'shop_product_added_by_effy', 'shop_products_imported',
    'driver_runs_today',
    'customer_message', 'driver_message', 'shop_message',
    'run_open', 'run_overdue', 'run_go_ahead', 'delivery_report_closed', 'package_hold_settled', 'vehicle_cleared',
    'vehicle_changed', 'duty_ended', 'returns_due', 'driver_test',
    'order_refunded', 'order_cancelled', 'order_items_unavailable', 'order_delivery_failed', 'order_running_late',
    'driver_pin_set', 'driver_pin_changed', 'driver_pin_cleared']));
DROP INDEX public.order_delivery_day_load_idx;
DROP TABLE public.order_delivery_day_change;
ALTER TABLE public.shop_fulfillment ADD COLUMN delivery_method text;
ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_delivery_method_check CHECK ((delivery_method = ANY (ARRAY['same_day'::text, 'standard'::text])));
ALTER TABLE public.order_item DROP CONSTRAINT order_item_to_buy_ck;
ALTER TABLE public.order_item DROP COLUMN to_buy_quantity;
ALTER TABLE public."order" DROP CONSTRAINT order_delivery_choice_ck;
ALTER TABLE public."order" DROP CONSTRAINT order_paid_effy_day_ck;
ALTER TABLE public."order" DROP CONSTRAINT order_courier_no_day_ck;
ALTER TABLE public."order" DROP COLUMN delivery_date;
ALTER TABLE public."order" DROP COLUMN delivery_choice;
ALTER TABLE public."order" ADD COLUMN delivery_type_reason text;
ALTER TABLE public."order" ADD COLUMN courier_service_id uuid;
ALTER TABLE public."order" ADD COLUMN courier_collection text;
ALTER TABLE public."order" ADD COLUMN delivery_promise text;
ALTER TABLE public."order" ADD COLUMN asap_estimate text;
ALTER TABLE public."order" ADD CONSTRAINT order_asap_estimate_ck CHECK (((NOT (delivery_promise IS DISTINCT FROM 'asap'::text)) = (asap_estimate IS NOT NULL)));
ALTER TABLE public."order" ADD CONSTRAINT order_courier_collection_ck CHECK ((courier_collection = ANY (ARRAY['hub'::text, 'supplier'::text])));
ALTER TABLE public."order" ADD CONSTRAINT order_delivery_promise_ck CHECK ((delivery_promise = ANY (ARRAY['window'::text, 'day'::text, 'asap'::text])));
ALTER TABLE public."order" ADD CONSTRAINT order_delivery_promise_effy_ck CHECK (((delivery_promise IS NULL) OR (NOT (delivery_type IS DISTINCT FROM 'effy'::text))));
ALTER TABLE public."order" ADD CONSTRAINT order_delivery_type_pair_ck CHECK (((delivery_type IS NULL) = (delivery_type_reason IS NULL)));
ALTER TABLE public."order" ADD CONSTRAINT order_delivery_type_reason_ck CHECK ((delivery_type_reason = ANY (ARRAY['in_coverage'::text, 'out_of_coverage'::text, 'no_window'::text, 'staff_change'::text])));

ALTER TABLE public.delivery_fee_plan DROP CONSTRAINT delivery_fee_plan_courier_shape_ck;
ALTER TABLE public.delivery_fee_plan DROP CONSTRAINT delivery_fee_plan_parcel_ck;
ALTER TABLE public.delivery_fee_plan DROP COLUMN max_parcel_grams;
ALTER TABLE public.delivery_fee_plan ADD COLUMN today_premium_amount numeric(12,2) DEFAULT 0 NOT NULL;
ALTER TABLE public.delivery_fee_plan ADD CONSTRAINT delivery_fee_plan_courier_shape_ck CHECK (((kind = 'effy'::text) OR ((small_order_under_amount IS NULL) AND (today_premium_amount = (0)::numeric))));
ALTER TABLE public.delivery_fee_plan ADD CONSTRAINT delivery_fee_plan_today_premium_ck CHECK ((today_premium_amount >= (0)::numeric));
ALTER TABLE public.delivery_fee_plan ADD CONSTRAINT delivery_fee_plan_today_premium_step_ck CHECK ((mod(today_premium_amount, rounding_step) = (0)::numeric));

ALTER TABLE public.delivery_zone_postcode ADD COLUMN zone_id uuid;
ALTER TABLE public.delivery_zone_postcode ADD COLUMN today_offered boolean DEFAULT true NOT NULL;

ALTER TABLE public.housekeeping_settings ADD COLUMN stock_hold_min integer DEFAULT 15 NOT NULL;
ALTER TABLE public.housekeeping_settings ADD CONSTRAINT housekeeping_settings_stock_hold_check
    CHECK (stock_hold_min BETWEEN 5 AND 60);

ALTER TABLE public.points_entry DROP CONSTRAINT points_entry_reason_check;
ALTER TABLE public.points_entry ADD CONSTRAINT points_entry_reason_check CHECK (reason = ANY (ARRAY['late_delivery', 'missing_item', 'quality_issue', 'goodwill', 'correction', 'other', 'credited_in_error', 'courier_override_compensation', 'spent', 'returned', 'expired', 'forfeited', 'review_top_up']));
ALTER TABLE public.refund DROP CONSTRAINT refund_reason_check;
ALTER TABLE public.refund ADD CONSTRAINT refund_reason_check
    CHECK (reason = ANY (ARRAY['item_not_supplied', 'item_unusable', 'order_cancelled', 'goodwill', 'external',
                               'courier_override', 'order_abandoned']));
ALTER TABLE public.refund DROP CONSTRAINT refund_kind_check;
ALTER TABLE public.refund ADD CONSTRAINT refund_kind_check
    CHECK (kind = ANY (ARRAY['item', 'goodwill', 'cancellation', 'external', 'delivery', 'unplaced']));
ALTER TABLE public.refund ADD CONSTRAINT refund_delivery_reason_ck CHECK (((kind = 'delivery'::text) = (reason = 'courier_override'::text)));

ALTER TABLE public.delivery_closed_date DROP CONSTRAINT delivery_closed_date_note_ck;
ALTER TABLE public.delivery_closed_date RENAME COLUMN note TO label;
ALTER TABLE public.delivery_closed_date RENAME CONSTRAINT delivery_closed_date_pkey TO delivery_non_delivery_date_pkey;
ALTER TABLE public.delivery_closed_date RENAME TO delivery_non_delivery_date;

ALTER TABLE public.delivery_settings RENAME CONSTRAINT delivery_settings_closed_weekdays_ck TO delivery_settings_weekdays_ck;
ALTER TABLE public.delivery_settings RENAME COLUMN closed_weekdays TO standard_no_delivery_weekdays;
ALTER TABLE public.delivery_settings ADD COLUMN hub_latitude numeric(9,6);
ALTER TABLE public.delivery_settings ADD COLUMN hub_longitude numeric(9,6);
UPDATE public.delivery_settings SET hub_latitude = pricing_latitude, hub_longitude = pricing_longitude;
ALTER TABLE public.delivery_settings ALTER COLUMN hub_latitude SET NOT NULL;
ALTER TABLE public.delivery_settings ALTER COLUMN hub_longitude SET NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN hub_address text;
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_hub_address_ck
    CHECK (hub_address IS NULL OR (btrim(hub_address) = hub_address AND hub_address <> '' AND char_length(hub_address) <= 200));
ALTER TABLE public.delivery_settings ADD COLUMN sameday_prep_buffer_min integer DEFAULT 60 NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN slot_hold_min integer DEFAULT 10 NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN sameday_hub_turnaround_min integer DEFAULT 60 NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN effy_lookahead_days integer DEFAULT 3 NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN courier_when_no_windows boolean DEFAULT false NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN courier_collection_default text DEFAULT 'hub'::text NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN legacy_orders_alert_days integer DEFAULT 7 NOT NULL;
ALTER TABLE public.delivery_settings ADD COLUMN asap_estimate text DEFAULT 'usually within 2–3 days'::text NOT NULL;
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_asap_estimate_ck CHECK (((btrim(asap_estimate) <> ''::text) AND (char_length(asap_estimate) <= 80)));
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_courier_collection_ck CHECK ((courier_collection_default = ANY (ARRAY['hub'::text, 'supplier'::text])));
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_effy_lookahead_ck CHECK (((effy_lookahead_days >= 1) AND (effy_lookahead_days <= 14)));
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_legacy_alert_days_ck CHECK (((legacy_orders_alert_days >= 1) AND (legacy_orders_alert_days <= 60)));
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_sameday_prep_buffer_min_check CHECK ((sameday_prep_buffer_min >= 0));
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_slot_hold_ck CHECK ((slot_hold_min > 0));
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_turnaround_ck CHECK ((sameday_hub_turnaround_min >= 0));
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_daily_limit_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_days_ahead_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_attempts_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_courier_estimate_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_pricing_point_ck;
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_cost_model_ck;
ALTER TABLE public.delivery_settings
    DROP COLUMN cutoff_time,
    DROP COLUMN daily_order_limit,
    DROP COLUMN days_ahead,
    DROP COLUMN attempts_limit,
    DROP COLUMN courier_estimate,
    DROP COLUMN pricing_latitude,
    DROP COLUMN pricing_longitude,
    DROP COLUMN cost_driver_per_hour,
    DROP COLUMN cost_van_per_hour,
    DROP COLUMN cost_drops_per_hour;

-- The removed tables, as the baseline (and 114) defined them.
CREATE TABLE public.carrier_handoff (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_fulfillment_id uuid NOT NULL,
    reference text,
    carrier_name text,
    handed_over_at timestamp with time zone DEFAULT now() NOT NULL,
    recorded_by_sub text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.courier_consignment (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shop_fulfillment_id uuid NOT NULL,
    courier_service_id uuid NOT NULL,
    collection text NOT NULL,
    reference text,
    tracking_url text,
    label_key text,
    pickup_date date,
    pickup_from time without time zone,
    pickup_to time without time zone,
    state text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT courier_consignment_collection_check CHECK ((collection = ANY (ARRAY['hub'::text, 'supplier'::text]))),
    CONSTRAINT courier_consignment_label_key_check CHECK (((label_key IS NULL) OR (label_key ~ '^courier-label/'::text))),
    CONSTRAINT courier_consignment_reference_check CHECK (((reference IS NULL) OR ((length(btrim(reference)) >= 1) AND (length(btrim(reference)) <= 100)))),
    CONSTRAINT courier_consignment_state_check CHECK ((state = ANY (ARRAY['booked'::text, 'handed_over'::text, 'in_transit'::text, 'delivered'::text, 'failed'::text, 'lost'::text, 'damaged'::text, 'returned'::text, 'cancelled'::text]))),
    CONSTRAINT courier_consignment_tracking_url_check CHECK (((tracking_url IS NULL) OR ((tracking_url ~ '^https://'::text) AND (length(tracking_url) <= 500)))),
    CONSTRAINT courier_consignment_window_ck CHECK ((((pickup_from IS NULL) = (pickup_to IS NULL)) AND ((pickup_from IS NULL) OR (pickup_from < pickup_to)))),
    CONSTRAINT courier_consignment_window_date_ck CHECK (((pickup_from IS NULL) OR (pickup_date IS NOT NULL)))
);

CREATE TABLE public.courier_consignment_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    consignment_id uuid NOT NULL,
    kind text NOT NULL,
    actor_kind text NOT NULL,
    actor_sub text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT courier_consignment_event_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['staff'::text, 'shop'::text]))),
    CONSTRAINT courier_consignment_event_kind_check CHECK ((kind = ANY (ARRAY['booked'::text, 'handed_over'::text, 'in_transit'::text, 'delivered'::text, 'failed'::text, 'lost'::text, 'damaged'::text, 'returned'::text, 'resolved'::text, 'cancelled'::text]))),
    CONSTRAINT courier_consignment_event_note_check CHECK (((note IS NULL) OR (length(note) <= 500)))
);

CREATE TABLE public.courier_excluded_postcode (
    postcode text NOT NULL,
    reason text NOT NULL,
    added_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT courier_excluded_postcode_postcode_check CHECK ((postcode ~ '^[0-9]{4}$'::text)),
    CONSTRAINT courier_excluded_postcode_reason_check CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 200)))
);

CREATE TABLE public.courier_service (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    courier_name text NOT NULL,
    service_name text NOT NULL,
    estimate_text text NOT NULL,
    max_business_days integer NOT NULL,
    pickup_weekdays integer[] NOT NULL,
    pickup_cutoff time without time zone NOT NULL,
    collects_from_supplier boolean DEFAULT false NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    updated_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT courier_service_courier_name_check CHECK (((length(btrim(courier_name)) >= 2) AND (length(btrim(courier_name)) <= 60))),
    CONSTRAINT courier_service_default_active_ck CHECK (((NOT is_default) OR (status = 'active'::text))),
    CONSTRAINT courier_service_estimate_text_check CHECK (((estimate_text = btrim(estimate_text)) AND ((length(estimate_text) >= 3) AND (length(estimate_text) <= 60)) AND (estimate_text !~ '[\n\r]'::text))),
    CONSTRAINT courier_service_max_business_days_check CHECK (((max_business_days >= 1) AND (max_business_days <= 30))),
    CONSTRAINT courier_service_pickup_weekdays_check CHECK ((((cardinality(pickup_weekdays) >= 1) AND (cardinality(pickup_weekdays) <= 7)) AND (pickup_weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]))),
    CONSTRAINT courier_service_service_name_check CHECK (((length(btrim(service_name)) >= 2) AND (length(btrim(service_name)) <= 60))),
    CONSTRAINT courier_service_status_check CHECK ((status = ANY (ARRAY['active'::text, 'retired'::text])))
);

CREATE TABLE public.delivery_override (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    change_id uuid NOT NULL,
    order_id uuid NOT NULL,
    to_type text NOT NULL,
    slot_id uuid,
    delivery_date date,
    window_start timestamp with time zone,
    window_end timestamp with time zone,
    courier_service_id uuid,
    collection text,
    paid_delivery_cents integer NOT NULL,
    courier_fee_cents integer,
    difference_cents integer,
    compensation text NOT NULL,
    amount_cents integer NOT NULL,
    points integer,
    points_entry_id uuid,
    refund_id uuid,
    compensation_note text,
    actor_sub text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_override_amount_cents_check CHECK ((amount_cents >= 0)),
    CONSTRAINT delivery_override_back_ck CHECK (((to_type = 'courier'::text) OR ((compensation = 'none'::text) AND (amount_cents = 0)))),
    CONSTRAINT delivery_override_collection_check CHECK ((collection = ANY (ARRAY['hub'::text, 'supplier'::text]))),
    CONSTRAINT delivery_override_compensation_check CHECK ((compensation = ANY (ARRAY['points_difference'::text, 'free_delivery_points'::text, 'free_delivery_refund'::text, 'refund_difference'::text, 'none'::text]))),
    CONSTRAINT delivery_override_compensation_note_check CHECK (((compensation_note IS NULL) OR (length(compensation_note) <= 500))),
    CONSTRAINT delivery_override_courier_ck CHECK ((((to_type = 'courier'::text) = (courier_service_id IS NOT NULL)) AND ((to_type = 'courier'::text) = (collection IS NOT NULL)) AND ((to_type = 'courier'::text) = (courier_fee_cents IS NOT NULL)) AND ((to_type = 'courier'::text) = (difference_cents IS NOT NULL)))),
    CONSTRAINT delivery_override_courier_fee_cents_check CHECK ((courier_fee_cents >= 0)),
    CONSTRAINT delivery_override_difference_cents_check CHECK ((difference_cents >= 0)),
    CONSTRAINT delivery_override_means_ck CHECK ((((compensation = ANY (ARRAY['points_difference'::text, 'free_delivery_points'::text])) AND (refund_id IS NULL) AND (points IS NOT NULL)) OR ((compensation = ANY (ARRAY['free_delivery_refund'::text, 'refund_difference'::text])) AND (points_entry_id IS NULL) AND (points IS NULL)) OR ((compensation = 'none'::text) AND (points_entry_id IS NULL) AND (refund_id IS NULL) AND (points IS NULL) AND (amount_cents = 0)))),
    CONSTRAINT delivery_override_none_note_ck CHECK (((compensation <> 'none'::text) OR (to_type = 'effy'::text) OR ((compensation_note IS NOT NULL) AND (btrim(compensation_note) <> ''::text)))),
    CONSTRAINT delivery_override_paid_delivery_cents_check CHECK ((paid_delivery_cents >= 0)),
    CONSTRAINT delivery_override_points_check CHECK ((points >= 0)),
    CONSTRAINT delivery_override_to_type_check CHECK ((to_type = ANY (ARRAY['effy'::text, 'courier'::text]))),
    CONSTRAINT delivery_override_window_ck CHECK ((((slot_id IS NULL) = (delivery_date IS NULL)) AND ((slot_id IS NULL) = (window_start IS NULL)) AND ((slot_id IS NULL) = (window_end IS NULL))))
);

CREATE TABLE public.delivery_slot (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    cutoff_time time without time zone NOT NULL,
    capacity integer,
    status text DEFAULT 'active'::text NOT NULL,
    updated_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    any_time boolean DEFAULT false NOT NULL,
    CONSTRAINT delivery_slot_any_time_active_ck CHECK (((NOT any_time) OR (status = 'active'::text))),
    CONSTRAINT delivery_slot_capacity_ck CHECK ((capacity >= 1)),
    CONSTRAINT delivery_slot_cutoff_ck CHECK ((cutoff_time <= start_time)),
    CONSTRAINT delivery_slot_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text]))),
    CONSTRAINT delivery_slot_window_ck CHECK ((end_time > start_time))
);

CREATE TABLE public.delivery_slot_booking (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slot_id uuid NOT NULL,
    delivery_date date NOT NULL,
    order_id uuid NOT NULL,
    state text NOT NULL,
    held_until timestamp with time zone,
    window_start timestamp with time zone NOT NULL,
    window_end timestamp with time zone NOT NULL,
    over_capacity boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_slot_booking_hold_ck CHECK (((state <> 'held'::text) OR (held_until IS NOT NULL))),
    CONSTRAINT delivery_slot_booking_span_ck CHECK ((window_end > window_start)),
    CONSTRAINT delivery_slot_booking_state_check CHECK ((state = ANY (ARRAY['held'::text, 'confirmed'::text, 'released'::text])))
);

CREATE TABLE public.delivery_slot_premium (
    plan_id uuid NOT NULL,
    slot_id uuid NOT NULL,
    add_amount numeric(12,2) NOT NULL,
    CONSTRAINT delivery_slot_premium_add_amount_check CHECK ((add_amount > (0)::numeric))
);

CREATE TABLE public.delivery_zone (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    updated_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_zone_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))
);

CREATE TABLE public.order_courier_collection_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    from_mode text NOT NULL,
    to_mode text NOT NULL,
    actor_sub text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_courier_collection_change_from_mode_check CHECK ((from_mode = ANY (ARRAY['hub'::text, 'supplier'::text]))),
    CONSTRAINT order_courier_collection_change_moves_ck CHECK ((from_mode <> to_mode)),
    CONSTRAINT order_courier_collection_change_note_check CHECK (((note IS NULL) OR (length(note) <= 500))),
    CONSTRAINT order_courier_collection_change_to_mode_check CHECK ((to_mode = ANY (ARRAY['hub'::text, 'supplier'::text])))
);

CREATE TABLE public.order_delivery_type_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    from_type text,
    to_type text NOT NULL,
    reason text NOT NULL,
    actor_kind text NOT NULL,
    actor_sub text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_delivery_type_change_actor_ck CHECK (((actor_kind = 'staff'::text) = (actor_sub IS NOT NULL))),
    CONSTRAINT order_delivery_type_change_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['checkout'::text, 'staff'::text]))),
    CONSTRAINT order_delivery_type_change_from_type_check CHECK ((from_type = ANY (ARRAY['effy'::text, 'courier'::text]))),
    CONSTRAINT order_delivery_type_change_moves_ck CHECK ((from_type IS DISTINCT FROM to_type)),
    CONSTRAINT order_delivery_type_change_note_check CHECK (((note IS NULL) OR (length(note) <= 500))),
    CONSTRAINT order_delivery_type_change_reason_check CHECK ((reason = ANY (ARRAY['in_coverage'::text, 'out_of_coverage'::text, 'no_window'::text, 'staff_change'::text]))),
    CONSTRAINT order_delivery_type_change_to_type_check CHECK ((to_type = ANY (ARRAY['effy'::text, 'courier'::text])))
);

CREATE TABLE public.order_package_delivery (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    shop_id uuid NOT NULL,
    method text NOT NULL,
    promised_from date,
    promised_to date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    slot_id uuid,
    window_start timestamp with time zone,
    window_end timestamp with time zone,
    CONSTRAINT order_package_delivery_method_check CHECK ((method = ANY (ARRAY['same_day'::text, 'standard'::text]))),
    CONSTRAINT order_package_delivery_window_ck CHECK ((((slot_id IS NULL) AND (window_start IS NULL) AND (window_end IS NULL)) OR ((slot_id IS NOT NULL) AND (window_start IS NOT NULL) AND (window_end IS NOT NULL))))
);

ALTER TABLE ONLY public.carrier_handoff
    ADD CONSTRAINT carrier_handoff_package_uq UNIQUE (shop_fulfillment_id);
ALTER TABLE ONLY public.carrier_handoff
    ADD CONSTRAINT carrier_handoff_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.courier_consignment_event
    ADD CONSTRAINT courier_consignment_event_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.courier_consignment
    ADD CONSTRAINT courier_consignment_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.courier_excluded_postcode
    ADD CONSTRAINT courier_excluded_postcode_pkey PRIMARY KEY (postcode);
ALTER TABLE ONLY public.courier_service
    ADD CONSTRAINT courier_service_name_uq UNIQUE (courier_name, service_name);
ALTER TABLE ONLY public.courier_service
    ADD CONSTRAINT courier_service_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_change_id_key UNIQUE (change_id);
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_points_entry_id_key UNIQUE (points_entry_id);
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_refund_id_key UNIQUE (refund_id);
ALTER TABLE ONLY public.delivery_slot_booking
    ADD CONSTRAINT delivery_slot_booking_order_uq UNIQUE (order_id);
ALTER TABLE ONLY public.delivery_slot_booking
    ADD CONSTRAINT delivery_slot_booking_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.delivery_slot
    ADD CONSTRAINT delivery_slot_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.delivery_slot_premium
    ADD CONSTRAINT delivery_slot_premium_pkey PRIMARY KEY (plan_id, slot_id);
ALTER TABLE ONLY public.delivery_slot
    ADD CONSTRAINT delivery_slot_window_uq UNIQUE (start_time, end_time);
ALTER TABLE ONLY public.delivery_zone
    ADD CONSTRAINT delivery_zone_code_key UNIQUE (code);
ALTER TABLE ONLY public.delivery_zone
    ADD CONSTRAINT delivery_zone_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.order_courier_collection_change
    ADD CONSTRAINT order_courier_collection_change_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.order_delivery_type_change
    ADD CONSTRAINT order_delivery_type_change_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.order_package_delivery
    ADD CONSTRAINT order_package_delivery_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.order_package_delivery
    ADD CONSTRAINT order_package_delivery_uq UNIQUE (order_id, shop_id);

CREATE INDEX courier_consignment_event_idx ON public.courier_consignment_event USING btree (consignment_id, created_at);
CREATE UNIQUE INDEX courier_consignment_live_uq ON public.courier_consignment USING btree (shop_fulfillment_id) WHERE (state <> 'cancelled'::text);
CREATE INDEX courier_consignment_state_idx ON public.courier_consignment USING btree (state, updated_at);
CREATE UNIQUE INDEX courier_service_one_default_uq ON public.courier_service USING btree (is_default) WHERE is_default;
CREATE INDEX delivery_override_order_idx ON public.delivery_override USING btree (order_id, created_at);
CREATE UNIQUE INDEX delivery_slot_any_time_uq ON public.delivery_slot USING btree ((true)) WHERE any_time;
CREATE INDEX delivery_slot_booking_slot_idx ON public.delivery_slot_booking USING btree (slot_id, delivery_date);
CREATE INDEX delivery_slot_premium_slot_idx ON public.delivery_slot_premium USING btree (slot_id);
CREATE INDEX order_courier_collection_change_order_idx ON public.order_courier_collection_change USING btree (order_id, created_at);
CREATE UNIQUE INDEX order_delivery_type_change_first_uq ON public.order_delivery_type_change USING btree (order_id) WHERE (from_type IS NULL);
CREATE INDEX order_delivery_type_change_order_idx ON public.order_delivery_type_change USING btree (order_id, created_at);
CREATE INDEX order_package_delivery_order_idx ON public.order_package_delivery USING btree (order_id);
CREATE INDEX order_package_delivery_shop_idx ON public.order_package_delivery USING btree (shop_id);
CREATE TABLE public.stock_hold (
    order_id uuid NOT NULL REFERENCES public."order"(id) ON DELETE CASCADE,
    variant_id uuid NOT NULL REFERENCES public.product_variant(id) ON DELETE CASCADE,
    customer_id uuid NOT NULL REFERENCES public.customer(id),
    quantity integer NOT NULL,
    held_until timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    PRIMARY KEY (order_id, variant_id),
    CONSTRAINT stock_hold_quantity_check CHECK (quantity > 0)
);
CREATE INDEX stock_hold_variant_idx ON public.stock_hold (variant_id, held_until);
CREATE INDEX stock_hold_customer_idx ON public.stock_hold (customer_id);

ALTER TABLE ONLY public.carrier_handoff
    ADD CONSTRAINT carrier_handoff_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.courier_consignment
    ADD CONSTRAINT courier_consignment_courier_service_id_fkey FOREIGN KEY (courier_service_id) REFERENCES public.courier_service(id);
ALTER TABLE ONLY public.courier_consignment_event
    ADD CONSTRAINT courier_consignment_event_consignment_id_fkey FOREIGN KEY (consignment_id) REFERENCES public.courier_consignment(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.courier_consignment
    ADD CONSTRAINT courier_consignment_shop_fulfillment_id_fkey FOREIGN KEY (shop_fulfillment_id) REFERENCES public.shop_fulfillment(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_change_id_fkey FOREIGN KEY (change_id) REFERENCES public.order_delivery_type_change(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_courier_service_id_fkey FOREIGN KEY (courier_service_id) REFERENCES public.courier_service(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_points_entry_id_fkey FOREIGN KEY (points_entry_id) REFERENCES public.points_entry(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_refund_id_fkey FOREIGN KEY (refund_id) REFERENCES public.refund(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_override
    ADD CONSTRAINT delivery_override_slot_id_fkey FOREIGN KEY (slot_id) REFERENCES public.delivery_slot(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_slot_booking
    ADD CONSTRAINT delivery_slot_booking_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.delivery_slot_booking
    ADD CONSTRAINT delivery_slot_booking_slot_id_fkey FOREIGN KEY (slot_id) REFERENCES public.delivery_slot(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.delivery_slot_premium
    ADD CONSTRAINT delivery_slot_premium_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.delivery_fee_plan(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.delivery_slot_premium
    ADD CONSTRAINT delivery_slot_premium_slot_id_fkey FOREIGN KEY (slot_id) REFERENCES public.delivery_slot(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.delivery_zone_postcode
    ADD CONSTRAINT delivery_zone_postcode_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.delivery_zone(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.driver_zone_capability
    ADD CONSTRAINT driver_zone_capability_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.delivery_zone(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.order_courier_collection_change
    ADD CONSTRAINT order_courier_collection_change_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;
ALTER TABLE ONLY public."order"
    ADD CONSTRAINT order_courier_service_id_fkey FOREIGN KEY (courier_service_id) REFERENCES public.courier_service(id);
ALTER TABLE ONLY public.order_delivery_type_change
    ADD CONSTRAINT order_delivery_type_change_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.order_package_delivery
    ADD CONSTRAINT order_package_delivery_order_id_fkey FOREIGN KEY (order_id) REFERENCES public."order"(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.order_package_delivery
    ADD CONSTRAINT order_package_delivery_shop_id_fkey FOREIGN KEY (shop_id) REFERENCES public.shop(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.order_package_delivery
    ADD CONSTRAINT order_package_delivery_slot_id_fkey FOREIGN KEY (slot_id) REFERENCES public.delivery_slot(id) ON DELETE RESTRICT;
ALTER TABLE ONLY public.round_stop
    ADD CONSTRAINT round_stop_zone_id_fkey FOREIGN KEY (zone_id) REFERENCES public.delivery_zone(id) ON DELETE SET NULL;

CREATE VIEW public.delivery_slot_load AS
 SELECT slot_id,
    delivery_date,
    (count(*) FILTER (WHERE ((state = 'confirmed'::text) OR ((state = 'held'::text) AND (held_until > now())))))::integer AS booked,
    (count(*) FILTER (WHERE ((state = 'confirmed'::text) AND over_capacity)))::integer AS over_capacity
   FROM public.delivery_slot_booking b
  GROUP BY slot_id, delivery_date;

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.carrier_handoff TO effy_shopper;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.courier_consignment TO effy_shopper;
GRANT SELECT,INSERT ON TABLE public.courier_consignment_event TO effy_shopper;
GRANT SELECT ON TABLE public.courier_excluded_postcode TO effy_shopper;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.courier_service TO effy_shopper;
GRANT SELECT,INSERT ON TABLE public.delivery_override TO effy_shopper;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_slot TO effy_shopper;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_slot_booking TO effy_shopper;
GRANT SELECT ON TABLE public.delivery_slot_premium TO effy_shopper;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.delivery_zone TO effy_shopper;
GRANT SELECT,INSERT ON TABLE public.order_courier_collection_change TO effy_shopper;
GRANT SELECT,INSERT ON TABLE public.order_delivery_type_change TO effy_shopper;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.order_package_delivery TO effy_shopper;

-- The default privileges gave the re-created tables full rights; put back exactly what they had.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.courier_excluded_postcode, public.delivery_slot_premium FROM effy_shopper;
REVOKE UPDATE, DELETE ON TABLE public.courier_consignment_event, public.delivery_override,
    public.order_courier_collection_change, public.order_delivery_type_change FROM effy_shopper;
CREATE INDEX delivery_zone_postcode_zone_idx ON public.delivery_zone_postcode USING btree (zone_id);
ALTER TABLE public.delivery_zone_postcode ADD CONSTRAINT delivery_zone_postcode_review_only_ck CHECK (((NOT review_only) OR (zone_id IS NULL)));

-- The functions as they were.
DROP FUNCTION public.coverage_for_postcode(text, boolean);
DROP FUNCTION public.courier_reaches_postcode(text);
DROP FUNCTION public.courier_delivery_state();

-- +goose StatementBegin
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
    -- On, but nothing can sell it yet: no courier fee table, or no default courier service.
    IF NOT EXISTS (SELECT 1 FROM public.courier_service c WHERE c.is_default AND c.status = 'active')
       OR NOT EXISTS (SELECT 1 FROM public.delivery_fee_plan p WHERE p.kind = 'courier' AND p.is_active) THEN
        RETURN 'courier_not_ready';
    END IF;
    RETURN 'courier_offered';
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION public.courier_parcel_collection(p_delivery_type text, p_mode text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
    SELECT CASE WHEN p_delivery_type = 'courier' AND p_mode = 'supplier' THEN 'supplier' ELSE 'hub' END;
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION public.courier_reaches_postcode(p_postcode text) RETURNS text
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
    v_state text;
BEGIN
    -- A courier cannot be booked to a place the country's place data does not know.
    IF NOT EXISTS (SELECT 1 FROM public.locality l WHERE l.postcode = p_postcode) THEN
        RETURN 'unknown_postcode';
    END IF;
    v_state := public.courier_delivery_state();
    IF v_state = 'courier_off' THEN
        RETURN v_state;
    END IF;
    IF EXISTS (SELECT 1 FROM public.courier_excluded_postcode x WHERE x.postcode = p_postcode) THEN
        RETURN 'courier_excluded';
    END IF;
    RETURN v_state;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.coverage_computed_distance_km(p_postcode text) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
    SELECT round(public.haversine_km(s.hub_latitude, s.hub_longitude, l.latitude, l.longitude), 2)
      FROM public.delivery_settings s
      CROSS JOIN LATERAL (
          SELECT latitude, longitude
            FROM public.locality
           WHERE postcode = p_postcode AND latitude IS NOT NULL AND longitude IS NOT NULL
           ORDER BY address_count DESC, name
           LIMIT 1
      ) l
     WHERE s.id = 1;
$$;
-- +goose StatementEnd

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

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.delivery_plan_gaps(p_plan uuid) RETURNS TABLE(code text, blocking boolean, detail jsonb)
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

        RETURN QUERY
            SELECT 'premium_on_disabled_slot'::text, false,
                   jsonb_build_object('slotId', s.id, 'start', to_char(s.start_time, 'HH24:MI'), 'end', to_char(s.end_time, 'HH24:MI'))
              FROM public.delivery_slot_premium p
              JOIN public.delivery_slot s ON s.id = p.slot_id
             WHERE p.plan_id = p_plan AND s.status <> 'active';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.delivery_weight_band b WHERE b.plan_id = p_plan) THEN
        RETURN QUERY SELECT 'weight_bands_missing'::text, true, '{}'::jsonb;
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

    -- Not a gap in the pricing — a thing a person must have meant. Delivery can then be $0 without
    -- the free-delivery amount, so activation asks for it to be confirmed.
    IF v_plan.floor_amount = 0 THEN
        RETURN QUERY SELECT 'floor_is_zero'::text, false, '{}'::jsonb;
    END IF;
END
$_$;
-- +goose StatementEnd
