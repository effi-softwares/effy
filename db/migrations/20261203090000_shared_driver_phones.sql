-- 124: shared driver phones (constitution v4.1.0). A phone back-office registers proves itself with a key that never
-- leaves it; on such a phone a driver signs in with a personal six-digit PIN. The one writer of every table here is
-- `@effy/edge-shared/phones` (`phones.guard.test.ts`). The PIN is never stored readable: a peppered scrypt hash.
-- Read only by the driver and fleet services (main role) - nothing here is granted to effy_shopper.

-- +goose Up

-- A registered Effy phone. Removed phones are kept for the record; one registers again as a new row with a new key.
CREATE TABLE public.shared_phone (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    name text NOT NULL,
    public_key bytea NOT NULL,
    platform text NOT NULL,
    model text,
    os_version text,
    app_version text,
    registered_at timestamptz NOT NULL DEFAULT now(),
    registered_by uuid NOT NULL REFERENCES admin.staff (id),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    removed_at timestamptz,
    removed_by uuid REFERENCES admin.staff (id),
    removed_reason text,
    revision integer NOT NULL DEFAULT 1,
    CONSTRAINT shared_phone_name_ck CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 40),
    CONSTRAINT shared_phone_platform_ck CHECK (platform IN ('android', 'ios')),
    CONSTRAINT shared_phone_removed_reason_ck CHECK (removed_reason IS NULL OR removed_reason IN ('lost', 'retired', 'other')),
    CONSTRAINT shared_phone_removed_ck CHECK (
        (removed_at IS NULL AND removed_by IS NULL AND removed_reason IS NULL)
        OR (removed_at IS NOT NULL AND removed_by IS NOT NULL AND removed_reason IS NOT NULL))
);
-- Names are unique among phones still registered (FR-004).
CREATE UNIQUE INDEX shared_phone_name_live_uq ON public.shared_phone (lower(name)) WHERE removed_at IS NULL;

-- One code, one phone. The code is shown once and kept only as a SHA-256 digest (44 random bits, ten minutes).
CREATE TABLE public.phone_registration_code (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    phone_name text NOT NULL,
    code_digest bytea NOT NULL UNIQUE,
    created_by uuid NOT NULL REFERENCES admin.staff (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    phone_id uuid REFERENCES public.shared_phone (id),
    cancelled_at timestamptz,
    CONSTRAINT phone_registration_code_name_ck CHECK (phone_name = btrim(phone_name) AND char_length(phone_name) BETWEEN 1 AND 40),
    CONSTRAINT phone_registration_code_used_ck CHECK ((used_at IS NULL) = (phone_id IS NULL)),
    CONSTRAINT phone_registration_code_one_end_ck CHECK (used_at IS NULL OR cancelled_at IS NULL)
);

-- One PIN per driver. Cleared = no hash (both or neither).
CREATE TABLE public.driver_pin (
    driver_id uuid PRIMARY KEY REFERENCES public.driver (id),
    pin_hash bytea,
    pin_salt bytea,
    changed_at timestamptz,
    failed_count integer NOT NULL DEFAULT 0,
    locked_at timestamptz,
    locked_phone_id uuid REFERENCES public.shared_phone (id),
    CONSTRAINT driver_pin_hash_ck CHECK ((pin_hash IS NULL) = (pin_salt IS NULL)),
    CONSTRAINT driver_pin_failed_ck CHECK (failed_count >= 0)
);

-- A driver signed in on a registered phone.
CREATE TABLE public.phone_session (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    phone_id uuid NOT NULL REFERENCES public.shared_phone (id),
    driver_id uuid NOT NULL REFERENCES public.driver (id),
    method text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    ends_at timestamptz NOT NULL,
    ended_at timestamptz,
    end_reason text,
    CONSTRAINT phone_session_method_ck CHECK (method IN ('pin', 'email_code')),
    CONSTRAINT phone_session_end_ck CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
    CONSTRAINT phone_session_reason_ck CHECK (end_reason IS NULL OR end_reason IN
        ('end_shift', 'switch_driver', 'overnight', 'phone_removed', 'driver_suspended', 'pin_tries'))
);
CREATE INDEX phone_session_phone_started_idx ON public.phone_session (phone_id, started_at DESC);
CREATE INDEX phone_session_driver_started_idx ON public.phone_session (driver_id, started_at DESC);
CREATE INDEX phone_session_open_idx ON public.phone_session (phone_id) WHERE ended_at IS NULL;

-- Wrong PINs only, for the per-phone pause (10 in 15 minutes). Purged after a day.
CREATE TABLE public.phone_pin_attempt (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    phone_id uuid NOT NULL REFERENCES public.shared_phone (id),
    driver_id uuid REFERENCES public.driver (id),
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX phone_pin_attempt_phone_at_idx ON public.phone_pin_attempt (phone_id, at DESC);

-- A PIN sign-in the server granted. This history, never the app, decides whether a token began by PIN or by email code
-- (only an email code may choose a new PIN without the old one). A token is refused a reset by ANY grant near its
-- auth_time, so a later sign-in or a cleared PIN cannot hide it. Purged after a day.
CREATE TABLE public.phone_pin_grant (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    driver_id uuid NOT NULL REFERENCES public.driver (id),
    phone_id uuid NOT NULL REFERENCES public.shared_phone (id),
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX phone_pin_grant_driver_at_idx ON public.phone_pin_grant (driver_id, at DESC);

-- A signed request's nonce, refused if seen again. Purged after a day (the time window is two minutes).
CREATE TABLE public.phone_request_nonce (
    phone_key_digest bytea NOT NULL,
    nonce text NOT NULL,
    seen_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (phone_key_digest, nonce),
    CONSTRAINT phone_request_nonce_ck CHECK (char_length(nonce) BETWEEN 16 AND 64)
);

-- The driver guard refuses a token whose `auth_time` is earlier (a phone removed, the driver suspended - R5).
ALTER TABLE public.driver ADD COLUMN signed_out_before timestamptz;

-- A driver is emailed when their PIN is set, changed or cleared.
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

-- +goose Down
DELETE FROM public.notification WHERE type = ANY (ARRAY['driver_pin_set', 'driver_pin_changed', 'driver_pin_cleared']);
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
    'order_refunded', 'order_cancelled', 'order_items_unavailable', 'order_delivery_failed', 'order_running_late']));
ALTER TABLE public.driver DROP COLUMN signed_out_before;
DROP TABLE public.phone_request_nonce;
DROP TABLE public.phone_pin_grant;
DROP TABLE public.phone_pin_attempt;
DROP TABLE public.phone_session;
DROP TABLE public.driver_pin;
DROP TABLE public.phone_registration_code;
DROP TABLE public.shared_phone;
