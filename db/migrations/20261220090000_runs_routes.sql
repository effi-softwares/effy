-- 135 Runs, routes and failed deliveries (specs/135-runs-route-engine; warehouse programme spec C, constitution v4.8.0).
--
-- • delivery_settings: the day's run times (each after the cut-off) and every routing value an operator tunes - drivers'
--   quarters, max stops, speed, minutes per pickup/drop, road factor, balance, the exceptions alert threshold and how long
--   a reported driver location stays fresh. The four timing settings of the old operation go.
-- • delivery_run (one row per run time per day, planned once by the fleet's one-minute planner), delivery_run_waiting (what
--   a run could not place, and why), route + route_stop (one writer: @effy/edge-shared/routing store.ts), delivery_attempt
--   (one row per failed drop - an order's attempts are their count), driver_location (latest only, on duty only).
-- • order.could_not_deliver_at: set once when an order reaches the attempts limit; commerce's reconciler refunds its items.
-- • package_handover / label_read: round_id → route_id; steps pack, pickup, courier_handover, deliver, return (+ lookup).
--   Rows of the old steps (collect, checkin, load) point at dropped rounds and are deleted (dev data is dummy).
-- • delivery_proof is re-created on route_stop (method `code` added).
-- • public.postcode_point: a postcode's point (its locality with the most addresses) - the one rule for fee distance and
--   routing; coverage_computed_distance_km calls it.
-- • Dropped: driver_round, round_stop, round_package, round_sequence_waiver, dispatch_wave, hub_checkin,
--   delivery_collection_run, driver_zone_capability, assignment_exclusion, package_hold, delivery_attempt_failure,
--   package_arrival, parcel_return, round_opens_at, the eleven driver notification types of the old operation.

-- +goose Up

-- ── settings ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- 1-8 run times, ascending and distinct. "Each after the cut-off" is the admin service's rule (409
-- run_time_before_cutoff, checked whichever of the two moves): a database check across the two columns would refuse
-- the cut-off fixtures every delivery-day test relies on.
-- +goose StatementBegin
CREATE FUNCTION public.run_times_ok(p_times time[]) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    AS $$
    SELECT cardinality(p_times) BETWEEN 1 AND 8
       AND NOT EXISTS (SELECT 1 FROM unnest(p_times) t WHERE t IS NULL)
       AND p_times = ARRAY(SELECT DISTINCT t FROM unnest(p_times) t ORDER BY t)
$$;
-- +goose StatementEnd

ALTER TABLE public.delivery_settings
    ADD COLUMN run_times time[] NOT NULL DEFAULT '{13:00,15:00}',
    ADD COLUMN quarters_address text,
    ADD COLUMN quarters_latitude numeric(9,6),
    ADD COLUMN quarters_longitude numeric(9,6),
    ADD COLUMN max_stops_per_route integer NOT NULL DEFAULT 25,
    ADD COLUMN average_speed_kmh numeric(5,1) NOT NULL DEFAULT 30,
    ADD COLUMN minutes_per_pickup numeric(4,1) NOT NULL DEFAULT 5,
    ADD COLUMN minutes_per_drop numeric(4,1) NOT NULL DEFAULT 4,
    ADD COLUMN road_factor numeric(3,2) NOT NULL DEFAULT 1.30,
    ADD COLUMN balance_weight numeric(4,2) NOT NULL DEFAULT 0.50,
    ADD COLUMN exceptions_alert_threshold integer NOT NULL DEFAULT 10,
    ADD COLUMN location_fresh_minutes integer NOT NULL DEFAULT 15;

ALTER TABLE public.delivery_settings
    ADD CONSTRAINT delivery_settings_run_times_ck CHECK (public.run_times_ok(run_times)),
    ADD CONSTRAINT delivery_settings_quarters_pair_ck CHECK ((quarters_latitude IS NULL) = (quarters_longitude IS NULL)),
    ADD CONSTRAINT delivery_settings_quarters_au_ck CHECK (quarters_latitude IS NULL
        OR (quarters_latitude BETWEEN -44 AND -10 AND quarters_longitude BETWEEN 112 AND 154)),
    ADD CONSTRAINT delivery_settings_quarters_address_ck CHECK (quarters_address IS NULL
        OR (btrim(quarters_address) <> '' AND char_length(quarters_address) <= 200)),
    ADD CONSTRAINT delivery_settings_routing_ck CHECK (
            max_stops_per_route BETWEEN 1 AND 100
        AND average_speed_kmh BETWEEN 5 AND 120
        AND minutes_per_pickup BETWEEN 0 AND 60
        AND minutes_per_drop BETWEEN 0 AND 60
        AND road_factor BETWEEN 1.00 AND 3.00
        AND balance_weight BETWEEN 0 AND 10
        AND exceptions_alert_threshold BETWEEN 0 AND 1000
        AND location_fresh_minutes BETWEEN 1 AND 120);

ALTER TABLE public.delivery_settings
    DROP COLUMN planning_lead_min,
    DROP COLUMN per_stop_allowance_min,
    DROP COLUMN load_overdue_min,
    DROP COLUMN checkin_overdue_min;

-- ── a postcode's point (one rule for fee distance and routing) ──────────────────────────────────────────────────────
-- +goose StatementBegin
CREATE FUNCTION public.postcode_point(p text) RETURNS TABLE(latitude numeric, longitude numeric)
    LANGUAGE sql STABLE
    AS $$
    SELECT l.latitude, l.longitude
      FROM public.locality l
     WHERE l.postcode = p AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL
     ORDER BY l.address_count DESC, l.name
     LIMIT 1
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.coverage_computed_distance_km(p_postcode text) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
    SELECT round(public.haversine_km(s.pricing_latitude, s.pricing_longitude, pp.latitude, pp.longitude), 2)
      FROM public.delivery_settings s
      CROSS JOIN LATERAL public.postcode_point(p_postcode) pp
     WHERE s.id = 1;
$$;
-- +goose StatementEnd

-- ── runs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.delivery_run (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_date date NOT NULL,
    run_time time NOT NULL,
    status text NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'planned', 'could_not_plan')),
    planned_at timestamp with time zone,
    late boolean NOT NULL DEFAULT false,
    reason text CHECK (reason IN ('quarters_not_set', 'settings_missing', 'failed', 'missed')),
    planned_by_sub text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT delivery_run_slot_uq UNIQUE (run_date, run_time),
    CONSTRAINT delivery_run_planned_ck CHECK ((status = 'planned') = (planned_at IS NOT NULL)),
    CONSTRAINT delivery_run_reason_ck CHECK ((status = 'could_not_plan') = (reason IS NOT NULL))
);
CREATE INDEX delivery_run_due_idx ON public.delivery_run (run_date, run_time) WHERE status = 'scheduled';

CREATE TABLE public.delivery_run_waiting (
    run_id uuid NOT NULL REFERENCES public.delivery_run(id) ON DELETE CASCADE,
    order_id uuid NOT NULL REFERENCES public."order"(id) ON DELETE CASCADE,
    reason text NOT NULL CHECK (reason IN ('waiting_for_rest', 'no_driver', 'no_van_can_carry', 'too_many_stops',
                                           'shift_time', 'no_location')),
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    PRIMARY KEY (run_id, order_id)
);
CREATE INDEX delivery_run_waiting_order_idx ON public.delivery_run_waiting (order_id, created_at DESC);

-- ── routes ───────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.route (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id uuid REFERENCES public.delivery_run(id) ON DELETE RESTRICT,
    number integer NOT NULL CHECK (number >= 1),
    driver_id uuid NOT NULL REFERENCES public.driver(id) ON DELETE RESTRICT,
    vehicle_id uuid NOT NULL REFERENCES public.vehicle(id) ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'started', 'finished', 'ended')),
    start_kind text NOT NULL CHECK (start_kind IN ('quarters', 'location', 'last_stop')),
    start_latitude numeric(9,6) NOT NULL,
    start_longitude numeric(9,6) NOT NULL,
    length_km numeric(7,2) NOT NULL CHECK (length_km >= 0),
    minutes integer NOT NULL CHECK (minutes >= 0),
    grams integer NOT NULL CHECK (grams >= 0),
    chilled boolean NOT NULL DEFAULT false,
    frozen boolean NOT NULL DEFAULT false,
    review_set text CHECK (review_set IN ('apple', 'google')),
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    ended_at timestamp with time zone,
    ended_reason text,
    ended_by_sub text,
    CONSTRAINT route_run_or_review_ck CHECK (run_id IS NOT NULL OR review_set IS NOT NULL),
    CONSTRAINT route_started_ck CHECK (status = 'planned' OR status = 'ended' OR started_at IS NOT NULL),
    CONSTRAINT route_finished_ck CHECK ((status = 'finished') = (finished_at IS NOT NULL)),
    CONSTRAINT route_ended_ck CHECK ((status = 'ended') = (ended_at IS NOT NULL)
        AND (status <> 'ended' OR (ended_reason IS NOT NULL AND btrim(ended_reason) <> ''
                                   AND char_length(ended_reason) <= 300))),
    CONSTRAINT route_number_uq UNIQUE (run_id, number)
);
CREATE UNIQUE INDEX route_live_driver_uq ON public.route (driver_id) WHERE status IN ('planned', 'started');
CREATE INDEX route_run_idx ON public.route (run_id);
CREATE INDEX route_driver_idx ON public.route (driver_id, created_at DESC);

CREATE TABLE public.route_stop (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    route_id uuid NOT NULL REFERENCES public.route(id) ON DELETE CASCADE,
    seq integer NOT NULL CHECK (seq >= 1),
    kind text NOT NULL CHECK (kind IN ('pickup', 'drop', 'return')),
    shop_id uuid REFERENCES public.shop(id) ON DELETE RESTRICT,
    order_id uuid REFERENCES public."order"(id) ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'arrived', 'done', 'failed', 'removed')),
    removed_reason text CHECK (removed_reason IN ('reopened', 'cancelled', 'day_changed', 'moved', 'bag_missing',
                                                  'route_ended', 'driver_off_duty', 'day_over')),
    arrived_at timestamp with time zone,
    finished_at timestamp with time zone,
    change_id uuid,
    CONSTRAINT route_stop_target_ck CHECK ((kind = 'drop' AND order_id IS NOT NULL AND shop_id IS NULL)
        OR (kind IN ('pickup', 'return') AND shop_id IS NOT NULL AND order_id IS NULL)),
    CONSTRAINT route_stop_failed_ck CHECK (status <> 'failed' OR kind = 'drop'),
    CONSTRAINT route_stop_removed_ck CHECK ((status = 'removed') = (removed_reason IS NOT NULL)
        AND (status <> 'removed' OR kind IN ('drop', 'pickup'))),
    CONSTRAINT route_stop_seq_uq UNIQUE (route_id, seq) DEFERRABLE INITIALLY IMMEDIATE
);
CREATE UNIQUE INDEX route_stop_live_drop_uq ON public.route_stop (order_id)
    WHERE kind = 'drop' AND status IN ('pending', 'arrived');
CREATE UNIQUE INDEX route_stop_open_return_uq ON public.route_stop (route_id, shop_id)
    WHERE kind = 'return' AND status IN ('pending', 'arrived');
CREATE UNIQUE INDEX route_stop_pickup_uq ON public.route_stop (route_id, shop_id)
    WHERE kind = 'pickup' AND status <> 'removed';
CREATE UNIQUE INDEX route_stop_change_uq ON public.route_stop (change_id) WHERE change_id IS NOT NULL;
CREATE INDEX route_stop_order_idx ON public.route_stop (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX route_stop_shop_idx ON public.route_stop (shop_id) WHERE shop_id IS NOT NULL;

-- ── failed drops ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- Append-only for the application (routes-writer.guard.test.ts): the fail step inserts; erasure and the 180-day photo
-- clean-up only clear the note / photo and stamp when.
CREATE TABLE public.delivery_attempt (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES public."order"(id) ON DELETE CASCADE,
    stop_id uuid NOT NULL REFERENCES public.route_stop(id) ON DELETE CASCADE,
    driver_id uuid NOT NULL REFERENCES public.driver(id) ON DELETE RESTRICT,
    reason text NOT NULL CHECK (reason IN ('nobody_home', 'wrong_address', 'customer_refused', 'access_blocked', 'other')),
    note text CHECK (note IS NULL OR (btrim(note) <> '' AND char_length(note) <= 500)),
    photo_key text,
    note_erased_at timestamp with time zone,
    photo_removed_at timestamp with time zone,
    failed_at timestamp with time zone NOT NULL,
    change_id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT delivery_attempt_stop_uq UNIQUE (stop_id),
    CONSTRAINT delivery_attempt_change_uq UNIQUE (change_id),
    CONSTRAINT delivery_attempt_other_note_ck CHECK (reason <> 'other' OR note IS NOT NULL OR note_erased_at IS NOT NULL),
    CONSTRAINT delivery_attempt_photo_ck CHECK (reason = 'other' OR photo_key IS NOT NULL OR photo_removed_at IS NOT NULL),
    CONSTRAINT delivery_attempt_photo_removed_ck CHECK (photo_removed_at IS NULL OR photo_key IS NULL)
);
CREATE INDEX delivery_attempt_order_idx ON public.delivery_attempt (order_id, failed_at);

-- ── a driver's latest location (on duty only) ────────────────────────────────────────────────────────────────────────
CREATE TABLE public.driver_location (
    driver_id uuid PRIMARY KEY REFERENCES public.driver(id) ON DELETE CASCADE,
    latitude numeric(9,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude numeric(9,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    accuracy_m integer CHECK (accuracy_m IS NULL OR accuracy_m >= 0),
    recorded_at timestamp with time zone NOT NULL
);

-- ── orders ───────────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public."order" ADD COLUMN could_not_deliver_at timestamp with time zone;
CREATE INDEX order_could_not_deliver_idx ON public."order" (could_not_deliver_at) WHERE could_not_deliver_at IS NOT NULL;

ALTER TABLE public.order_delivery_day_change DROP CONSTRAINT order_delivery_day_change_actor_ck;
ALTER TABLE public.order_delivery_day_change ADD CONSTRAINT order_delivery_day_change_actor_ck CHECK (
       (actor_kind = 'staff' AND actor_sub IS NOT NULL AND reason IS NOT NULL AND btrim(reason) <> ''
        AND char_length(reason) <= 500)
    OR (actor_kind IN ('checkout', 'retry') AND actor_sub IS NULL AND reason IS NULL));

-- ── refunds: the could-not-deliver refund (items only, by the system) ───────────────────────────────────────────────
ALTER TABLE public.refund DROP CONSTRAINT refund_reason_check;
ALTER TABLE public.refund ADD CONSTRAINT refund_reason_check CHECK (reason IN ('item_not_supplied', 'item_unusable',
    'order_cancelled', 'goodwill', 'external', 'order_abandoned', 'could_not_deliver'));
ALTER TABLE public.refund ADD CONSTRAINT refund_could_not_deliver_ck
    CHECK (reason <> 'could_not_deliver' OR (kind = 'item' AND actor_kind = 'system'));

-- ── package events ───────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.fulfillment_event DROP CONSTRAINT fulfillment_event_event_type_check;
ALTER TABLE public.fulfillment_event ADD CONSTRAINT fulfillment_event_event_type_check CHECK (event_type IN (
    'state_changed', 'item_gathered', 'note_added', 'tags_changed', 'cant_supply', 'courier_sent', 'tracking_changed',
    'bag_returned', 'bag_missing', 'picked_up'));

-- ── hand-overs and reads: routes, and the steps that exist ──────────────────────────────────────────────────────────
DELETE FROM public.package_handover WHERE step IN ('collect', 'checkin', 'load');
DELETE FROM public.label_read WHERE step IN ('collect', 'checkin', 'load');

ALTER TABLE public.package_handover DROP CONSTRAINT package_handover_round_id_fkey;
ALTER TABLE public.package_handover DROP CONSTRAINT package_handover_step_check;
UPDATE public.package_handover SET round_id = NULL;
ALTER TABLE public.package_handover RENAME COLUMN round_id TO route_id;
ALTER TABLE public.package_handover ADD CONSTRAINT package_handover_route_id_fkey
    FOREIGN KEY (route_id) REFERENCES public.route(id);
ALTER TABLE public.package_handover ADD CONSTRAINT package_handover_step_check
    CHECK (step IN ('pack', 'pickup', 'courier_handover', 'deliver', 'return'));
CREATE INDEX package_handover_route_idx ON public.package_handover (route_id) WHERE route_id IS NOT NULL;

ALTER TABLE public.label_read DROP CONSTRAINT label_read_round_id_fkey;
ALTER TABLE public.label_read DROP CONSTRAINT label_read_step_check;
UPDATE public.label_read SET round_id = NULL;
ALTER TABLE public.label_read RENAME COLUMN round_id TO route_id;
ALTER TABLE public.label_read ADD CONSTRAINT label_read_route_id_fkey
    FOREIGN KEY (route_id) REFERENCES public.route(id) ON DELETE SET NULL;
ALTER TABLE public.label_read ADD CONSTRAINT label_read_step_check
    CHECK (step IN ('pack', 'pickup', 'deliver', 'return', 'lookup'));

-- ── proof of delivery, on a drop stop ────────────────────────────────────────────────────────────────────────────────
DROP TABLE public.delivery_proof;
CREATE TABLE public.delivery_proof (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    stop_id uuid NOT NULL REFERENCES public.route_stop(id) ON DELETE CASCADE,
    method text NOT NULL CHECK (method IN ('photo', 'signature', 'code', 'contactless')),
    media_key text,
    note text CHECK (note IS NULL OR char_length(note) <= 500),
    captured_by_driver_id uuid NOT NULL REFERENCES public.driver(id),
    captured_at timestamp with time zone NOT NULL,
    change_id uuid NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    media_removed_at timestamp with time zone,
    CONSTRAINT delivery_proof_stop_uq UNIQUE (stop_id),
    CONSTRAINT delivery_proof_change_uq UNIQUE (change_id),
    CONSTRAINT delivery_proof_media_ck CHECK (method NOT IN ('photo', 'signature')
        OR media_key IS NOT NULL OR media_removed_at IS NOT NULL),
    CONSTRAINT delivery_proof_removed_ck CHECK (media_removed_at IS NULL OR media_key IS NULL)
);
CREATE INDEX delivery_proof_captured_idx ON public.delivery_proof (captured_at DESC);

-- ── review demo sets: a demo route in place of two rounds ───────────────────────────────────────────────────────────
ALTER TABLE public.review_demo_set DROP COLUMN collection_round_id;
ALTER TABLE public.review_demo_set DROP COLUMN delivery_round_id;
ALTER TABLE public.review_demo_set ADD COLUMN route_id uuid REFERENCES public.route(id) ON DELETE SET NULL;

-- ── notifications: the old operation's eleven driver types go, routes' come ─────────────────────────────────────────
DELETE FROM public.notification WHERE type IN ('run_assigned', 'run_changed', 'run_withdrawn', 'run_opens_soon',
    'run_open', 'run_overdue', 'run_go_ahead', 'returns_due', 'delivery_report_closed', 'package_hold_settled',
    'driver_runs_today');
ALTER TABLE public.notification DROP CONSTRAINT notification_type_check;
ALTER TABLE public.notification ADD CONSTRAINT notification_type_check CHECK (type = ANY (ARRAY[
    'order_paid', 'order_ready', 'order_out_for_delivery', 'order_delivered', 'shop_new_order', 'shop_awaiting_pick',
    'shop_out_of_stock', 'shop_low_stock', 'shop_product_approved', 'shop_product_sent_back', 'points_credited',
    'points_expiring', 'order_delivery_changed', 'shop_product_held', 'shop_product_released',
    'shop_product_added_by_effy', 'shop_products_imported', 'customer_message', 'driver_message', 'shop_message',
    'vehicle_cleared', 'vehicle_changed', 'duty_ended', 'driver_test', 'order_refunded', 'order_cancelled',
    'order_delivery_failed', 'order_running_late', 'driver_pin_set', 'driver_pin_changed', 'driver_pin_cleared',
    'order_not_supplied', 'order_sent_by_courier', 'shop_order_cancelled',
    'route_assigned', 'route_changed', 'route_withdrawn', 'driver_routes_today', 'order_not_delivered',
    'shop_bag_missing']));

-- ── the old operation's tables ───────────────────────────────────────────────────────────────────────────────────────
DROP TABLE public.round_package;
DROP TABLE public.parcel_return;
DROP TABLE public.package_hold;
DROP TABLE public.delivery_attempt_failure;
DROP TABLE public.hub_checkin;
DROP TABLE public.round_sequence_waiver;
DROP TABLE public.round_stop;
DROP TABLE public.driver_round;
DROP TABLE public.dispatch_wave;
DROP TABLE public.delivery_collection_run;
DROP TABLE public.driver_zone_capability;
DROP TABLE public.assignment_exclusion;
DROP TABLE public.package_arrival;
DROP FUNCTION public.round_opens_at(text, timestamp with time zone, timestamp with time zone);

-- +goose Down

-- ── the old operation's tables, empty, in their baseline shape ──────────────────────────────────────────────────────
CREATE TABLE public.package_arrival (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    shop_fulfillment_id uuid NOT NULL REFERENCES public.shop_fulfillment(id) ON DELETE RESTRICT,
    arrived_at timestamp with time zone DEFAULT now() NOT NULL,
    source text NOT NULL,
    recorded_by_sub text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT package_arrival_package_uq UNIQUE (shop_fulfillment_id),
    CONSTRAINT package_arrival_source_check CHECK (source = ANY (ARRAY['driver_proof', 'staff_recorded', 'carrier_signal'])),
    CONSTRAINT package_arrival_staff_attributed CHECK (source <> 'staff_recorded' OR recorded_by_sub IS NOT NULL)
);
CREATE INDEX package_arrival_arrived_at_idx ON public.package_arrival USING btree (arrived_at DESC);

CREATE TABLE public.assignment_exclusion (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    shop_fulfillment_id uuid NOT NULL REFERENCES public.shop_fulfillment(id) ON DELETE CASCADE,
    driver_id uuid REFERENCES public.driver(id) ON DELETE CASCADE,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text NOT NULL,
    CONSTRAINT assignment_exclusion_kind_check CHECK (kind = ANY (ARRAY['collection', 'delivery'])),
    CONSTRAINT assignment_exclusion_reason_check CHECK (reason = ANY (ARRAY['not_on_duty', 'not_employable',
        'licence_expired', 'no_vehicle', 'not_cleared', 'no_refrigeration', 'over_capacity', 'cannot_meet_deadline',
        'vehicle_check_due', 'vehicle_unsafe', 'vehicle_papers_expired']))
);
CREATE INDEX assignment_exclusion_driver_idx ON public.assignment_exclusion USING btree (driver_id);
CREATE INDEX assignment_exclusion_sf_idx ON public.assignment_exclusion USING btree (shop_fulfillment_id);
CREATE UNIQUE INDEX assignment_exclusion_standing_uq ON public.assignment_exclusion
    USING btree (shop_fulfillment_id, kind, driver_id, reason) NULLS NOT DISTINCT WHERE (kind IS NOT NULL);

CREATE TABLE public.driver_zone_capability (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    driver_id uuid NOT NULL REFERENCES public.driver(id) ON DELETE CASCADE,
    function text NOT NULL,
    zone_id uuid,
    granted_by_sub text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT driver_zone_capability_function_check CHECK (function = ANY (ARRAY['collection', 'delivery']))
);
CREATE INDEX driver_zone_capability_driver_idx ON public.driver_zone_capability USING btree (driver_id);
CREATE UNIQUE INDEX driver_zone_capability_uq ON public.driver_zone_capability
    USING btree (driver_id, function, zone_id) NULLS NOT DISTINCT;
CREATE INDEX driver_zone_capability_zone_idx ON public.driver_zone_capability USING btree (zone_id);

CREATE TABLE public.delivery_collection_run (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    run_time time without time zone NOT NULL,
    label text,
    status text DEFAULT 'active' NOT NULL,
    updated_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delivery_collection_run_time_uq UNIQUE (run_time),
    CONSTRAINT delivery_collection_run_status_check CHECK (status = ANY (ARRAY['active', 'disabled']))
);

CREATE TABLE public.dispatch_wave (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    run_id uuid REFERENCES public.delivery_collection_run(id) ON DELETE SET NULL,
    kind text NOT NULL,
    planned_for timestamp with time zone NOT NULL,
    trigger text NOT NULL,
    triggered_by_sub text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    packages_considered integer DEFAULT 0 NOT NULL,
    packages_assigned integer DEFAULT 0 NOT NULL,
    packages_unassigned integer DEFAULT 0 NOT NULL,
    CONSTRAINT dispatch_wave_actor_ck CHECK ((trigger = 'manual' AND triggered_by_sub IS NOT NULL)
        OR (trigger = 'schedule' AND triggered_by_sub IS NULL)),
    CONSTRAINT dispatch_wave_kind_check CHECK (kind = ANY (ARRAY['collection', 'delivery'])),
    CONSTRAINT dispatch_wave_packages_assigned_check CHECK (packages_assigned >= 0),
    CONSTRAINT dispatch_wave_packages_considered_check CHECK (packages_considered >= 0),
    CONSTRAINT dispatch_wave_packages_unassigned_check CHECK (packages_unassigned >= 0),
    CONSTRAINT dispatch_wave_trigger_check CHECK (trigger = ANY (ARRAY['schedule', 'manual']))
);
CREATE INDEX dispatch_wave_run_idx ON public.dispatch_wave USING btree (run_id);
CREATE INDEX dispatch_wave_started_idx ON public.dispatch_wave USING btree (started_at DESC);

CREATE TABLE public.driver_round (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    wave_id uuid NOT NULL REFERENCES public.dispatch_wave(id) ON DELETE RESTRICT,
    driver_id uuid NOT NULL REFERENCES public.driver(id) ON DELETE RESTRICT,
    kind text NOT NULL,
    status text DEFAULT 'planned' NOT NULL,
    deadline_at timestamp with time zone NOT NULL,
    changed_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    window_start_at timestamp with time zone,
    CONSTRAINT driver_round_kind_check CHECK (kind = ANY (ARRAY['collection', 'delivery'])),
    CONSTRAINT driver_round_status_check CHECK (status = ANY (ARRAY['planned', 'in_progress', 'completed', 'cancelled']))
);
CREATE INDEX driver_round_bucket_idx ON public.driver_round USING btree (driver_id, kind, deadline_at)
    WHERE (status = 'planned');
CREATE INDEX driver_round_driver_idx ON public.driver_round USING btree (driver_id, status);
CREATE INDEX driver_round_open_idx ON public.driver_round USING btree (status)
    WHERE (status = ANY (ARRAY['planned', 'in_progress']));
CREATE INDEX driver_round_wave_idx ON public.driver_round USING btree (wave_id);

CREATE TABLE public.round_stop (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    round_id uuid NOT NULL REFERENCES public.driver_round(id) ON DELETE CASCADE,
    seq integer,
    kind text NOT NULL,
    shop_id uuid REFERENCES public.shop(id) ON DELETE RESTRICT,
    order_id uuid REFERENCES public."order"(id) ON DELETE RESTRICT,
    zone_id uuid,
    status text DEFAULT 'pending' NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT round_stop_kind_check CHECK (kind = ANY (ARRAY['shop_pickup', 'customer_drop', 'hub_checkin'])),
    CONSTRAINT round_stop_seq_check CHECK (seq >= 0),
    CONSTRAINT round_stop_status_check CHECK (status = ANY (ARRAY['pending', 'out_for_delivery', 'en_route', 'arrived',
        'done', 'skipped'])),
    CONSTRAINT round_stop_target_ck CHECK ((kind = 'shop_pickup' AND shop_id IS NOT NULL AND order_id IS NULL)
        OR (kind = 'customer_drop' AND order_id IS NOT NULL AND shop_id IS NULL)
        OR (kind = 'hub_checkin' AND shop_id IS NULL AND order_id IS NULL))
);
CREATE INDEX round_stop_order_idx ON public.round_stop USING btree (order_id);
CREATE INDEX round_stop_round_idx ON public.round_stop USING btree (round_id, seq);
CREATE INDEX round_stop_shop_idx ON public.round_stop USING btree (shop_id);
CREATE INDEX round_stop_zone_idx ON public.round_stop USING btree (zone_id);

CREATE TABLE public.round_sequence_waiver (
    round_id uuid NOT NULL PRIMARY KEY REFERENCES public.driver_round(id),
    reason text NOT NULL,
    staff_sub text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT round_sequence_waiver_reason_check CHECK (length(btrim(reason)) >= 3 AND length(btrim(reason)) <= 500)
);

CREATE TABLE public.hub_checkin (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    round_id uuid NOT NULL REFERENCES public.driver_round(id) ON DELETE RESTRICT,
    driver_id uuid NOT NULL REFERENCES public.driver(id) ON DELETE RESTRICT,
    checked_in_at timestamp with time zone DEFAULT now() NOT NULL,
    packages_expected integer NOT NULL,
    packages_arrived integer NOT NULL,
    closed_by text DEFAULT 'driver' NOT NULL,
    closed_by_sub text,
    CONSTRAINT hub_checkin_round_uq UNIQUE (round_id),
    CONSTRAINT hub_checkin_closed_by_check CHECK (closed_by = ANY (ARRAY['driver', 'admin_staff'])),
    CONSTRAINT hub_checkin_packages_arrived_check CHECK (packages_arrived >= 0),
    CONSTRAINT hub_checkin_packages_expected_check CHECK (packages_expected >= 0)
);
CREATE INDEX hub_checkin_driver_idx ON public.hub_checkin USING btree (driver_id, checked_in_at DESC);

CREATE TABLE public.delivery_attempt_failure (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    stop_id uuid NOT NULL REFERENCES public.round_stop(id),
    reason text NOT NULL,
    note text,
    driver_id uuid NOT NULL REFERENCES public.driver(id),
    failed_at timestamp with time zone NOT NULL,
    resolved_at timestamp with time zone,
    change_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolution_outcome text,
    resolution_note text,
    media_key text,
    called_customer boolean DEFAULT false NOT NULL,
    CONSTRAINT delivery_attempt_failure_change_uq UNIQUE (change_id),
    CONSTRAINT delivery_attempt_failure_other_note CHECK (resolution_outcome IS DISTINCT FROM 'other'
        OR length(btrim(COALESCE(resolution_note, ''))) > 0),
    CONSTRAINT delivery_attempt_failure_other_note_check CHECK (reason <> 'other' OR (note IS NOT NULL AND btrim(note) <> '')),
    CONSTRAINT delivery_attempt_failure_outcome_resolved CHECK (resolution_outcome IS NULL OR resolved_at IS NOT NULL),
    CONSTRAINT delivery_attempt_failure_reason_check CHECK (reason = ANY (ARRAY['nobody_home', 'wrong_address',
        'customer_refused', 'access_blocked', 'other'])),
    CONSTRAINT delivery_attempt_failure_resolution_note_check CHECK (resolution_note IS NULL OR length(resolution_note) <= 500),
    CONSTRAINT delivery_attempt_failure_resolution_outcome_check CHECK (resolution_outcome = ANY (ARRAY['redelivered',
        'refunded', 'collected', 'courier', 'other']))
);
CREATE INDEX delivery_attempt_failure_open_idx ON public.delivery_attempt_failure USING btree (failed_at DESC)
    WHERE (resolved_at IS NULL);
CREATE INDEX delivery_attempt_failure_stop_idx ON public.delivery_attempt_failure USING btree (stop_id);

CREATE TABLE public.package_hold (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    shop_fulfillment_id uuid NOT NULL REFERENCES public.shop_fulfillment(id),
    step text NOT NULL,
    reason text NOT NULL,
    note text,
    driver_id uuid NOT NULL REFERENCES public.driver(id),
    round_id uuid NOT NULL REFERENCES public.driver_round(id),
    change_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolution text,
    resolved_by_sub text,
    resolved_at timestamp with time zone,
    parcel_id uuid REFERENCES public.package_parcel(id) ON DELETE CASCADE,
    CONSTRAINT package_hold_once UNIQUE NULLS NOT DISTINCT (change_id, shop_fulfillment_id, parcel_id),
    CONSTRAINT package_hold_other_note CHECK (reason <> 'other' OR length(btrim(COALESCE(note, ''))) > 0),
    CONSTRAINT package_hold_reason_check CHECK (reason = ANY (ARRAY['not_at_shop', 'not_in_van', 'not_at_hub', 'damaged',
        'wrong_temperature', 'other'])),
    CONSTRAINT package_hold_reason_step CHECK ((step <> 'checkin' OR reason = 'not_in_van')
        AND (reason <> 'not_in_van' OR step = ANY (ARRAY['checkin', 'deliver', 'return']))
        AND (reason <> 'not_at_shop' OR step = 'collect') AND (reason <> 'not_at_hub' OR step = 'load')),
    CONSTRAINT package_hold_resolution_check CHECK (resolution = ANY (ARRAY['found', 'lost'])),
    CONSTRAINT package_hold_resolved CHECK ((resolution IS NULL) = (resolved_at IS NULL)),
    CONSTRAINT package_hold_step_check CHECK (step = ANY (ARRAY['collect', 'checkin', 'load', 'deliver', 'return']))
);
CREATE UNIQUE INDEX package_hold_open_idx ON public.package_hold USING btree (shop_fulfillment_id, parcel_id)
    NULLS NOT DISTINCT WHERE (resolution IS NULL);
CREATE INDEX package_hold_package_idx ON public.package_hold USING btree (shop_fulfillment_id);

CREATE TABLE public.parcel_return (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    round_id uuid NOT NULL REFERENCES public.driver_round(id),
    driver_id uuid NOT NULL REFERENCES public.driver(id),
    recorded_by text NOT NULL,
    recorded_by_sub text NOT NULL,
    package_count integer NOT NULL,
    returned_at timestamp with time zone DEFAULT now() NOT NULL,
    change_id uuid NOT NULL UNIQUE,
    CONSTRAINT parcel_return_package_count_check CHECK (package_count > 0),
    CONSTRAINT parcel_return_recorded_by_check CHECK (recorded_by = ANY (ARRAY['driver', 'staff']))
);
CREATE INDEX parcel_return_round_idx ON public.parcel_return USING btree (round_id);

CREATE TABLE public.round_package (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    stop_id uuid NOT NULL REFERENCES public.round_stop(id) ON DELETE CASCADE,
    shop_fulfillment_id uuid NOT NULL REFERENCES public.shop_fulfillment(id) ON DELETE RESTRICT,
    state text DEFAULT 'assigned' NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    settled_at timestamp with time zone,
    assigned_by_sub text,
    assigned_note text,
    return_id uuid REFERENCES public.parcel_return(id),
    CONSTRAINT round_package_state_check CHECK (state = ANY (ARRAY['assigned', 'picked_up', 'not_available', 'delivered',
        'failed', 'returned']))
);
CREATE UNIQUE INDEX round_package_open_uq ON public.round_package USING btree (shop_fulfillment_id)
    WHERE (state = 'assigned');
CREATE INDEX round_package_sf_idx ON public.round_package USING btree (shop_fulfillment_id);
CREATE INDEX round_package_stop_idx ON public.round_package USING btree (stop_id);

-- ── notifications ────────────────────────────────────────────────────────────────────────────────────────────────────
DELETE FROM public.notification WHERE type IN ('route_assigned', 'route_changed', 'route_withdrawn',
    'driver_routes_today', 'order_not_delivered', 'shop_bag_missing');
ALTER TABLE public.notification DROP CONSTRAINT notification_type_check;
ALTER TABLE public.notification ADD CONSTRAINT notification_type_check CHECK (type IN (
    'order_paid', 'order_ready', 'order_out_for_delivery', 'order_delivered', 'shop_new_order', 'run_assigned',
    'shop_awaiting_pick', 'shop_out_of_stock', 'shop_low_stock', 'shop_product_approved', 'shop_product_sent_back',
    'points_credited', 'points_expiring', 'order_delivery_changed', 'run_changed', 'run_withdrawn', 'run_opens_soon',
    'shop_product_held', 'shop_product_released', 'shop_product_added_by_effy', 'shop_products_imported',
    'driver_runs_today', 'customer_message', 'driver_message', 'shop_message', 'run_open', 'run_overdue', 'run_go_ahead',
    'delivery_report_closed', 'package_hold_settled', 'vehicle_cleared', 'vehicle_changed', 'duty_ended', 'returns_due',
    'driver_test', 'order_refunded', 'order_cancelled', 'order_delivery_failed', 'order_running_late', 'driver_pin_set',
    'driver_pin_changed', 'driver_pin_cleared', 'order_not_supplied', 'order_sent_by_courier', 'shop_order_cancelled'));

-- ── review demo sets ─────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.review_demo_set DROP COLUMN route_id;
ALTER TABLE public.review_demo_set ADD COLUMN collection_round_id uuid REFERENCES public.driver_round(id);
ALTER TABLE public.review_demo_set ADD COLUMN delivery_round_id uuid REFERENCES public.driver_round(id);

-- ── proof of delivery, back on round stops ──────────────────────────────────────────────────────────────────────────
DROP TABLE public.delivery_proof;
CREATE TABLE public.delivery_proof (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    stop_id uuid NOT NULL REFERENCES public.round_stop(id),
    method text NOT NULL,
    media_key text,
    note text,
    captured_by_driver_id uuid NOT NULL REFERENCES public.driver(id),
    captured_at timestamp with time zone NOT NULL,
    change_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    media_removed_at timestamp with time zone,
    CONSTRAINT delivery_proof_change_uq UNIQUE (change_id),
    CONSTRAINT delivery_proof_stop_uq UNIQUE (stop_id),
    CONSTRAINT delivery_proof_method_check CHECK (method = ANY (ARRAY['photo', 'signature', 'contactless'])),
    CONSTRAINT delivery_proof_photo_media_check CHECK (method <> 'photo' OR media_key IS NOT NULL OR media_removed_at IS NOT NULL),
    CONSTRAINT delivery_proof_removed_ck CHECK (media_removed_at IS NULL OR media_key IS NULL),
    CONSTRAINT delivery_proof_signature_media_check CHECK (method <> 'signature' OR media_key IS NOT NULL
        OR media_removed_at IS NOT NULL)
);
CREATE INDEX delivery_proof_captured_idx ON public.delivery_proof USING btree (captured_at DESC);

-- ── hand-overs and reads, back on rounds (the new step's rows read as the old collection step) ──────────────────────
ALTER TABLE public.label_read DROP CONSTRAINT label_read_step_check;
ALTER TABLE public.label_read DROP CONSTRAINT label_read_route_id_fkey;
UPDATE public.label_read SET route_id = NULL;
UPDATE public.label_read SET step = 'collect' WHERE step = 'pickup';
ALTER TABLE public.label_read RENAME COLUMN route_id TO round_id;
ALTER TABLE public.label_read ADD CONSTRAINT label_read_round_id_fkey
    FOREIGN KEY (round_id) REFERENCES public.driver_round(id) ON DELETE SET NULL;
ALTER TABLE public.label_read ADD CONSTRAINT label_read_step_check
    CHECK (step = ANY (ARRAY['pack', 'collect', 'checkin', 'load', 'deliver', 'return', 'lookup']));

DROP INDEX public.package_handover_route_idx;
ALTER TABLE public.package_handover DROP CONSTRAINT package_handover_step_check;
ALTER TABLE public.package_handover DROP CONSTRAINT package_handover_route_id_fkey;
UPDATE public.package_handover SET route_id = NULL;
UPDATE public.package_handover SET step = 'collect' WHERE step = 'pickup';
ALTER TABLE public.package_handover RENAME COLUMN route_id TO round_id;
ALTER TABLE public.package_handover ADD CONSTRAINT package_handover_round_id_fkey
    FOREIGN KEY (round_id) REFERENCES public.driver_round(id);
ALTER TABLE public.package_handover ADD CONSTRAINT package_handover_step_check
    CHECK (step = ANY (ARRAY['pack', 'collect', 'courier_handover', 'checkin', 'load', 'deliver', 'return']));

-- ── package events ───────────────────────────────────────────────────────────────────────────────────────────────────
DELETE FROM public.fulfillment_event WHERE event_type IN ('bag_missing', 'picked_up');
ALTER TABLE public.fulfillment_event DROP CONSTRAINT fulfillment_event_event_type_check;
ALTER TABLE public.fulfillment_event ADD CONSTRAINT fulfillment_event_event_type_check CHECK (event_type IN (
    'state_changed', 'item_gathered', 'note_added', 'tags_changed', 'cant_supply', 'courier_sent', 'tracking_changed',
    'bag_returned'));

-- ── refunds ──────────────────────────────────────────────────────────────────────────────────────────────────────────
-- A could-not-deliver refund is real money moved; it stays as an item refund for a broken item.
ALTER TABLE public.refund DROP CONSTRAINT refund_could_not_deliver_ck;
ALTER TABLE public.refund DROP CONSTRAINT refund_reason_check;
UPDATE public.refund SET reason = 'item_unusable' WHERE reason = 'could_not_deliver';
ALTER TABLE public.refund ADD CONSTRAINT refund_reason_check CHECK (reason IN ('item_not_supplied', 'item_unusable',
    'order_cancelled', 'goodwill', 'external', 'order_abandoned'));

-- ── orders ───────────────────────────────────────────────────────────────────────────────────────────────────────────
DELETE FROM public.order_delivery_day_change WHERE actor_kind = 'retry';
ALTER TABLE public.order_delivery_day_change DROP CONSTRAINT order_delivery_day_change_actor_ck;
ALTER TABLE public.order_delivery_day_change ADD CONSTRAINT order_delivery_day_change_actor_ck CHECK (
       (actor_kind = 'staff' AND actor_sub IS NOT NULL AND reason IS NOT NULL AND btrim(reason) <> ''
        AND char_length(reason) <= 500)
    OR (actor_kind = 'checkout' AND actor_sub IS NULL AND reason IS NULL));

DROP INDEX public.order_could_not_deliver_idx;
ALTER TABLE public."order" DROP COLUMN could_not_deliver_at;

-- ── routes and runs ──────────────────────────────────────────────────────────────────────────────────────────────────
DROP TABLE public.driver_location;
DROP TABLE public.delivery_attempt;
DROP TABLE public.route_stop;
DROP TABLE public.route;
DROP TABLE public.delivery_run_waiting;
DROP TABLE public.delivery_run;

-- ── a postcode's point ───────────────────────────────────────────────────────────────────────────────────────────────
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
DROP FUNCTION public.postcode_point(text);

-- ── settings ─────────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.delivery_settings
    ADD COLUMN planning_lead_min integer NOT NULL DEFAULT 45 CHECK (planning_lead_min > 0),
    ADD COLUMN per_stop_allowance_min integer NOT NULL DEFAULT 12 CHECK (per_stop_allowance_min > 0),
    ADD COLUMN load_overdue_min integer NOT NULL DEFAULT 20 CHECK (load_overdue_min >= 5 AND load_overdue_min <= 240),
    ADD COLUMN checkin_overdue_min integer NOT NULL DEFAULT 30
        CHECK (checkin_overdue_min >= 5 AND checkin_overdue_min <= 240);

ALTER TABLE public.delivery_settings
    DROP CONSTRAINT delivery_settings_run_times_ck,
    DROP CONSTRAINT delivery_settings_quarters_pair_ck,
    DROP CONSTRAINT delivery_settings_quarters_au_ck,
    DROP CONSTRAINT delivery_settings_quarters_address_ck,
    DROP CONSTRAINT delivery_settings_routing_ck,
    DROP COLUMN run_times,
    DROP COLUMN quarters_address,
    DROP COLUMN quarters_latitude,
    DROP COLUMN quarters_longitude,
    DROP COLUMN max_stops_per_route,
    DROP COLUMN average_speed_kmh,
    DROP COLUMN minutes_per_pickup,
    DROP COLUMN minutes_per_drop,
    DROP COLUMN road_factor,
    DROP COLUMN balance_weight,
    DROP COLUMN exceptions_alert_threshold,
    DROP COLUMN location_fresh_minutes;

DROP FUNCTION public.run_times_ok(time[]);

-- round_opens_at reads planning_lead_min, so it comes back after the column.
-- +goose StatementBegin
CREATE FUNCTION public.round_opens_at(p_kind text, p_deadline_at timestamp with time zone,
                                      p_window_start_at timestamp with time zone) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    AS $$
    SELECT CASE
             WHEN p_kind = 'collection'
               THEN p_deadline_at - make_interval(mins => s.lead)
             WHEN p_window_start_at IS NOT NULL
               THEN p_window_start_at - make_interval(mins => s.lead)
             ELSE NULL
           END
      FROM (SELECT COALESCE((SELECT planning_lead_min FROM public.delivery_settings WHERE id = 1), 45) AS lead) s
$$;
-- +goose StatementEnd
