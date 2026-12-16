-- 131: a driver's data when they leave. Personal extras are erased 90 days after leaving, the work record stops naming them
-- 7 years after; an administrator may erase early or hold both. The periods are written once, in
-- `@effy/shared-types/driver-retention.ts`, and passed to the job - never written in SQL. The one writer of this file's
-- tables, and of the audit scrub, is the fleet service's `retention/` module (`retention.guard.test.ts`).

-- +goose Up

ALTER TABLE public.driver
    ADD COLUMN left_on date,
    ADD COLUMN personal_erased_at timestamptz,
    ADD COLUMN anonymised_at timestamptz,
    ADD COLUMN former_number integer UNIQUE;

-- Drivers who left before 131: the day their record last changed status. UTC here (the operating zone is the services'
-- build-time value, never written in SQL), so at worst a day early - and the clock below is 90 days.
UPDATE public.driver SET left_on = status_changed_at::date WHERE status = 'offboarded';

-- `left_on` is set by the fleet service when a driver is offboarded; a leaver without one (written some other way) is
-- dated by `status_changed_at` in the job's due rule.
ALTER TABLE public.driver
    ADD CONSTRAINT driver_erased_left_ck CHECK (personal_erased_at IS NULL OR status = 'offboarded'),
    ADD CONSTRAINT driver_anonymised_after_erased_ck CHECK (anonymised_at IS NULL OR personal_erased_at IS NOT NULL),
    ADD CONSTRAINT driver_erased_fields_ck CHECK (personal_erased_at IS NULL OR (
        contact_phone IS NULL AND emergency_contact_name IS NULL AND emergency_contact_phone IS NULL AND notes IS NULL
        AND licence_reference IS NULL AND licence_expires_on IS NULL AND licence_class IS NULL AND avatar IS NULL));

CREATE SEQUENCE public.driver_former_number_seq;

-- Each stage of a departed driver's erasure, resumable: the database part, then the sign-in account and analytics.
CREATE TABLE public.driver_erasure (
    driver_id uuid NOT NULL REFERENCES public.driver (id),
    stage text NOT NULL CHECK (stage IN ('personal', 'anonymise')),
    requested_by text,
    requested_at timestamptz NOT NULL DEFAULT now(),
    signin_deleted_at timestamptz,
    analytics_accepted_at timestamptz,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    -- An error's class name, never a value.
    last_error text CHECK (last_error IS NULL OR length(last_error) <= 120),
    done_at timestamptz,
    PRIMARY KEY (driver_id, stage)
);
CREATE INDEX driver_erasure_pending_idx ON public.driver_erasure (requested_at) WHERE done_at IS NULL;

-- An administrator's decision to keep a departed driver's data (an accident claim, a dispute).
CREATE TABLE public.driver_erasure_hold (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    driver_id uuid NOT NULL REFERENCES public.driver (id),
    reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
    placed_by text NOT NULL,
    placed_at timestamptz NOT NULL DEFAULT now(),
    released_by text,
    released_at timestamptz,
    reminded_at timestamptz,
    CHECK ((released_at IS NULL) = (released_by IS NULL))
);
CREATE UNIQUE INDEX driver_erasure_hold_open_uq ON public.driver_erasure_hold (driver_id) WHERE released_at IS NULL;

REVOKE ALL ON TABLE public.driver_erasure, public.driver_erasure_hold FROM effy_shopper;

-- +goose Down

DROP TABLE public.driver_erasure_hold;
DROP TABLE public.driver_erasure;
DROP SEQUENCE public.driver_former_number_seq;
ALTER TABLE public.driver
    DROP CONSTRAINT driver_erased_fields_ck,
    DROP CONSTRAINT driver_anonymised_after_erased_ck,
    DROP CONSTRAINT driver_erased_left_ck,
    DROP COLUMN former_number,
    DROP COLUMN anonymised_at,
    DROP COLUMN personal_erased_at,
    DROP COLUMN left_on;
