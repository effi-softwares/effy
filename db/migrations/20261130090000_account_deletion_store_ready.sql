-- 122 Account deletion, ready for the stores (specs/122-account-deletion-store-ready).
--
-- • customer_closure_request.completion_email_at: the one "your account has been erased" email. Stamped in the erasure
--   transaction before it is sent (at most once), or by `make reapply-erasures` so a restored backup sends none.
-- • delivery_proof.media_removed_at: an erased customer's delivery photo, deleted 180 days after the delivery. Its file
--   is gone (every stored version) and `media_key` is NULL; how and when it was delivered stays.
-- • analytics_deletion: an erased customer whose analytics the provider has not yet accepted for deletion. Opaque ids only.
-- Additive: code from before 122 never writes the new values, and the CHECKs only widen.

-- +goose Up
ALTER TABLE public.customer_closure_request ADD COLUMN completion_email_at timestamp with time zone;

ALTER TABLE public.delivery_proof ADD COLUMN media_removed_at timestamp with time zone;
ALTER TABLE public.delivery_proof DROP CONSTRAINT delivery_proof_photo_media_check;
ALTER TABLE public.delivery_proof ADD CONSTRAINT delivery_proof_photo_media_check
    CHECK (method <> 'photo' OR media_key IS NOT NULL OR media_removed_at IS NOT NULL);
ALTER TABLE public.delivery_proof DROP CONSTRAINT delivery_proof_signature_media_check;
ALTER TABLE public.delivery_proof ADD CONSTRAINT delivery_proof_signature_media_check
    CHECK (method <> 'signature' OR media_key IS NOT NULL OR media_removed_at IS NOT NULL);
ALTER TABLE public.delivery_proof ADD CONSTRAINT delivery_proof_removed_ck
    CHECK (media_removed_at IS NULL OR media_key IS NULL);

CREATE TABLE public.analytics_deletion (
    customer_id uuid NOT NULL PRIMARY KEY REFERENCES public.customer(id) ON DELETE CASCADE,
    requested_at timestamp with time zone DEFAULT now() NOT NULL,
    accepted_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    CONSTRAINT analytics_deletion_attempts_check CHECK (attempts >= 0)
);
CREATE INDEX analytics_deletion_pending_idx ON public.analytics_deletion (requested_at) WHERE accepted_at IS NULL;

-- Shoppers' role: nothing here is theirs.
REVOKE ALL ON TABLE public.analytics_deletion FROM effy_shopper;

-- +goose Down
DROP TABLE public.analytics_deletion;

-- A removed file can't be brought back: while one exists the old CHECKs refuse, and so does this Down.
ALTER TABLE public.delivery_proof DROP CONSTRAINT delivery_proof_removed_ck;
ALTER TABLE public.delivery_proof DROP CONSTRAINT delivery_proof_signature_media_check;
ALTER TABLE public.delivery_proof ADD CONSTRAINT delivery_proof_signature_media_check
    CHECK (method <> 'signature' OR media_key IS NOT NULL);
ALTER TABLE public.delivery_proof DROP CONSTRAINT delivery_proof_photo_media_check;
ALTER TABLE public.delivery_proof ADD CONSTRAINT delivery_proof_photo_media_check
    CHECK (method <> 'photo' OR media_key IS NOT NULL);
ALTER TABLE public.delivery_proof DROP COLUMN media_removed_at;

ALTER TABLE public.customer_closure_request DROP COLUMN completion_email_at;
