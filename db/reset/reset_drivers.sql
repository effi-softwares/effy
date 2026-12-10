-- Delete every driver, vehicle and registered Effy phone, and everything that hangs off them. DEV ONLY, operator-run
-- through `make reset-drivers` (scripts/reset-drivers.sh), which then deletes every login in the driver Cognito pool and
-- the departing review drivers' code grants (129) in the OTP table.
--
-- Goes: every driver and every row keyed to one - found by following the foreign keys, so a table a later migration adds
-- is covered: clearances, duty sessions, PINs, phone sessions, vehicle checks and holdings, review marks and codes and
-- demo sets, scan logs. Every vehicle. Every registered phone (124) is marked removed, not deleted (it then forgets its
-- registration at its next request); its sessions, PIN tries and grants go with the drivers, unused registration codes
-- and the signed-request nonces go too. Also the drivers' push tokens and notifications (those name a person, not a driver
-- row, so no key leads to them).
--
-- Stays: shops, customers, back-office, categories, products, delivery set-up, review access's switch and its log, the
-- review customers' marks, the PIN pepper.
--
-- Refused, nothing removed: while any driver work (a round) is left - run `make purge-orders` first. Deleting here
-- would reach into packages and orders.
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

-- Deletes the rows of `target` matching `cond`, first deleting - recursively - every row elsewhere whose foreign key
-- points at them (restrict, no action and cascade alike; set-null keys are left to the database). The same function
-- as reset_shops.sql.
CREATE FUNCTION pg_temp.purge(target regclass, cond text, depth int) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
    fk record;
    n  bigint;
BEGIN
    IF depth > 15 THEN
        RAISE EXCEPTION 'reset-drivers: dependency chain deeper than 15 at %; nothing was removed', target;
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
    cnt bigint;
    tables text;
BEGIN
    SELECT count(*) INTO cnt FROM public.driver_round;
    IF cnt > 0 THEN
        RAISE EXCEPTION 'reset-drivers: % driver round(s) are left. Nothing was removed. Run `make purge-orders` first.', cnt;
    END IF;

    RAISE NOTICE 'drivers removed:';
    FOR r IN SELECT name, work_email, status FROM public.driver ORDER BY name LOOP
        RAISE NOTICE '  % <%> (%)', r.name, r.work_email, r.status;
    END LOOP;
    RAISE NOTICE 'vehicles removed:';
    FOR r IN SELECT registration_plate, make, model FROM public.vehicle ORDER BY registration_plate LOOP
        RAISE NOTICE '  % - % %', r.registration_plate, r.make, r.model;
    END LOOP;
    RAISE NOTICE 'phones marked removed (kept, so each phone forgets its registration by itself):';
    FOR r IN SELECT name, platform, removed_at FROM public.shared_phone ORDER BY name LOOP
        RAISE NOTICE '  % (%)%', r.name, r.platform, CASE WHEN r.removed_at IS NULL THEN '' ELSE ' - already removed' END;
    END LOOP;

    -- People first (no key leads from a driver row to these).
    PERFORM pg_temp.purge('public.device_token', 'audience = ''driver''', 0);
    PERFORM pg_temp.purge('public.notification', 'audience = ''driver''', 0);
    IF to_regclass('public.notification_badge_correction') IS NOT NULL THEN
        PERFORM pg_temp.purge('public.notification_badge_correction', 'audience = ''driver''', 0);
    END IF;
    -- Then phones, vehicles and drivers with everything keyed to them.
    -- Phones are REMOVED, never deleted: a removed phone is told so at its next request and forgets its registration by
    -- itself; a deleted one is only "unrecognised", which the app never acts on, so it would stay an Effy phone that
    -- nobody can sign in on until the app is reinstalled. Unused registration codes go.
    PERFORM pg_temp.purge('public.phone_registration_code', 'used_at IS NULL', 0);
    UPDATE public.shared_phone
       SET removed_at = now(), removed_reason = 'retired', revision = revision + 1,
           removed_by = (SELECT id FROM admin.staff WHERE status = 'active' AND removed_at IS NULL ORDER BY created_at LIMIT 1)
     WHERE removed_at IS NULL;
    GET DIAGNOSTICS cnt = ROW_COUNT;
    IF cnt > 0 THEN
        INSERT INTO purged VALUES ('shared_phone (marked removed)', cnt);
    END IF;
    PERFORM pg_temp.purge('public.phone_request_nonce', 'true', 0);
    PERFORM pg_temp.purge('public.vehicle', 'true', 0);
    PERFORM pg_temp.purge('public.driver', 'true', 0);

    -- Driver rows that are order history (hand-overs, proofs, holds): the same refusal, after the fact (all rolls back).
    -- Scan logs (label_read) are not on the list: purge-orders leaves them, and with the orders gone they name nothing.
    SELECT coalesce(sum(p.n), 0), string_agg(p.tbl || ' ' || p.n, ', ') INTO cnt, tables FROM purged p
     WHERE p.tbl IN ('package_handover', 'delivery_proof', 'delivery_attempt_failure', 'package_hold',
                     'parcel_return', 'hub_checkin', 'round_package', 'order_package_delivery', 'order', 'order_item');
    IF cnt > 0 THEN
        RAISE EXCEPTION 'reset-drivers: order or package rows still point at the drivers (%). Nothing was removed. Run `make purge-orders` first.', tables;
    END IF;

    RAISE NOTICE 'rows removed:';
    FOR r IN SELECT p.tbl, p.n FROM purged p ORDER BY p.tbl LOOP
        RAISE NOTICE '  % rows  %', lpad(r.n::text, 7), r.tbl;
    END LOOP;
END
$$;

\if :dry_run
ROLLBACK;
\else
COMMIT;
\endif
