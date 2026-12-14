-- 129: the demo postcode for store reviewers (any environment, production included). Amendment B: both review sets
-- deliver to this one postcode; each set's hidden demo shop is made at it by `make review-ready` (from `REVIEW_SETS`, the
-- one place their names live), so this seed writes no shop.
-- Run by `make review-seed ENV=<env> POSTCODE=<four digits>`; idempotent. The postcode is the operator's choice (a
-- well-formed one no real address uses) and is Effy's ONLY for marked review customers (`coverage_for_postcode(p, true)`).
-- Because no real address uses it, every street a reviewer reads at it is fictional by construction.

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

-- A demo shop made by the first version stays and becomes the App Store set's (the migration did that); review-ready renames it.
SELECT 'demo postcode' AS what, id::text, postcode FROM public.delivery_zone_postcode WHERE review_only
UNION ALL
SELECT 'demo shop (' || review_set || ')', id::text, name FROM public.shop WHERE review_set IS NOT NULL;

COMMIT;
