-- Delete every shop but the hidden demo shop (129), and everything that hangs off them. DEV ONLY, operator-run
-- through `make reset-shops` (scripts/reset-shops.sh), which then deletes the departing logins from the shop Cognito
-- pool and creates the new shops.
--
-- Goes: each non-demo shop and every row that depends on it - found by following the foreign keys, not by a list, so a
-- table a later migration adds is covered: its products (variants, options, pictures, details, placements, changes,
-- imports, stock movements and holds), its team and their roles, sections, settings, closed days and figures, and the
-- customers' carts, saved items and list entries that pointed at its products. Also the departing people's shop-app
-- phones, guided-tour state and notifications (those name a person, not a shop, so no key leads to them).
--
-- Stays: the demo shop and all of its rows, back-office, customers, drivers, categories, delivery set-up, promotions.
-- A promotion that targeted a departing product loses that target. Pictures in the media bucket are not touched.
--
-- Refused, nothing removed: while any order still points at a departing shop - run `make purge-orders` first. Deleting
-- here would leave orders with no lines and no fulfilment.
--
-- Run with -v dry_run=true to do all of it and roll back.

\set ON_ERROR_STOP on
\if :{?dry_run}
\else
\set dry_run false
\endif

BEGIN;

SET LOCAL lock_timeout = '30s';

CREATE TEMP TABLE purged (tbl text PRIMARY KEY, n bigint NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE departing_sub (sub text PRIMARY KEY) ON COMMIT DROP;

-- Deletes the rows of `target` matching `cond`, first deleting - recursively - every row elsewhere whose foreign key
-- points at them (restrict, no action and cascade alike; set-null keys are left to the database).
CREATE FUNCTION pg_temp.purge(target regclass, cond text, depth int) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
    fk record;
    n  bigint;
BEGIN
    IF depth > 15 THEN
        RAISE EXCEPTION 'reset-shops: dependency chain deeper than 15 at %; nothing was removed', target;
    END IF;
    FOR fk IN
        SELECT con.conrelid::regclass AS child,
               (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
                  FROM unnest(con.conkey) WITH ORDINALITY k(att, ord)
                  JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.att) AS child_cols,
               (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
                  FROM unnest(con.confkey) WITH ORDINALITY k(att, ord)
                  JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.att) AS parent_cols
          FROM pg_constraint con
         WHERE con.contype = 'f' AND con.confrelid = target AND con.conrelid <> target
           AND con.confdeltype IN ('a', 'r', 'c')
         -- A child that also holds a set-null key goes first: deleting a sibling it points at would null that key in
         -- rows about to go anyway, and the nulling can break a unique index (product_variant_combination_uq, when
         -- product_option_value went before product_variant).
         ORDER BY EXISTS (SELECT 1 FROM pg_constraint c2
                           WHERE c2.contype = 'f' AND c2.conrelid = con.conrelid AND c2.confdeltype IN ('n', 'd')) DESC,
                  con.conrelid::regclass::text
    LOOP
        PERFORM pg_temp.purge(fk.child,
            format('(%s) IN (SELECT %s FROM %s WHERE %s)', fk.child_cols, fk.parent_cols, target, cond), depth + 1);
    END LOOP;
    EXECUTE format('DELETE FROM %s WHERE %s', target, cond);
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN
        INSERT INTO purged VALUES (target::text, n) ON CONFLICT (tbl) DO UPDATE SET n = purged.n + EXCLUDED.n;
    END IF;
END
$f$;

DO $$
DECLARE
    r record;
    orders bigint;
BEGIN
    SELECT count(*) INTO orders
      FROM public.shop_fulfillment f JOIN public.shop s ON s.id = f.shop_id
     WHERE NOT s.is_demo;
    IF orders > 0 THEN
        RAISE EXCEPTION 'reset-shops: % shop order(s) still belong to the shops being removed. Nothing was removed. Run `make purge-orders` first.', orders;
    END IF;

    INSERT INTO departing_sub
    SELECT st.cognito_sub FROM public.shop_staff st JOIN public.shop s ON s.id = st.shop_id WHERE NOT s.is_demo;

    RAISE NOTICE 'shops removed:';
    FOR r IN SELECT code, name FROM public.shop WHERE NOT is_demo ORDER BY code LOOP
        RAISE NOTICE '  % - %', r.code, r.name;
    END LOOP;

    -- People first (no key leads from a shop to these), then the shops and everything keyed to them.
    PERFORM pg_temp.purge('public.device_token', 'audience = ''shop'' AND subject_sub IN (SELECT sub FROM departing_sub)', 0);
    PERFORM pg_temp.purge('public.console_tour_state', 'audience = ''shop'' AND subject IN (SELECT sub FROM departing_sub)', 0);
    PERFORM pg_temp.purge('public.notification', 'audience = ''shop'' AND recipient_sub IN (SELECT sub FROM departing_sub)', 0);
    IF to_regclass('public.notification_badge_correction') IS NOT NULL THEN
        PERFORM pg_temp.purge('public.notification_badge_correction',
            'audience = ''shop'' AND recipient_sub IN (SELECT sub FROM departing_sub)', 0);
    END IF;
    PERFORM pg_temp.purge('public.shop', 'NOT is_demo', 0);

    -- An order line is reached through a product, not a fulfilment: the same refusal, after the fact (all rolls back).
    SELECT coalesce(sum(n), 0) INTO orders FROM purged WHERE tbl IN ('order_item', 'order_package_delivery', 'refund_line');
    IF orders > 0 THEN
        RAISE EXCEPTION 'reset-shops: % order row(s) still point at the departing products. Nothing was removed. Run `make purge-orders` first.', orders;
    END IF;

    RAISE NOTICE 'rows removed:';
    FOR r IN SELECT tbl, n FROM purged ORDER BY tbl LOOP
        RAISE NOTICE '  % rows  %', lpad(r.n::text, 7), r.tbl;
    END LOOP;
    RAISE NOTICE 'kept: % shop(s) (the demo shop)', (SELECT count(*) FROM public.shop);
END
$$;

\if :dry_run
ROLLBACK;
\else
COMMIT;
\endif
