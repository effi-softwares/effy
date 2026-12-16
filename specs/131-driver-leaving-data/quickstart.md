# Quickstart: A Driver's Data When They Leave (131)

## Deploy (operator, dev)

1. `make db-up ENV=dev` - `20261216100000_driver_retention.sql` (back-fills `left_on` for existing leavers).
2. `make apply ENV=dev` - the `DriverErasureFailures` alarm.
3. `make edge-deploy ENV=dev SERVICE=customer` (analytics client moved to the shared library), then `SERVICE=fleet`.
4. Push for back-office. `make legal-docs ENV=dev` (the notice's filled period, new effective date). Driver app build
   (`make dm-apk`; iPhone per `docs/runbooks/mobile-builds.md`).
5. ⚠ Any dev driver offboarded more than 90 days ago is erased by the first daily run.

## Walk (dev)

1. Make a test driver with every field filled; sign in on a phone; set a PIN; offboard them. Profile: "Personal details will
   be erased on <+90 days>", "Work record kept until <+7 years>".
2. **Early**: Erase personal details now → type the name → the fields say "Erased"; the Cognito user is gone; the audit
   log's old values for notes and licence are gone; Hours report totals unchanged.
3. **Hold**: offboard a second driver, place a hold; in a local database set `left_on` 91 days back and run
   `driver-retention-scheduled` → nothing erased; release the hold, run again → erased.
4. **Seven years**: set `left_on` 7 years back on an erased driver and run → "Former driver 1", search for the old name
   finds nothing, their deliveries still count in reports.
5. **Restore refused**: set an erased driver to Active → refused with the sentence.
6. **App**: Account › Privacy and terms › Your account and data shows the periods; offline too.
7. `pnpm --filter @effy/legal-content exec node scripts/check.mjs --release` no longer lists `[DRIVER_RECORD_RETENTION]`.

## Tests

- `fleet`: `retention.container.test.ts` (due rules, each deletion, audit scrub, resume after a failure, holds, the
  7-year stage, restore refused), `retention.guard.test.ts` (the only writer of the audit scrub and `driver_erasure*`).
- `@effy/edge-shared`: analytics deletion moved, customer erasure unchanged.
- `legal-content`: the notice states `DRIVER_RETENTION_SENTENCE`'s periods.
- Driver app: `DriverRetentionWordsTest` (fixtures), the screen in `ScreenInventoryTest`.
- Back-office: driver profile retention block, dialogs, roles.
