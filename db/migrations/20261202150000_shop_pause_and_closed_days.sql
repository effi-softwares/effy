-- Pilot fix 29: a shop can pause itself, or close on chosen days. While paused or closed - and, as before this change
-- should already have meant, while not `active` - its products are not sold and it is not visited for collection. The rule
-- is in ONE place: `shopSellingSql` in @effy/edge-shared availability. Back-office sees and overrides both.

-- +goose Up
-- Paused since `paused_at`, until `paused_until` (NULL = until it is unpaused). Who paused it: the shop or Effy.
ALTER TABLE public.shop ADD COLUMN paused_at timestamp with time zone;
ALTER TABLE public.shop ADD COLUMN paused_until timestamp with time zone;
ALTER TABLE public.shop ADD COLUMN paused_by text;
ALTER TABLE public.shop ADD COLUMN pause_note text;
ALTER TABLE public.shop ADD CONSTRAINT shop_pause_ck CHECK (
    (paused_at IS NULL AND paused_until IS NULL AND paused_by IS NULL AND pause_note IS NULL)
    OR (paused_at IS NOT NULL AND paused_by IN ('shop', 'effy') AND (paused_until IS NULL OR paused_until > paused_at)
        AND (pause_note IS NULL OR char_length(pause_note) <= 200)));

-- A day the shop is closed, on Effy's clock. One row per day; removing it reopens that day.
CREATE TABLE public.shop_closed_day (
    shop_id uuid NOT NULL REFERENCES public.shop(id) ON DELETE CASCADE,
    day date NOT NULL,
    note text,
    created_by text NOT NULL,
    created_by_kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    PRIMARY KEY (shop_id, day),
    CONSTRAINT shop_closed_day_kind_ck CHECK (created_by_kind IN ('shop', 'effy')),
    CONSTRAINT shop_closed_day_note_ck CHECK (note IS NULL OR char_length(note) <= 200)
);

-- +goose Down
DROP TABLE public.shop_closed_day;
ALTER TABLE public.shop DROP CONSTRAINT shop_pause_ck;
ALTER TABLE public.shop DROP COLUMN pause_note;
ALTER TABLE public.shop DROP COLUMN paused_by;
ALTER TABLE public.shop DROP COLUMN paused_until;
ALTER TABLE public.shop DROP COLUMN paused_at;
