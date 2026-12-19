-- Delivery dev seed (133): Effy's launch delivery setup. DEV ONLY, run with `make seed-delivery ENV=dev`.
-- The values are the warehouse PRD's launch values (docs/prd/2026-12-warehouse-prd.md §4); every one is edited later in
-- back-office › Settings › Delivery days / Delivery fees / Coverage. docs/runbooks/melbourne-delivery-setup.md explains them.
--
-- Sets up, on Effy's clock (Australia/Melbourne):
--   1. the delivery settings: cut-off 11:00, 1,000 orders a day, 7 days to choose ahead, 3 delivery attempts, courier
--      delivery ON with its estimate, the pricing point distances are measured from, the simulator's cost model, the
--      run times (13:00, 15:00) and the routing values (135) - drivers' quarters = the pricing point in dev;
--   2. the postcode list (one flat list, no groups), each with its distance from the pricing point;
--   3. fee plans: the active Effy plan and courier plan (per parcel), and a Christmas draft;
--   4. the days Effy does not deliver (Christmas Day, Good Friday, Anzac Day);
--   5. the order minimum.
--
-- Requires the localities loaded (`make load-localities ... REPLACE=1`): a postcode's distance is worked out from them
-- and the seed stops rather than guess one. Refuses to run while any order exists (`make purge-orders ENV=dev`).
-- Re-runnable: the list, the plans and the closed dates are replaced.

\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public."order") THEN
        RAISE EXCEPTION 'seed-delivery: orders exist. This seed replaces the fee plans orders were priced by. Run make purge-orders ENV=dev first.';
    END IF;
    IF (SELECT count(*) FROM public.locality WHERE state = 'VIC') < 3000 THEN
        RAISE EXCEPTION 'seed-delivery: the Victorian localities are not loaded. Run make load-localities ENV=dev CSVREL=db/reference/au-localities-full.csv REPLACE=1 first.';
    END IF;
END
$$;

-- ── 1. Settings ─────────────────────────────────────────────────────────────────────────────────────
-- Pricing point: Fishermans Bend, Port Melbourne - between the CBD and the West Gate, 4 km from the CBD. Distances for
-- the fee are measured from here (straight line); it is not a hub - drivers collect from the warehouses.
INSERT INTO public.delivery_settings (
    id, pricing_latitude, pricing_longitude,
    cutoff_time, daily_order_limit, days_ahead, attempts_limit, closed_weekdays,
    courier_offered, courier_estimate,
    cost_driver_per_hour, cost_van_per_hour, cost_drops_per_hour,
    vehicle_check_required,
    run_times, quarters_address, quarters_latitude, quarters_longitude,
    max_stops_per_route, average_speed_kmh, minutes_per_pickup, minutes_per_drop, road_factor, balance_weight,
    exceptions_alert_threshold, location_fresh_minutes,
    updated_by)
VALUES (
    1, -37.826000, 144.925000,
    '11:00',     -- paid before 11:00 → delivered today; after → the next delivery day
    1000,        -- orders a day across all warehouses (Effy delivery only)
    7,           -- a customer may choose a day up to a week ahead
    3,           -- delivery attempts before "Could not deliver" (spec C)
    '{}',      -- delivers seven days a week
    true, 'usually 3-5 business days',
    36.00, 18.00, 5,   -- driver $36/h + van $18/h at 5 drops an hour ≈ $10.80 a drop (simulator only)
    false,
    '{13:00,15:00}',   -- run times: drivers leave with what is packed by then (each after the cut-off)
    'Fishermans Bend, Port Melbourne (dev)', -37.826000, 144.925000,   -- drivers' quarters: dev uses the pricing point
    25, 30, 5, 4, 1.30, 0.50,   -- max drops a route, km/h, minutes a pickup, minutes a drop, road factor, balance
    10, 15,            -- exceptions before the operator is alerted; minutes a driver's location stays fresh
    'seed:delivery')
ON CONFLICT (id) DO UPDATE SET
    pricing_latitude = EXCLUDED.pricing_latitude, pricing_longitude = EXCLUDED.pricing_longitude,
    cutoff_time = EXCLUDED.cutoff_time, daily_order_limit = EXCLUDED.daily_order_limit,
    days_ahead = EXCLUDED.days_ahead, attempts_limit = EXCLUDED.attempts_limit,
    closed_weekdays = EXCLUDED.closed_weekdays,
    courier_offered = EXCLUDED.courier_offered, courier_estimate = EXCLUDED.courier_estimate,
    cost_driver_per_hour = EXCLUDED.cost_driver_per_hour, cost_van_per_hour = EXCLUDED.cost_van_per_hour,
    cost_drops_per_hour = EXCLUDED.cost_drops_per_hour,
    vehicle_check_required = EXCLUDED.vehicle_check_required, run_times = EXCLUDED.run_times,
    quarters_address = EXCLUDED.quarters_address, quarters_latitude = EXCLUDED.quarters_latitude,
    quarters_longitude = EXCLUDED.quarters_longitude, max_stops_per_route = EXCLUDED.max_stops_per_route,
    average_speed_kmh = EXCLUDED.average_speed_kmh, minutes_per_pickup = EXCLUDED.minutes_per_pickup,
    minutes_per_drop = EXCLUDED.minutes_per_drop, road_factor = EXCLUDED.road_factor,
    balance_weight = EXCLUDED.balance_weight, exceptions_alert_threshold = EXCLUDED.exceptions_alert_threshold,
    location_fresh_minutes = EXCLUDED.location_fresh_minutes,
    updated_by = EXCLUDED.updated_by, updated_at = now();

-- ── 2. The postcode list ────────────────────────────────────────────────────────────────────────────
DELETE FROM public.delivery_zone_postcode WHERE NOT review_only;

CREATE TEMP TABLE seed_postcode (postcode text) ON COMMIT DROP;
INSERT INTO seed_postcode (postcode) VALUES
    ('3000'),('3002'),('3003'),('3004'),('3006'),('3008'),('3031'),('3051'),('3052'),('3053'),('3205'),('3206'),
    ('3207'),('3054'),('3055'),('3056'),('3057'),('3058'),('3065'),('3066'),('3067'),('3068'),('3070'),('3071'),
    ('3072'),('3078'),('3044'),('3121'),('3122'),('3123'),('3101'),('3103'),('3104'),('3124'),('3126'),('3127'),
    ('3079'),('3105'),('3081'),('3141'),('3142'),('3143'),('3144'),('3145'),('3146'),('3147'),('3148'),('3125'),
    ('3161'),('3162'),('3163'),('3181'),('3183'),('3182'),('3184'),('3185'),('3186'),('3187'),('3188'),('3204'),
    ('3165'),('3189'),('3190'),('3191'),('3011'),('3012'),('3013'),('3015'),('3016'),('3018'),('3019'),('3020'),
    ('3025'),('3032'),('3039'),('3040'),('3041'),('3042'),('3108'),('3128'),('3129'),('3149'),('3166'),('3167'),
    ('3168'),('3083');

DO $$
DECLARE
    unknown text;
BEGIN
    SELECT string_agg(postcode, ', ' ORDER BY postcode) INTO unknown
      FROM seed_postcode WHERE public.coverage_computed_distance_km(postcode) IS NULL;
    IF unknown IS NOT NULL THEN
        RAISE EXCEPTION 'seed-delivery: no locality with a map point for postcode(s) %. Load the full locality file first.', unknown;
    END IF;
END
$$;

-- The platform's own distance: straight line from the pricing point to the postcode's main locality.
INSERT INTO public.delivery_zone_postcode (postcode, distance_km, distance_source, distance_review, added_by)
SELECT s.postcode, public.coverage_computed_distance_km(s.postcode), 'computed', false, 'seed:delivery'
  FROM seed_postcode s
ON CONFLICT (postcode) DO NOTHING;

-- ── 3. Fee plans ────────────────────────────────────────────────────────────────────────────────────
--   Effy    | Melbourne launch 2027  | ACTIVE | base $8, free over $99, +$5 under $40
--           | Christmas peak 2027    | draft  | free over $150
--   Courier | Australia Post parcels | ACTIVE | per parcel (each warehouse's bags travel separately), 22 kg a parcel
DELETE FROM public.delivery_fee_plan;  -- cascades bands

INSERT INTO public.delivery_fee_plan
    (id, kind, name, base_amount, rounding_step, floor_amount, cap_amount,
     free_over_amount, small_order_under_amount, small_order_fee_amount, max_parcel_grams, created_by, updated_by)
VALUES
    -- base, step, floor, cap, free from, small-order under, small-order fee, parcel limit
    ('33333333-0000-0000-0000-000000000001', 'effy', 'Melbourne launch 2027',
        8.00, 0.50, 8.00, 25.00,  99.00, 40.00, 5.00, NULL, 'seed:delivery', 'seed:delivery'),
    ('33333333-0000-0000-0000-000000000004', 'effy', 'Christmas peak 2027',
        8.00, 0.50, 8.00, 25.00, 150.00, 40.00, 5.00, NULL, 'seed:delivery', 'seed:delivery'),
    -- Australia Post Parcel Post 2025 + 4.95% (July 2026). Step, floor and cap are placeholders (spec 133 assumption).
    ('33333333-0000-0000-0000-000000000002', 'courier', 'Australia Post parcels 2027',
        11.50, 0.50, 11.50, 150.00, NULL, NULL, NULL, 22000, 'seed:delivery', 'seed:delivery');

-- Distance from the pricing point (straight line).
INSERT INTO public.delivery_distance_band (plan_id, upper_km, add_amount)
SELECT p.id::uuid, b.upper_km, b.add_amount
  FROM (VALUES ('33333333-0000-0000-0000-000000000001'), ('33333333-0000-0000-0000-000000000004')) p(id)
 CROSS JOIN (VALUES (6.00, 0.00), (10.00, 1.00), (15.00, 2.00), (20.00, 3.50), (30.00, 5.00), (NULL, 8.00))
            b(upper_km, add_amount);

-- Effy: the whole order's weight. Courier: each parcel's weight (a parcel is at most 22 kg).
INSERT INTO public.delivery_weight_band (plan_id, upper_grams, add_amount)
SELECT p.id::uuid, b.upper_grams, b.add_amount
  FROM (VALUES ('33333333-0000-0000-0000-000000000001'), ('33333333-0000-0000-0000-000000000004')) p(id)
 CROSS JOIN (VALUES (10000, 0.00), (20000, 1.50), (30000, 3.00), (45000, 5.00), (70000, 8.00), (100000, 12.00))
            b(upper_grams, add_amount)
UNION ALL
SELECT '33333333-0000-0000-0000-000000000002'::uuid, b.upper_grams, b.add_amount
  FROM (VALUES (500, 0.00), (3000, 6.50), (5000, 12.50), (10000, 18.50), (22000, 26.50)) b(upper_grams, add_amount);

-- Activate through the one function. The draft stays a draft.
DO $$
BEGIN
    PERFORM public.delivery_plan_activate('33333333-0000-0000-0000-000000000001', 'seed:delivery', false);
    PERFORM public.delivery_plan_activate('33333333-0000-0000-0000-000000000002', 'seed:delivery', false);
END
$$;

-- ── 4. Days Effy does not deliver ───────────────────────────────────────────────────────────────────
DELETE FROM public.delivery_closed_date;
INSERT INTO public.delivery_closed_date (day, note, created_by) VALUES
    ('2026-12-25', 'Christmas Day',  'seed:delivery'),
    ('2027-03-26', 'Good Friday',    'seed:delivery'),
    ('2027-04-25', 'Anzac Day',      'seed:delivery'),
    ('2027-12-25', 'Christmas Day',  'seed:delivery');

-- ── 5. Order minimum ────────────────────────────────────────────────────────────────────────────────
-- $20 of goods to check out at all; $20-$40 pays the small-order fee.
UPDATE public.order_policy SET minimum_subtotal_amount = 20.00, updated_by = 'seed:delivery', updated_at = now();

-- ── Summary ─────────────────────────────────────────────────────────────────────────────────────────
SELECT count(*) AS postcodes, min(distance_km) AS min_km, max(distance_km) AS max_km
  FROM public.delivery_zone_postcode WHERE NOT review_only;
SELECT kind, name, is_active FROM public.delivery_fee_plan ORDER BY kind, is_active DESC, name;

COMMIT;
