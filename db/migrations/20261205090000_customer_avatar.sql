-- The picture a customer chose to be shown as (2026-12-01): an id from @effy/shared-types driver-avatars.ts, the one list of
-- pictures (shared with drivers, 125), which the customer service checks. NULL until they choose - the app shows its default
-- then, which is never stored. Not personal data, but cleared with the rest of the row on erasure.

-- +goose Up
ALTER TABLE public.customer ADD COLUMN avatar text;
ALTER TABLE public.customer ADD CONSTRAINT customer_avatar_ck CHECK (avatar IS NULL OR avatar ~ '^[a-z][0-9]{2}$');

-- +goose Down
ALTER TABLE public.customer DROP COLUMN avatar;
