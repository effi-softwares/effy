-- 125: the picture a driver chose to be shown as. Only its id: the list is @effy/shared-types driver-avatars.ts, which the
-- driver service checks. NULL until they choose. Read and written by the driver service (main role) only.

-- +goose Up
ALTER TABLE public.driver ADD COLUMN avatar text;
ALTER TABLE public.driver ADD CONSTRAINT driver_avatar_ck CHECK (avatar IS NULL OR avatar ~ '^[a-z][0-9]{2}$');

-- +goose Down
ALTER TABLE public.driver DROP COLUMN avatar;
