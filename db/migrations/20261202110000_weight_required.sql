-- Pilot fix 17: a real weight is a required detail. A variant whose weight was never given is counted at 500 g
-- (`weight_is_assumed`), which misprices the fee's weight band and misjudges the van payload. Listed as a missing required
-- detail named "Weight" (per size), so - with no other change - a shop cannot submit it, Effy cannot approve it, and the
-- shop's and back-office's Missing details lists show every product on sale still on the assumed weight (they stay on
-- sale: a requirement added later lists, it does not withdraw). `attribute_id` is NULL: weight is a column, not an attribute.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.product_missing_required(p uuid) RETURNS TABLE(attribute_id uuid, attribute_name text, variant_id uuid)
    LANGUAGE sql STABLE
    AS $fn$
    WITH req AS (
        SELECT f.attribute_id, ad.name, f.section, f."position"
          FROM public.product pr
          JOIN public.category_form f ON f.category_id = pr.primary_category_id AND f.level = 'required'
          JOIN public.attribute_definition ad ON ad.id = f.attribute_id
         WHERE pr.id = p
    ),
    held AS (
        SELECT v.attribute_definition_id AS attribute_id, bool_or(v.variant_id IS NULL) AS whole, bool_or(v.variant_id IS NOT NULL) AS per_variant
          FROM public.product_attribute_value v
         WHERE v.product_id = p
         GROUP BY v.attribute_definition_id
    ),
    missing AS (
        SELECT r.attribute_id, r.name, NULL::uuid AS variant_id, r.section, r."position", 0 AS vpos
          FROM req r
          LEFT JOIN held h ON h.attribute_id = r.attribute_id
         WHERE h.attribute_id IS NULL
        UNION ALL
        SELECT r.attribute_id, r.name, pv.id, r.section, r."position", pv."position"
          FROM req r
          JOIN held h ON h.attribute_id = r.attribute_id AND h.per_variant AND NOT h.whole
          JOIN public.product_variant pv ON pv.product_id = p AND pv.state = 'active'
         WHERE NOT EXISTS (SELECT 1 FROM public.product_attribute_value v
                            WHERE v.product_id = p AND v.attribute_definition_id = r.attribute_id AND v.variant_id = pv.id)
        UNION ALL
        -- Pilot fix 17: every size on sale still on the assumed weight. Named per size only when there is more than one.
        SELECT NULL::uuid, 'Weight',
               CASE WHEN (SELECT count(*) FROM public.product_variant x WHERE x.product_id = p AND x.state = 'active') > 1 THEN pv.id END,
               'zz_weight', 0, pv."position"
          FROM public.product_variant pv
         WHERE pv.product_id = p AND pv.state = 'active' AND pv.weight_is_assumed
    )
    SELECT attribute_id, name, variant_id FROM missing ORDER BY section, "position", name, vpos
$fn$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.product_missing_required(p uuid) RETURNS TABLE(attribute_id uuid, attribute_name text, variant_id uuid)
    LANGUAGE sql STABLE
    AS $fn$
    WITH req AS (
        SELECT f.attribute_id, ad.name, f.section, f."position"
          FROM public.product pr
          JOIN public.category_form f ON f.category_id = pr.primary_category_id AND f.level = 'required'
          JOIN public.attribute_definition ad ON ad.id = f.attribute_id
         WHERE pr.id = p
    ),
    held AS (
        SELECT v.attribute_definition_id AS attribute_id, bool_or(v.variant_id IS NULL) AS whole, bool_or(v.variant_id IS NOT NULL) AS per_variant
          FROM public.product_attribute_value v
         WHERE v.product_id = p
         GROUP BY v.attribute_definition_id
    ),
    missing AS (
        SELECT r.attribute_id, r.name, NULL::uuid AS variant_id, r.section, r."position", 0 AS vpos
          FROM req r
          LEFT JOIN held h ON h.attribute_id = r.attribute_id
         WHERE h.attribute_id IS NULL
        UNION ALL
        SELECT r.attribute_id, r.name, pv.id, r.section, r."position", pv."position"
          FROM req r
          JOIN held h ON h.attribute_id = r.attribute_id AND h.per_variant AND NOT h.whole
          JOIN public.product_variant pv ON pv.product_id = p AND pv.state = 'active'
         WHERE NOT EXISTS (SELECT 1 FROM public.product_attribute_value v
                            WHERE v.product_id = p AND v.attribute_definition_id = r.attribute_id AND v.variant_id = pv.id)
    )
    SELECT attribute_id, name, variant_id FROM missing ORDER BY section, "position", name, vpos
$fn$;
-- +goose StatementEnd
