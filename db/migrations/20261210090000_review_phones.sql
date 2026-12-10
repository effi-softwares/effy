-- 129 amendment A: review phones (constitution v4.5.0). A store reviewer makes their own phone an Effy phone with ONE
-- reusable review setup code while review access is on, so the shared-phone flow is never hidden from review. Only review
-- drivers sign in on a review phone, and a review driver on no other; review phones are removed when access ends. The
-- code is kept only as a SHA-256 digest (the same as a single-use registration code: the registration route compares
-- digests). Writers: `@effy/edge-shared/review` (the code) and `@effy/edge-shared/phones` (the phones).

-- +goose Up

ALTER TABLE public.shared_phone ADD COLUMN review boolean NOT NULL DEFAULT false;
CREATE INDEX shared_phone_review_live_idx ON public.shared_phone (registered_at) WHERE review AND removed_at IS NULL;

-- One row at most: the current review setup code. `staff_id` is the person who set it: a review phone is registered,
-- and removed when access ends, in their name (shared_phone.registered_by / removed_by are staff ids).
CREATE TABLE public.review_phone_code (
    id smallint PRIMARY KEY DEFAULT 1,
    code_digest bytea NOT NULL UNIQUE,
    set_at timestamptz NOT NULL DEFAULT now(),
    set_by text NOT NULL,
    staff_id uuid NOT NULL REFERENCES admin.staff (id),
    CONSTRAINT review_phone_code_one_ck CHECK (id = 1)
);

ALTER TABLE public.review_access_change DROP CONSTRAINT review_access_change_kind_ck;
ALTER TABLE public.review_access_change ADD CONSTRAINT review_access_change_kind_ck CHECK (kind IN (
    'turned_on', 'end_changed', 'turned_off', 'ended_by_date',
    'marked', 'unmarked', 'code_set', 'demo_reset', 'history_reset',
    'phone_code_set', 'phones_removed'));
ALTER TABLE public.review_access_change DROP CONSTRAINT review_access_change_actor_ck;
ALTER TABLE public.review_access_change ADD CONSTRAINT review_access_change_actor_ck
    CHECK (actor_sub IS NOT NULL OR kind IN ('ended_by_date', 'phones_removed'));

-- +goose Down
DELETE FROM public.review_access_change WHERE kind IN ('phone_code_set', 'phones_removed');
ALTER TABLE public.review_access_change DROP CONSTRAINT review_access_change_actor_ck;
ALTER TABLE public.review_access_change ADD CONSTRAINT review_access_change_actor_ck CHECK (actor_sub IS NOT NULL OR kind = 'ended_by_date');
ALTER TABLE public.review_access_change DROP CONSTRAINT review_access_change_kind_ck;
ALTER TABLE public.review_access_change ADD CONSTRAINT review_access_change_kind_ck CHECK (kind IN (
    'turned_on', 'end_changed', 'turned_off', 'ended_by_date',
    'marked', 'unmarked', 'code_set', 'demo_reset', 'history_reset'));
DROP TABLE public.review_phone_code;
DROP INDEX public.shared_phone_review_live_idx;
ALTER TABLE public.shared_phone DROP COLUMN review;
