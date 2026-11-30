-- Pilot fix 12: the hub's street address, for drivers. Staff type it on Settings › Hub and runs beside the hub's point;
-- the driver app shows it and navigates to the point (or, with no point, to the address). Optional: NULL until set.

-- +goose Up
ALTER TABLE public.delivery_settings ADD COLUMN hub_address text;
ALTER TABLE public.delivery_settings ADD CONSTRAINT delivery_settings_hub_address_ck
    CHECK (hub_address IS NULL OR (btrim(hub_address) = hub_address AND hub_address <> '' AND char_length(hub_address) <= 200));

-- +goose Down
ALTER TABLE public.delivery_settings DROP CONSTRAINT delivery_settings_hub_address_ck;
ALTER TABLE public.delivery_settings DROP COLUMN hub_address;
