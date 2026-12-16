-- 130: card disputes. A bank's challenge to a card payment, as the payment provider reports it - recorded against its
-- payment and order, with every status change and every money movement it caused. The one writer of all three tables is
-- `@effy/edge-shared/payments` `disputes.ts` (`disputes.guard.test.ts`); history and movements are append-only.
--
-- A shop's refund made while its order's payment is disputed is written `held` and not sent to the card: the bank decides
-- what is returned. Held refunds count against the refund ceiling, so nothing can be refunded twice.

-- +goose Up

CREATE TABLE public.payment_dispute (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    provider_dispute_id text NOT NULL UNIQUE,
    payment_intent_id text NOT NULL,
    -- NULL: the provider named a payment Effy has no record of ("Order not found").
    payment_id uuid REFERENCES public.payment (id),
    order_id uuid REFERENCES public."order" (id),
    amount numeric(12,2) NOT NULL CHECK (amount >= 0),
    currency character(3) NOT NULL,
    reason text NOT NULL,
    status text NOT NULL,
    evidence_due_by timestamptz,
    evidence_submitted boolean NOT NULL DEFAULT false,
    livemode boolean NOT NULL,
    opened_at timestamptz NOT NULL,
    ended_at timestamptz,
    -- Order-proofing: a provider event older than this is not applied.
    last_event_at timestamptz NOT NULL,
    -- Once-only staff emails, claimed in the statement that decides to send. A warning that becomes a dispute is told
    -- twice: once as a warning, once as a dispute.
    warning_emailed_at timestamptz,
    opened_emailed_at timestamptz,
    reminded_3d_at timestamptz,
    reminded_1d_at timestamptz,
    outcome_emailed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT payment_dispute_status_ck CHECK (status IN (
        'warning_needs_response', 'warning_under_review', 'warning_closed',
        'needs_response', 'under_review', 'won', 'lost', 'prevented')),
    CONSTRAINT payment_dispute_ended_ck CHECK (
        (ended_at IS NOT NULL) = (status IN ('warning_closed', 'won', 'lost', 'prevented'))),
    CONSTRAINT payment_dispute_currency_ck CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT payment_dispute_reason_ck CHECK (length(reason) BETWEEN 1 AND 64)
);
CREATE INDEX payment_dispute_order_idx ON public.payment_dispute (order_id);
CREATE INDEX payment_dispute_open_idx ON public.payment_dispute (status, evidence_due_by) WHERE ended_at IS NULL;

-- Every change of status (or of "evidence sent") the provider reported. Append-only.
CREATE TABLE public.payment_dispute_event (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    dispute_id uuid NOT NULL REFERENCES public.payment_dispute (id),
    provider_event_id text NOT NULL UNIQUE,
    occurred_at timestamptz NOT NULL,
    from_status text,
    to_status text NOT NULL,
    evidence_submitted boolean NOT NULL
);
CREATE INDEX payment_dispute_event_dispute_idx ON public.payment_dispute_event (dispute_id, occurred_at);

-- Money the provider took from, or returned to, Effy's balance because of a dispute. Append-only.
CREATE TABLE public.payment_dispute_movement (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    dispute_id uuid NOT NULL REFERENCES public.payment_dispute (id),
    provider_txn_id text NOT NULL UNIQUE,
    direction text NOT NULL CHECK (direction IN ('taken', 'returned')),
    amount numeric(12,2) NOT NULL CHECK (amount >= 0),
    fee numeric(12,2) NOT NULL CHECK (fee >= 0),
    currency character(3) NOT NULL,
    occurred_at timestamptz NOT NULL
);
CREATE INDEX payment_dispute_movement_day_idx ON public.payment_dispute_movement (occurred_at);

-- A shop's refund on a disputed payment waits here until the dispute ends.
ALTER TABLE public.refund DROP CONSTRAINT refund_status_check;
ALTER TABLE public.refund ADD CONSTRAINT refund_status_check
    CHECK (status IN ('submitting', 'submitted', 'succeeded', 'failed', 'refused', 'held'));

-- +goose Down

ALTER TABLE public.refund DROP CONSTRAINT refund_status_check;
UPDATE public.refund SET status = 'refused', failure_reason = 'dispute_rollback' WHERE status = 'held';
ALTER TABLE public.refund ADD CONSTRAINT refund_status_check
    CHECK (status IN ('submitting', 'submitted', 'succeeded', 'failed', 'refused'));
DROP TABLE public.payment_dispute_movement;
DROP TABLE public.payment_dispute_event;
DROP TABLE public.payment_dispute;
