-- Pilot fix 25: staff correct a paid order's address, phone and delivery instructions until it is out for delivery.
-- Checkout is otherwise the only writer of `order.delivery_address`; a typo meant a certain failed delivery. Each
-- correction is kept here, append-only, with what it was, what it became and why (the order's activity drawer reads it).

-- +goose Up
CREATE TABLE public.order_delivery_details_change (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES public."order"(id) ON DELETE CASCADE,
    actor_sub text NOT NULL,
    reason text NOT NULL,
    before jsonb NOT NULL,
    after jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_delivery_details_change_reason_ck CHECK (btrim(reason) <> '' AND char_length(reason) <= 500)
);
CREATE INDEX order_delivery_details_change_order_idx ON public.order_delivery_details_change (order_id, created_at);

-- Append-only by its one writer (orders' delivery-details service) and by grant, as the platform's other records are
-- (no trigger: a trigger with a rule is logic nobody looks for). Erasure deletes an erased customer's rows.
REVOKE UPDATE ON TABLE public.order_delivery_details_change FROM effy_shopper;

-- +goose Down
DROP TABLE public.order_delivery_details_change;
