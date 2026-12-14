-- 129 amendment B: two review sets that never meet (constitution v4.6.0). App Store review and Google Play review each get
-- their own customer, two drivers, demo shop, vans, phone setup code, review phones and switch. The set is a key
-- ('apple' | 'google') no reviewer ever reads. The one writer of every review_* table is still `@effy/edge-shared/review`.
--
-- Old readers keep working through the deploy: `shop.is_demo` and `shared_phone.review` become GENERATED from the new set
-- columns, and the no-argument `review_access_on()` stays as "any set on" (dropped by a later migration once the services
-- that call it are deployed).

-- +goose Up

-- ── review_access: one row per set ─────────────────────────────────────────────────────────────────────────────────
-- What was the one switch becomes the Apple set's; the Google set starts in the same state, so nothing a reviewer is
-- using now turns off by itself.
ALTER TABLE public.review_access DROP CONSTRAINT review_access_one_ck;
ALTER TABLE public.review_access ADD COLUMN set_key text;
UPDATE public.review_access SET set_key = 'apple' WHERE id = 1;
ALTER TABLE public.review_access DROP CONSTRAINT review_access_pkey;
ALTER TABLE public.review_access DROP COLUMN id;
ALTER TABLE public.review_access ALTER COLUMN set_key SET NOT NULL;
ALTER TABLE public.review_access ADD CONSTRAINT review_access_pkey PRIMARY KEY (set_key);
ALTER TABLE public.review_access ADD CONSTRAINT review_access_set_ck CHECK (set_key IN ('apple', 'google'));
-- Once per end: the log says the set's access ended by itself (was review_upkeep_state.last_ended_at).
ALTER TABLE public.review_access ADD COLUMN end_noted_at timestamptz;
UPDATE public.review_access ra SET end_noted_at = s.last_ended_at FROM public.review_upkeep_state s WHERE s.id = 1;
ALTER TABLE public.review_upkeep_state DROP COLUMN last_ended_at;
INSERT INTO public.review_access (set_key, ends_at, turned_on_at, turned_on_by, end_noted_at)
SELECT 'google', ends_at, turned_on_at, turned_on_by, end_noted_at FROM public.review_access WHERE set_key = 'apple';

-- +goose StatementBegin
CREATE FUNCTION public.review_access_on(p_set text) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT COALESCE((SELECT ra.ends_at > now() FROM public.review_access ra WHERE ra.set_key = p_set), false) $$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.review_access_on() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT EXISTS (SELECT 1 FROM public.review_access ra WHERE ra.ends_at > now()) $$;
-- +goose StatementEnd

-- ── review_account: six slots ─────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.review_account DROP CONSTRAINT review_account_slot_ck;
ALTER TABLE public.review_account DROP CONSTRAINT review_account_target_ck;
UPDATE public.review_account SET slot = slot || '-1' WHERE slot IN ('apple-driver', 'google-driver');
ALTER TABLE public.review_account ADD CONSTRAINT review_account_slot_ck CHECK (slot IN (
    'apple-customer', 'apple-driver-1', 'apple-driver-2', 'google-customer', 'google-driver-1', 'google-driver-2'));
ALTER TABLE public.review_account ADD CONSTRAINT review_account_target_ck CHECK (
    (slot LIKE '%-customer' AND customer_id IS NOT NULL AND driver_id IS NULL)
    OR (slot LIKE '%-driver-_' AND driver_id IS NOT NULL AND customer_id IS NULL));
ALTER TABLE public.review_account ADD COLUMN set_key text GENERATED ALWAYS AS (split_part(slot, '-', 1)) STORED;
CREATE INDEX review_account_set_idx ON public.review_account (set_key);

-- ── review_access_change: which set ───────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.review_access_change DROP CONSTRAINT review_access_change_slot_ck;
-- The log is append-only for the application; renaming two slots it names is this migration's, once.
UPDATE public.review_access_change SET slot = slot || '-1' WHERE slot IN ('apple-driver', 'google-driver');
ALTER TABLE public.review_access_change ADD CONSTRAINT review_access_change_slot_ck CHECK (slot IS NULL OR slot IN (
    'apple-customer', 'apple-driver-1', 'apple-driver-2', 'google-customer', 'google-driver-1', 'google-driver-2'));
ALTER TABLE public.review_access_change ADD COLUMN set_key text;
UPDATE public.review_access_change SET set_key = CASE WHEN slot IS NOT NULL THEN split_part(slot, '-', 1) ELSE 'apple' END;
ALTER TABLE public.review_access_change ADD CONSTRAINT review_access_change_set_ck CHECK (set_key IS NULL OR set_key IN ('apple', 'google'));

-- ── The codes: one driver code and one phone setup code per set ───────────────────────────────────────────────────
-- A set's two drivers share its code (Apple's form holds one credential). Today's code of each store's one driver
-- becomes its set's code.
ALTER TABLE public.review_driver_code ADD COLUMN set_key text;
UPDATE public.review_driver_code c SET set_key = a.set_key FROM public.review_account a WHERE a.driver_id = c.driver_id;
DELETE FROM public.review_driver_code WHERE set_key IS NULL;
ALTER TABLE public.review_driver_code DROP CONSTRAINT review_driver_code_pkey;
ALTER TABLE public.review_driver_code DROP COLUMN driver_id;
ALTER TABLE public.review_driver_code ALTER COLUMN set_key SET NOT NULL;
ALTER TABLE public.review_driver_code ADD CONSTRAINT review_driver_code_pkey PRIMARY KEY (set_key);
ALTER TABLE public.review_driver_code ADD CONSTRAINT review_driver_code_set_ck CHECK (set_key IN ('apple', 'google'));

ALTER TABLE public.review_phone_code DROP CONSTRAINT review_phone_code_one_ck;
ALTER TABLE public.review_phone_code ADD COLUMN set_key text;
UPDATE public.review_phone_code SET set_key = 'apple';
ALTER TABLE public.review_phone_code DROP CONSTRAINT review_phone_code_pkey;
ALTER TABLE public.review_phone_code DROP COLUMN id;
ALTER TABLE public.review_phone_code ALTER COLUMN set_key SET NOT NULL;
ALTER TABLE public.review_phone_code ADD CONSTRAINT review_phone_code_pkey PRIMARY KEY (set_key);
ALTER TABLE public.review_phone_code ADD CONSTRAINT review_phone_code_set_ck CHECK (set_key IN ('apple', 'google'));
REVOKE ALL ON TABLE public.review_phone_code FROM effy_shopper;

-- ── A demo shop per set ───────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.shop ADD COLUMN review_set text;
ALTER TABLE public.shop ADD CONSTRAINT shop_review_set_ck CHECK (review_set IS NULL OR review_set IN ('apple', 'google'));
UPDATE public.shop SET review_set = 'apple' WHERE is_demo;
DROP INDEX public.shop_one_demo_uq;
ALTER TABLE public.shop DROP COLUMN is_demo;
ALTER TABLE public.shop ADD COLUMN is_demo boolean GENERATED ALWAYS AS (review_set IS NOT NULL) STORED;
CREATE UNIQUE INDEX shop_review_set_uq ON public.shop (review_set) WHERE review_set IS NOT NULL;

-- ── A set's own vans ──────────────────────────────────────────────────────────────────────────────────────────────
-- Issued only to that set's drivers; a real van is never issued to a review driver (fleet `issueVehicle`).
ALTER TABLE public.vehicle ADD COLUMN review_set text;
ALTER TABLE public.vehicle ADD CONSTRAINT vehicle_review_set_ck CHECK (review_set IS NULL OR review_set IN ('apple', 'google'));

-- ── A set's own review phones ─────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.shared_phone ADD COLUMN review_set text;
ALTER TABLE public.shared_phone ADD CONSTRAINT shared_phone_review_set_ck CHECK (review_set IS NULL OR review_set IN ('apple', 'google'));
UPDATE public.shared_phone SET review_set = 'apple' WHERE review;
DROP INDEX public.shared_phone_review_live_idx;
ALTER TABLE public.shared_phone DROP COLUMN review;
ALTER TABLE public.shared_phone ADD COLUMN review boolean GENERATED ALWAYS AS (review_set IS NOT NULL) STORED;
CREATE INDEX shared_phone_review_live_idx ON public.shared_phone (review_set, registered_at) WHERE review_set IS NOT NULL AND removed_at IS NULL;

-- +goose Down
-- Collapses back to 129 A's shape: the Apple set's switch and codes become the one switch and codes; the Google set's
-- shop, vans and phones lose their set (a shop or phone is kept, as an ordinary one).
DROP INDEX public.shared_phone_review_live_idx;
ALTER TABLE public.shared_phone DROP COLUMN review;
ALTER TABLE public.shared_phone ADD COLUMN review boolean NOT NULL DEFAULT false;
UPDATE public.shared_phone SET review = (review_set IS NOT NULL);
ALTER TABLE public.shared_phone DROP CONSTRAINT shared_phone_review_set_ck;
ALTER TABLE public.shared_phone DROP COLUMN review_set;
CREATE INDEX shared_phone_review_live_idx ON public.shared_phone (registered_at) WHERE review AND removed_at IS NULL;

ALTER TABLE public.vehicle DROP CONSTRAINT vehicle_review_set_ck;
ALTER TABLE public.vehicle DROP COLUMN review_set;

DROP INDEX public.shop_review_set_uq;
ALTER TABLE public.shop DROP COLUMN is_demo;
ALTER TABLE public.shop ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
UPDATE public.shop SET is_demo = true WHERE review_set = 'apple';
ALTER TABLE public.shop DROP CONSTRAINT shop_review_set_ck;
ALTER TABLE public.shop DROP COLUMN review_set;
CREATE UNIQUE INDEX shop_one_demo_uq ON public.shop (is_demo) WHERE is_demo;

DELETE FROM public.review_phone_code WHERE set_key <> 'apple';
ALTER TABLE public.review_phone_code DROP CONSTRAINT review_phone_code_set_ck;
ALTER TABLE public.review_phone_code DROP CONSTRAINT review_phone_code_pkey;
ALTER TABLE public.review_phone_code ADD COLUMN id smallint NOT NULL DEFAULT 1;
ALTER TABLE public.review_phone_code DROP COLUMN set_key;
ALTER TABLE public.review_phone_code ADD CONSTRAINT review_phone_code_pkey PRIMARY KEY (id);
ALTER TABLE public.review_phone_code ADD CONSTRAINT review_phone_code_one_ck CHECK (id = 1);

ALTER TABLE public.review_driver_code ADD COLUMN driver_id uuid REFERENCES public.driver (id) ON DELETE CASCADE;
UPDATE public.review_driver_code c SET driver_id = a.driver_id FROM public.review_account a WHERE a.slot = c.set_key || '-driver-1';
DELETE FROM public.review_driver_code WHERE driver_id IS NULL;
ALTER TABLE public.review_driver_code DROP CONSTRAINT review_driver_code_set_ck;
ALTER TABLE public.review_driver_code DROP CONSTRAINT review_driver_code_pkey;
ALTER TABLE public.review_driver_code DROP COLUMN set_key;
ALTER TABLE public.review_driver_code ALTER COLUMN driver_id SET NOT NULL;
ALTER TABLE public.review_driver_code ADD CONSTRAINT review_driver_code_pkey PRIMARY KEY (driver_id);

ALTER TABLE public.review_access_change DROP CONSTRAINT review_access_change_set_ck;
ALTER TABLE public.review_access_change DROP COLUMN set_key;
ALTER TABLE public.review_access_change DROP CONSTRAINT review_access_change_slot_ck;
DELETE FROM public.review_access_change WHERE slot IN ('apple-driver-2', 'google-driver-2');
UPDATE public.review_access_change SET slot = left(slot, -2) WHERE slot IN ('apple-driver-1', 'google-driver-1');
ALTER TABLE public.review_access_change ADD CONSTRAINT review_access_change_slot_ck CHECK (slot IS NULL OR slot IN ('apple-customer', 'google-customer', 'apple-driver', 'google-driver'));

DROP INDEX public.review_account_set_idx;
ALTER TABLE public.review_account DROP COLUMN set_key;
ALTER TABLE public.review_account DROP CONSTRAINT review_account_slot_ck;
ALTER TABLE public.review_account DROP CONSTRAINT review_account_target_ck;
DELETE FROM public.review_account WHERE slot IN ('apple-driver-2', 'google-driver-2');
UPDATE public.review_account SET slot = left(slot, -2) WHERE slot IN ('apple-driver-1', 'google-driver-1');
ALTER TABLE public.review_account ADD CONSTRAINT review_account_slot_ck CHECK (slot IN ('apple-customer', 'google-customer', 'apple-driver', 'google-driver'));
ALTER TABLE public.review_account ADD CONSTRAINT review_account_target_ck CHECK (
    (slot LIKE '%-customer' AND customer_id IS NOT NULL AND driver_id IS NULL)
    OR (slot LIKE '%-driver' AND driver_id IS NOT NULL AND customer_id IS NULL));

DROP FUNCTION public.review_access_on(text);

ALTER TABLE public.review_upkeep_state ADD COLUMN last_ended_at timestamptz;
UPDATE public.review_upkeep_state s SET last_ended_at = ra.end_noted_at FROM public.review_access ra WHERE s.id = 1 AND ra.set_key = 'apple';
DELETE FROM public.review_access WHERE set_key <> 'apple';
ALTER TABLE public.review_access DROP COLUMN end_noted_at;
ALTER TABLE public.review_access DROP CONSTRAINT review_access_set_ck;
ALTER TABLE public.review_access DROP CONSTRAINT review_access_pkey;
ALTER TABLE public.review_access ADD COLUMN id smallint NOT NULL DEFAULT 1;
ALTER TABLE public.review_access DROP COLUMN set_key;
ALTER TABLE public.review_access ADD CONSTRAINT review_access_pkey PRIMARY KEY (id);
ALTER TABLE public.review_access ADD CONSTRAINT review_access_one_ck CHECK (id = 1);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.review_access_on() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT COALESCE((SELECT ra.ends_at > now() FROM public.review_access ra WHERE ra.id = 1), false) $$;
-- +goose StatementEnd
