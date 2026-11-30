-- Pilot fix 32: a failed delivery gets a real decision. A fifth outcome, `courier` (the order was moved to courier
-- delivery), beside redelivered / refunded / collected / other. The service checks each outcome's work was done; the
-- planner re-plans a returned parcel only after a `redelivered` decision (until now, any resolution - "Refunded"
-- included - sent it out again today with no window).

-- +goose Up
ALTER TABLE public.delivery_attempt_failure DROP CONSTRAINT delivery_attempt_failure_resolution_outcome_check;
ALTER TABLE public.delivery_attempt_failure ADD CONSTRAINT delivery_attempt_failure_resolution_outcome_check
    CHECK (resolution_outcome = ANY (ARRAY['redelivered', 'refunded', 'collected', 'courier', 'other']));

-- +goose Down
UPDATE public.delivery_attempt_failure SET resolution_outcome = 'other', resolution_note = COALESCE(resolution_note, 'Sent by courier')
 WHERE resolution_outcome = 'courier';
ALTER TABLE public.delivery_attempt_failure DROP CONSTRAINT delivery_attempt_failure_resolution_outcome_check;
ALTER TABLE public.delivery_attempt_failure ADD CONSTRAINT delivery_attempt_failure_resolution_outcome_check
    CHECK (resolution_outcome = ANY (ARRAY['redelivered', 'refunded', 'collected', 'other']));
