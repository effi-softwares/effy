-- 129: the hidden demo shop and the demo postcode for store reviewers (any environment, production included).
-- Run by `make review-seed ENV=<env> POSTCODE=<four digits>`; idempotent. The postcode is the operator's choice (a
-- well-formed one no real address uses) and is Effy's ONLY for marked review customers (`coverage_for_postcode(p, true)`).
-- The demo shop's products are created by the review upkeep through the one product writer (`insertProduct`), as
-- Effy's drafts: never on sale to anyone. Review accounts are never created here.
\set ON_ERROR_STOP on

BEGIN;

-- psql does not fill variables inside a DO body: the postcode travels as a transaction setting.
SELECT set_config('review.postcode', :'postcode', true) \gset

-- Refuse a postcode real customers already have on Effy's list.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.delivery_zone_postcode
                WHERE postcode = current_setting('review.postcode') AND NOT review_only) THEN
        RAISE EXCEPTION 'review-seed: % is already on Effy''s delivery list for real customers - choose another postcode', current_setting('review.postcode');
    END IF;
    IF EXISTS (SELECT 1 FROM public.delivery_zone_postcode WHERE review_only AND postcode <> current_setting('review.postcode')) THEN
        RAISE EXCEPTION 'review-seed: another demo postcode already exists - one demo postcode only';
    END IF;
END $$;

INSERT INTO public.delivery_zone_postcode (postcode, zone_id, distance_km, distance_source, added_by, review_only, today_offered)
SELECT :'postcode', NULL, 5, 'manual', 'review-seed', true, true
 WHERE NOT EXISTS (SELECT 1 FROM public.delivery_zone_postcode WHERE postcode = :'postcode');

INSERT INTO public.shop (code, name, status, timezone, address_line1, suburb, postcode, state, notes, is_demo)
SELECT 'DEMO', 'Effy Demo Pantry', 'active', 'Australia/Melbourne', 'Demo store', 'Demo', :'postcode', 'VIC',
       'Hidden demo shop for App Store and Google Play reviewers (129). Never sells; never receives a real order.', true
 WHERE NOT EXISTS (SELECT 1 FROM public.shop WHERE is_demo);

SELECT 'demo shop' AS what, id::text, name FROM public.shop WHERE is_demo
UNION ALL
SELECT 'demo postcode', id::text, postcode FROM public.delivery_zone_postcode WHERE review_only;

COMMIT;
