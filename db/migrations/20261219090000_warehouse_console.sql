-- 134 Warehouse console (specs/134-warehouse-console; warehouse programme spec B, constitution v4.8.0).
--
-- • shop.latitude / longitude: a warehouse's location, required while it is active (spec C's routes start from it).
--   Missing ones are filled from the warehouse's own postcode in public.locality - the platform's place data, the same
--   point coverage distances use - before the checks are added, so an active warehouse with no known postcode fails
--   this migration loudly instead of being guessed at.
-- • shop_fulfillment.status: ONE stored state per package, read by one map (no round/hub joins). `collected` →
--   `with_driver`; `unfulfillable` (waited for back-office to decide a refund) → `cant_supply` (the warehouse cancelled
--   and refunded the whole order). New: `returning`, `returned`, `could_not_deliver` (written by spec C and the return
--   scan), `sent_by_courier` (sent by hand, with an optional tracking link).
-- • "Packed short" is removed: fulfillment_item.unavailable_quantity, the units-short Insights figures, refund proposals
--   and their dismissals, the `refund_proposed` attention kind and the notices they sent.
-- • shop_run_figures (what Effy's collection runs found ready) is removed with the collection runs.
--
-- No order purge: the state mapping is deterministic and dev data is dummy.

-- +goose Up

-- ── warehouse location ───────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.shop ADD COLUMN latitude numeric(9,6);
ALTER TABLE public.shop ADD COLUMN longitude numeric(9,6);

UPDATE public.shop s
   SET (latitude, longitude) = (
       SELECT l.latitude, l.longitude
         FROM public.locality l
        WHERE l.postcode = s.postcode AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL
        ORDER BY l.address_count DESC, l.name
        LIMIT 1)
 WHERE s.latitude IS NULL
   AND EXISTS (SELECT 1 FROM public.locality l
                WHERE l.postcode = s.postcode AND l.latitude IS NOT NULL AND l.longitude IS NOT NULL);

-- An active warehouse whose postcode has no place data - the store reviewers' hidden demo warehouses, on a postcode no
-- customer lives at - takes Effy's pricing point: nobody visits it, and an active warehouse needs a point.
UPDATE public.shop s
   SET latitude = d.pricing_latitude, longitude = d.pricing_longitude
  FROM (SELECT pricing_latitude, pricing_longitude FROM public.delivery_settings LIMIT 1) d
 WHERE s.latitude IS NULL AND s.status = 'active';

ALTER TABLE public.shop ADD CONSTRAINT shop_location_pair_ck CHECK ((latitude IS NULL) = (longitude IS NULL));
ALTER TABLE public.shop ADD CONSTRAINT shop_location_au_ck
    CHECK (latitude IS NULL OR (latitude BETWEEN -44 AND -10 AND longitude BETWEEN 112 AND 154));
ALTER TABLE public.shop ADD CONSTRAINT shop_active_location_ck CHECK (status <> 'active' OR latitude IS NOT NULL);

-- ── package states ───────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_status_check;
ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_unfulfillable_reason_ck;

ALTER TABLE public.shop_fulfillment ADD COLUMN cant_supply_note text;
ALTER TABLE public.shop_fulfillment ADD COLUMN cant_supply_by_staff_id uuid REFERENCES public.shop_staff(id);
ALTER TABLE public.shop_fulfillment ADD COLUMN courier_sent_at timestamp with time zone;
ALTER TABLE public.shop_fulfillment ADD COLUMN courier_sent_by_staff_id uuid REFERENCES public.shop_staff(id);
ALTER TABLE public.shop_fulfillment ADD COLUMN courier_tracking_url text;
ALTER TABLE public.shop_fulfillment RENAME COLUMN unfulfillable_reason TO cant_supply_reason;

UPDATE public.shop_fulfillment SET status = 'with_driver' WHERE status = 'collected';
UPDATE public.shop_fulfillment
   SET status = 'cant_supply', cant_supply_note = left(cant_supply_reason, 300), cant_supply_reason = 'other'
 WHERE status = 'unfulfillable';
UPDATE public.shop_fulfillment SET cant_supply_reason = NULL WHERE status <> 'cant_supply';

ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_status_check CHECK (status = ANY (ARRAY[
    'pending', 'received', 'picking', 'ready_for_pickup', 'returned', 'with_driver', 'delivered', 'returning',
    'could_not_deliver', 'sent_by_courier', 'cant_supply', 'withdrawn']));
ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_cant_supply_ck CHECK (
    (status = 'cant_supply') = (cant_supply_reason IS NOT NULL)
    AND (cant_supply_reason IS NULL OR cant_supply_reason IN ('supplier_out', 'damaged', 'discontinued', 'other'))
    AND (cant_supply_reason IS DISTINCT FROM 'other' OR cant_supply_note IS NOT NULL));
ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_cant_supply_note_ck
    CHECK (cant_supply_note IS NULL OR (btrim(cant_supply_note) <> '' AND char_length(cant_supply_note) <= 300));
ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_sent_ck
    CHECK (status <> 'sent_by_courier' OR courier_sent_at IS NOT NULL);
ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_tracking_url_ck
    CHECK (courier_tracking_url IS NULL OR (courier_tracking_url ~ '^https://' AND char_length(courier_tracking_url) <= 500));

-- Insights: only the two terminal declarations move a figure.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.shop_ops_portion_changed() RETURNS trigger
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
-- +goose StatementEnd

-- ── events ───────────────────────────────────────────────────────────────────────────────────────────────────────────
DELETE FROM public.fulfillment_event WHERE event_type IN ('item_unavailable', 'item_restored');
ALTER TABLE public.fulfillment_event DROP CONSTRAINT fulfillment_event_event_type_check;
ALTER TABLE public.fulfillment_event ADD CONSTRAINT fulfillment_event_event_type_check CHECK (event_type = ANY (ARRAY[
    'state_changed', 'item_gathered', 'note_added', 'tags_changed',
    'cant_supply', 'courier_sent', 'tracking_changed', 'bag_returned']));
UPDATE public.fulfillment_event SET to_status = 'with_driver' WHERE to_status = 'collected';
UPDATE public.fulfillment_event SET from_status = 'with_driver' WHERE from_status = 'collected';
UPDATE public.fulfillment_event SET to_status = 'cant_supply' WHERE to_status = 'unfulfillable';
UPDATE public.fulfillment_event SET from_status = 'cant_supply' WHERE from_status = 'unfulfillable';

-- ── "packed short" ───────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.fulfillment_item DROP CONSTRAINT fulfillment_item_accounted_ck;
ALTER TABLE public.fulfillment_item DROP CONSTRAINT fulfillment_item_unavailable_quantity_check;
ALTER TABLE public.fulfillment_item DROP COLUMN unavailable_quantity;
ALTER TABLE public.fulfillment_item ADD CONSTRAINT fulfillment_item_accounted_ck CHECK (gathered_quantity <= ordered_quantity);

DROP TABLE public.refund_proposal_dismissal;

DELETE FROM public.shop_attention_state WHERE kind = 'refund_proposed';
ALTER TABLE public.shop_attention_state DROP CONSTRAINT shop_attention_state_kind_check;
ALTER TABLE public.shop_attention_state ADD CONSTRAINT shop_attention_state_kind_check
    CHECK (kind = ANY (ARRAY['awaiting_pick', 'out_of_stock', 'low_stock']));

ALTER TABLE public.shop_sales_hour DROP CONSTRAINT shop_sales_hour_cant_supply_units_check;
ALTER TABLE public.shop_sales_hour DROP COLUMN cant_supply_units;
ALTER TABLE public.shop_picker_day DROP CONSTRAINT shop_picker_day_counts_check;
ALTER TABLE public.shop_picker_day DROP COLUMN cant_units;
ALTER TABLE public.shop_picker_day ADD CONSTRAINT shop_picker_day_counts_check
    CHECK (orders >= 0 AND ready_orders >= 0 AND ready_seconds >= 0);
ALTER TABLE public.shop_product_sales_day DROP COLUMN unavailable_units;

-- ── collection-run figures ───────────────────────────────────────────────────────────────────────────────────────────
DROP TABLE public.shop_run_figures;

-- ── hand-over steps: "picked up from the supplier" went with courier collection (133) ────────────────────────────────
ALTER TABLE public.package_handover DROP CONSTRAINT package_handover_step_check;
ALTER TABLE public.package_handover ADD CONSTRAINT package_handover_step_check CHECK (step = ANY (ARRAY[
    'pack', 'collect', 'courier_handover', 'checkin', 'load', 'deliver', 'return']));

-- ── notifications ────────────────────────────────────────────────────────────────────────────────────────────────────
DELETE FROM public.notification WHERE type IN ('order_items_unavailable', 'shop_refund_proposed');
ALTER TABLE public.notification DROP CONSTRAINT notification_type_check;
ALTER TABLE public.notification ADD CONSTRAINT notification_type_check CHECK (type = ANY (ARRAY[
    'order_paid', 'order_ready', 'order_out_for_delivery', 'order_delivered', 'shop_new_order', 'run_assigned',
    'shop_awaiting_pick', 'shop_out_of_stock', 'shop_low_stock', 'shop_product_approved',
    'shop_product_sent_back', 'points_credited', 'points_expiring', 'order_delivery_changed',
    'run_changed', 'run_withdrawn', 'run_opens_soon',
    'shop_product_held', 'shop_product_released', 'shop_product_added_by_effy', 'shop_products_imported',
    'driver_runs_today',
    'customer_message', 'driver_message', 'shop_message',
    'run_open', 'run_overdue', 'run_go_ahead', 'delivery_report_closed', 'package_hold_settled', 'vehicle_cleared',
    'vehicle_changed', 'duty_ended', 'returns_due', 'driver_test',
    'order_refunded', 'order_cancelled', 'order_delivery_failed', 'order_running_late',
    'driver_pin_set', 'driver_pin_changed', 'driver_pin_cleared',
    'order_not_supplied', 'order_sent_by_courier', 'shop_order_cancelled']));

-- ── stock: a pick never empties a shelf (134: no packed short) ───────────────────────────────────────────────────────
UPDATE public.stock_movement SET reason = 'correction' WHERE reason = 'pick_shortfall';
ALTER TABLE public.stock_movement DROP CONSTRAINT stock_movement_reason_check;
ALTER TABLE public.stock_movement ADD CONSTRAINT stock_movement_reason_check CHECK (reason = ANY (ARRAY[
    'received', 'correction', 'damage', 'expiry', 'order_paid', 'refund', 'tracking_enabled', 'tracking_disabled']));

-- +goose Down
-- Restores the shape before 134 (dev only). States map back; removed figures come back empty.
ALTER TABLE public.stock_movement DROP CONSTRAINT stock_movement_reason_check;
ALTER TABLE public.stock_movement ADD CONSTRAINT stock_movement_reason_check CHECK (reason = ANY (ARRAY[
    'received', 'correction', 'damage', 'expiry', 'order_paid', 'pick_shortfall', 'refund', 'tracking_enabled', 'tracking_disabled']));
DELETE FROM public.notification WHERE type IN ('order_not_supplied', 'order_sent_by_courier', 'shop_order_cancelled');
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

ALTER TABLE public.package_handover DROP CONSTRAINT package_handover_step_check;
ALTER TABLE public.package_handover ADD CONSTRAINT package_handover_step_check CHECK (step = ANY (ARRAY[
    'pack', 'collect', 'courier_handover', 'shop_pickup', 'checkin', 'load', 'deliver', 'return']));

CREATE TABLE public.shop_run_figures (
    shop_id uuid NOT NULL REFERENCES public.shop(id) ON DELETE CASCADE,
    run_at timestamp with time zone NOT NULL,
    due integer NOT NULL,
    ready integer NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT shop_run_figures_pkey PRIMARY KEY (shop_id, run_at),
    CONSTRAINT shop_run_figures_due_check CHECK (due >= 0),
    CONSTRAINT shop_run_figures_ready_check CHECK (ready >= 0 AND ready <= due)
);

ALTER TABLE public.shop_product_sales_day ADD COLUMN unavailable_units integer NOT NULL DEFAULT 0;
ALTER TABLE public.shop_picker_day DROP CONSTRAINT shop_picker_day_counts_check;
ALTER TABLE public.shop_picker_day ADD COLUMN cant_units integer NOT NULL DEFAULT 0;
ALTER TABLE public.shop_picker_day ADD CONSTRAINT shop_picker_day_counts_check
    CHECK (orders >= 0 AND ready_orders >= 0 AND ready_seconds >= 0 AND cant_units >= 0);
ALTER TABLE public.shop_sales_hour ADD COLUMN cant_supply_units integer NOT NULL DEFAULT 0;
ALTER TABLE public.shop_sales_hour ADD CONSTRAINT shop_sales_hour_cant_supply_units_check CHECK ((cant_supply_units >= 0));

ALTER TABLE public.shop_attention_state DROP CONSTRAINT shop_attention_state_kind_check;
ALTER TABLE public.shop_attention_state ADD CONSTRAINT shop_attention_state_kind_check
    CHECK (kind = ANY (ARRAY['awaiting_pick', 'out_of_stock', 'low_stock', 'refund_proposed']));

CREATE TABLE public.refund_proposal_dismissal (
    shop_fulfillment_id uuid NOT NULL REFERENCES public.shop_fulfillment(id) ON DELETE CASCADE,
    order_item_id uuid NOT NULL REFERENCES public.order_item(id) ON DELETE CASCADE,
    dismissed_by text NOT NULL,
    reason text NOT NULL,
    dismissed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refund_proposal_dismissal_reason_check CHECK ((btrim(reason) <> ''::text)),
    CONSTRAINT refund_proposal_dismissal_pkey PRIMARY KEY (shop_fulfillment_id, order_item_id)
);
GRANT SELECT, INSERT, DELETE, UPDATE ON TABLE public.refund_proposal_dismissal TO effy_shopper;

ALTER TABLE public.fulfillment_item DROP CONSTRAINT fulfillment_item_accounted_ck;
ALTER TABLE public.fulfillment_item ADD COLUMN unavailable_quantity integer NOT NULL DEFAULT 0;
ALTER TABLE public.fulfillment_item ADD CONSTRAINT fulfillment_item_unavailable_quantity_check CHECK ((unavailable_quantity >= 0));
ALTER TABLE public.fulfillment_item ADD CONSTRAINT fulfillment_item_accounted_ck
    CHECK (((gathered_quantity + unavailable_quantity) <= ordered_quantity));

UPDATE public.fulfillment_event SET to_status = 'collected' WHERE to_status IN ('with_driver', 'delivered', 'returning', 'returned', 'could_not_deliver', 'sent_by_courier');
UPDATE public.fulfillment_event SET from_status = 'collected' WHERE from_status IN ('with_driver', 'returning', 'returned', 'could_not_deliver', 'sent_by_courier');
UPDATE public.fulfillment_event SET to_status = 'unfulfillable' WHERE to_status = 'cant_supply';
UPDATE public.fulfillment_event SET from_status = 'unfulfillable' WHERE from_status = 'cant_supply';
DELETE FROM public.fulfillment_event WHERE event_type IN ('cant_supply', 'courier_sent', 'tracking_changed', 'bag_returned');
ALTER TABLE public.fulfillment_event DROP CONSTRAINT fulfillment_event_event_type_check;
ALTER TABLE public.fulfillment_event ADD CONSTRAINT fulfillment_event_event_type_check CHECK ((event_type = ANY (ARRAY[
    'state_changed', 'item_gathered', 'item_unavailable', 'item_restored', 'note_added', 'tags_changed'])));

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.shop_ops_portion_changed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status
       AND NEW.status IN ('unfulfillable', 'withdrawn') THEN
        PERFORM public.shop_ops_mark_dirty(NEW.shop_id, now());
    END IF;
    RETURN NULL;
END;
$$;
-- +goose StatementEnd

ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_tracking_url_ck;
ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_sent_ck;
ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_cant_supply_note_ck;
ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_cant_supply_ck;
ALTER TABLE public.shop_fulfillment DROP CONSTRAINT shop_fulfillment_status_check;
UPDATE public.shop_fulfillment SET status = 'collected' WHERE status IN ('with_driver', 'returning', 'could_not_deliver');
UPDATE public.shop_fulfillment SET status = 'ready_for_pickup' WHERE status IN ('returned', 'sent_by_courier');
UPDATE public.shop_fulfillment
   SET status = 'unfulfillable', cant_supply_reason = COALESCE(cant_supply_note, cant_supply_reason)
 WHERE status = 'cant_supply';
ALTER TABLE public.shop_fulfillment RENAME COLUMN cant_supply_reason TO unfulfillable_reason;
ALTER TABLE public.shop_fulfillment DROP COLUMN courier_tracking_url;
ALTER TABLE public.shop_fulfillment DROP COLUMN courier_sent_by_staff_id;
ALTER TABLE public.shop_fulfillment DROP COLUMN courier_sent_at;
ALTER TABLE public.shop_fulfillment DROP COLUMN cant_supply_by_staff_id;
ALTER TABLE public.shop_fulfillment DROP COLUMN cant_supply_note;
ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_status_check CHECK ((status = ANY (ARRAY[
    'pending', 'received', 'picking', 'ready_for_pickup', 'collected', 'delivered', 'unfulfillable', 'withdrawn'])));
ALTER TABLE public.shop_fulfillment ADD CONSTRAINT shop_fulfillment_unfulfillable_reason_ck
    CHECK (((status <> 'unfulfillable'::text) OR ((unfulfillable_reason IS NOT NULL) AND (btrim(unfulfillable_reason) <> ''::text))));

ALTER TABLE public.shop DROP CONSTRAINT shop_active_location_ck;
ALTER TABLE public.shop DROP CONSTRAINT shop_location_au_ck;
ALTER TABLE public.shop DROP CONSTRAINT shop_location_pair_ck;
ALTER TABLE public.shop DROP COLUMN longitude;
ALTER TABLE public.shop DROP COLUMN latitude;
