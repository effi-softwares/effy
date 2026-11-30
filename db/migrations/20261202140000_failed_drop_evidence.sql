-- Pilot fix 26: evidence on a failed drop. An optional photo (under `proof/<dropId>/`, read only through signed links, like
-- delivery proof) and whether the driver called the customer - for the day a customer says "I was home".

-- +goose Up
ALTER TABLE public.delivery_attempt_failure ADD COLUMN media_key text;
ALTER TABLE public.delivery_attempt_failure ADD COLUMN called_customer boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE public.delivery_attempt_failure DROP COLUMN called_customer;
ALTER TABLE public.delivery_attempt_failure DROP COLUMN media_key;
