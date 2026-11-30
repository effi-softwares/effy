# Tasks: Shared Driver Phones (124)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/](contracts/), [quickstart.md](quickstart.md), design canvas (linked from the spec)

**Tests**: included - the repo's quality gates require unit/container tests and guards for every writer and contract.

**Order**: the three P1 stories depend on each other in one direction - a phone must be registered (US2) before a PIN
can be set on it (US3), and a PIN must exist before PIN sign-in (US1). Phases follow that order; story labels keep the
spec's numbers. The operator runs every Terraform, migration and deploy step (marked OPERATOR).

**Paths**: `EA` = `apis/edge-api`, `BO` = `apps/back-office/src`, `DM` =
`apps/driver-mobile/shared/src/commonMain/kotlin/com/effyshopping/driver/mobile`, `DMA` / `DMI` = the same under
`androidMain` / `iosMain`.

## Phase 1: Setup - Stage A, the catalogue gateway (constitution v4.1.0)

**Goal**: staff gateway below 75% before any new staff route. Ships alone; no feature behaviour.

- [X] T001 Confirm the operator approved constitution v4.1.0; remove "PROPOSED" from the Sync Impact Report in `.specify/memory/constitution.md` and update CLAUDE.md (Platform shape: three gateways; Auth: the driver PIN bullet)
- [X] T002 Write `infra/envs/dev/catalogue-gateway.tf` modelled on `staff-gateway.tf`: HTTP API `<prefix>-catalogue`, `$default` stage, the same back-office JWT authorizer (pool + client ids), domain `catalogue-api.<zone>` with the existing certificate, A/AAAA records, SSM `/effy/<env>/catalogue_http_api_id`, `/catalogue_api_endpoint`, `/catalogue_authorizer_id`; add `catalogue_api_subdomain` to `infra/envs/dev/variables.tf` and `dev.tfvars`
- [X] T003 Attach `EA/catalog/serverless.yml` and `EA/inventory/serverless.staff.yml` to the catalogue gateway (httpApi id + authorizer from the new SSM names); update `EA/shared/src/lib/serverless-stacks.ts` so each stack reports its gateway
- [X] T004 Extend `EA/shared/src/lib/gateway-capacity.contract.test.ts` to count three gateways and fail any past 300; set the staff expectation to ≤ 270
- [X] T005 [P] Back-office routing: in `BO/lib/api` send paths under `/catalog/` and `/inventory/v1/admin/` to `VITE_CATALOGUE_API_URL`; add the variable to `apps/back-office/.env.example`, the Amplify build env in `infra/envs/dev/amplify-consoles.tf`, and a unit test of the routing rule
- [X] T006 [P] Update `docs/api/path-assignment.md` (table + a 124 note with the new counts), `infra/envs/README.md` (the third gateway), and the `Makefile` gateway label for `catalog` / `inventory-staff`
- [ ] T007 OPERATOR: `make apply ENV=dev` → `make edge-deploy SERVICE=catalog ENV=dev` → `SERVICE=inventory-staff` → back-office deploy; walk Catalogue and a shop's stock page; `make gateway-usage ENV=dev` (staff ≈ 213, catalogue ≈ 45)

## Phase 2: Foundational (blocks every story)

- [X] T008 Migration `db/migrations/<ts>_shared_driver_phones.sql` (new file): `shared_phone`, `phone_registration_code`, `driver_pin`, `phone_session`, `phone_pin_attempt`, `phone_request_nonce`, `driver.signed_out_before`, every CHECK/UNIQUE/index in data-model.md; goose up/down/up on local Postgres
- [X] T009 [P] `packages/shared-types/src/shared-phones.ts`: `SHARED_PHONE_WORDS` (contracts/words.md), `pinProblem`, `shortName`, DTO types (`RosterPerson`, `PhoneRow`, `PhoneRecord`, `SessionRow`, `DriverPinState`); `shared-phones.fixtures.json`; `shared-phones.test.ts`; export from `index.ts`
- [X] T010 [P] Add live kinds `phones` (back-office) and `phone` (a driver's own channel) to `packages/shared-types/src/live.ts` with comments; update `live.test.ts`
- [X] T011 [P] `EA/shared/src/phones/signature.ts` - `verifyPhoneRequest(event, tx)` (R2: canonical string, ±120 s, nonce insert, phone lookup, ECDSA P-256 DER verify, `last_seen_at` at most once a minute) + `signature.test.ts` (good, bad signature, stale time, replayed nonce, removed phone → 410, unknown → 401)
- [X] T012 [P] `EA/shared/src/phones/pin.ts` - pepper from Secrets Manager (layer), `hashPin`/`comparePin` (R3), `checkPin` with both limits and their answers (R4), `setPin`, `clearPin`, `unlockPin`; `pin.test.ts` + `pin.container.test.ts`
- [X] T013 `EA/shared/src/phones/sessions.ts` - `startSession`, `endSession`, `endDriverSessions(driverIds, reason)` (sets `signed_out_before`, `AdminUserGlobalSignOut`, announces `phone`), `closeOvernight`; `EA/shared/src/lib/devices.ts` `claimDevice` (R9); container tests
- [X] T014 `EA/shared/src/phones/phones.guard.test.ts` - fails any INSERT/UPDATE/DELETE on the six tables or `driver.signed_out_before` outside `shared/src/phones/`, and any log call in that folder that names `pin`
- [X] T015 Driver guard `EA/driver/src/driver/guard.ts`: refuse a token whose `auth_time` < `driver.signed_out_before` with `401 signed_out`; read `auth_time` from the JWT claims; `driver/src/driver/repository.ts` returns the column; tests in `service.test.ts`
- [X] T016 [P] Terraform `infra/envs/dev/driver-phones.tf`: Secrets Manager secret for the PIN pepper (random, no default printed), SSM `/effy/<env>/driver/pin_pepper_arn`; IAM for `driver` (secret read; `dynamodb:PutItem` on the OTP table) and for `fleet-phones` (secret read; `cognito-idp:AdminUserGlobalSignOut` on the driver pool)
- [X] T017 [P] App platform drivers: `DM/core/platform/PhoneKeyDriver.kt` (expect: create key, public key SPKI, sign, delete) with `DMA/core/platform/PhoneKeyDriver.android.kt` (Keystore EC P-256, StrongBox when present, non-exportable) and `DMI/core/platform/PhoneKeyDriver.ios.kt` (Security framework, Secure Enclave; Keychain fallback per plan Risks)
- [X] T018 [P] `DM/core/phones/SharedPhoneWords.kt` twin of T009 + `SharedPhoneWordsTest` reading `shared-phones.fixtures.json` (pinProblem, shortName, every word key)
- [X] T019 `DM/core/phones/PhoneRegistry.kt` (stored phone id + name, `isRegistered`) and `PhoneSigner.kt` (builds the four headers over method/path/body), wired into the edge HTTP client for phone-signed calls; host tests for the canonical string (shared vector with T011)
- [X] T020 `DM/core/offline/OfflineQueue.kt` + `ProofOutbox.kt`: `PendingAction.ownerSub` (old entries without it belong to the signed-in driver); replay sends only the current owner's; `OfflineQueueTest` covers it

**Checkpoint**: tables, rules, signatures and the guard exist; nothing visible yet.

## Phase 3: User Story 2 - Back-office registers, sees and removes Effy phones (P1)

**Goal**: a phone can be registered, listed, renamed and removed. **Independent test**: quickstart checks 1–3 and 13.

- [X] T021 [US2] `EA/shared/src/phones/registry.ts`: `createCode(name, staff)` (9-char code, HMAC digest, 10 min, `409 phone_name_taken`), `cancelCode`, `codeState`, `registerPhone(code, key, facts)`, `renamePhone` (revision), `removePhone(reason)` → `endDriverSessions(..., "phone_removed")`; container tests incl. a name taken between code and use
- [X] T022 [P] [US2] `EA/shared/src/phones/activity.ts` - the `phone_activity` source over audit + sessions; register it with `activityResponse`; `activity.guard.test.ts` still passes
- [X] T023 [US2] Driver route `POST /driver/v1/phone/register` - `EA/driver/src/functions/driver-phone-register-v1-post.ts` (signed with the new key), entry in `EA/driver/serverless.yml` (no authorizer, recorded as public in path-assignment.md), announce `phones`; handler test
- [X] T024 [US2] New stack `EA/fleet/serverless.phones.yml` (`fleet-phones`, staff gateway) and `EA/fleet/src/phones/` handlers for the 11 routes in contracts/fleet-phones-api.md (roles admin/manager write, csa read; `parseListQuery` for list and sessions; audit; announce `phones`); register in `listStacks()`, the `Makefile` `edge-deploy` map and `EDGE_ALL_SERVICES` (after `fleet`)
- [X] T025 [P] [US2] `EA/fleet/src/phones/*.test.ts` - roles, list filters/sort/paging, rename conflict, remove signs out (mocks Cognito), code states; `change-map.guard.test.ts` and `list-query.guard.test.ts` pass
- [X] T026 [US2] Driver detail: `EA/fleet/src/drivers/repository.ts` + `service.ts` add `pin` and `phoneSession` (contracts/fleet-phones-api.md); suspension/offboarding in the existing status writer calls `endDriverSessions(..., "driver_suspended")`; tests
- [X] T027 [P] [US2] Back-office data layer `BO/features/phones/{repo.ts,queries.ts,model.ts}` + tests; live map entry `phones` → phone list, record, code and driver detail keys in `BO/features/live/routes.ts`
- [X] T028 [US2] `BO/features/phones/PhonesListScreen.tsx` on `@effy/web-kit/data-table` (search, Registered/Removed views, Signed-in filter, stale marker), skeleton from the page's own shape, route `BO/routes/phones.tsx`, nav item Fleet › Phones; `data-tour` keys for PH
- [X] T029 [US2] `BO/features/phones/AddPhoneDialog.tsx` - name step, then QR (render from the `qr` payload) + code + countdown + "Waiting for the phone…" that closes on the `phones` update when the code is used; Cancel this code
- [X] T030 [US2] `BO/features/phones/PhoneRecordScreen.tsx` (route `BO/routes/phones.$phoneId.tsx`): head with Activity/Rename/Remove…, Sign-ins DataTable, Now and Registration panels, `ActivityLogDrawer`, `DetailPageSkeleton`; `RenamePhoneDialog`, `RemovePhoneDialog` (reason, last-reached warning); `data-tour` keys for PR
- [X] T031 [P] [US2] Tours: append PH and PR to `specs/107-backoffice-guided-tours/spec.md` (contracts/words.md), add them to `BO/features/tours/tours.ts` and `codes.ts`, `useTourPage` on both screens; raise the inventory count to 64 in `BO/features/tours/tours.test.ts`
- [X] T032 [P] [US2] Component tests `BO/features/phones/*.test.tsx` (list, add dialog states, record, remove) and the guards `list-screens.guard`, `activity-logs.guard`, `skeletons.guard`
- [X] T033 [US2] App set-up flow `DM/features/phone/setup/`: "Set up as an Effy phone" entry on `features/auth/presentation/SignInScreen.kt`, scan screen on the 090 camera reader (parses `effy-phone:1:<code>`, torch), type-the-code screen, ready screen; `PhoneSetupViewModel` (creates the key, calls register, stores the registry); host tests for the ViewModel

**Checkpoint**: phones register from back-office and appear live in the list; removal works.

## Phase 4: User Story 3 - A driver sets up, changes and resets their PIN (P1)

**Goal**: every driver can have a PIN. **Independent test**: quickstart checks 4 and 12.

- [X] T034 [US3] Driver routes `POST /driver/v1/phone/session` and `POST /driver/v1/phone/session/end` (token + phone-signed) - `EA/driver/src/phone/service.ts`, functions, `serverless.yml`; `needsPin`, `endsAt`, `claimDevice`, go-off-duty through the existing duty writer; tests
- [X] T035 [US3] Driver routes `PUT /driver/v1/pin` and `POST /driver/v1/pin/check` - the 10-minute email-code rule (R7), `pinProblem`, limits, clears a lock; announce `phones`; tests
- [X] T036 [P] [US3] Emails `driver-pin-set`, `driver-pin-changed`, `driver-pin-cleared` in `packages/email-kit/src/templates/` + text versions + render tests; catalogue entries in `EA/shared/src/notifications/catalogue.ts` (category `important`, email only); sent by `pin.ts` through `notify()`
- [X] T037 [US3] Back-office `BO/features/drivers/components/DriverPinPanel.tsx` (state, locked notice, Unlock PIN, Clear PIN… with `ClearPinDialog.tsx`) on `DriverDetailScreen.tsx`; DD tour step 7 + version raise in `tours.ts` and the 107 spec; tests
- [X] T038 [US3] App PIN screens `DM/features/phone/pin/`: shared `PinPad` component (driver kit, 64 px keys, dots, error shake), Choose / Confirm / Too-easy, "Enter your PIN" after an email-code sign-in with "Forgot it? Choose a new one", Change your PIN (current → new → confirm); `ChoosePinViewModel` + tests
- [X] T039 [US3] After any sign-in on a registered phone: `SessionManager` calls session start, routes by `needsPin`, stores the local verifier (T046) once the PIN is known; personal phones unchanged; `SessionManagerTest` cases

**Checkpoint**: email-code sign-in on a registered phone ends with a PIN set; back-office shows and clears it.

## Phase 5: User Story 1 - A driver signs in on a shared phone with their PIN (P1) 🎯 MVP complete here

**Goal**: tap your name, enter your PIN, work. **Independent test**: quickstart checks 6, 10, 11, 15, 16.

- [X] T040 [US1] `EA/shared/src/phones/ticket.ts` - write the DynamoDB ticket (R1, contracts/auth-ticket.md); `EA/shared/src/phones/roster.ts` (R10, `shortName`, 12-recent cap); container tests
- [X] T041 [US1] Auth worker: `EA/auth/src/otp/ticket.ts` (read/consume), ticket mode in `functions/create-auth-challenge.ts` and `functions/verify-auth-challenge.ts` for the driver pool only; `ticket.test.ts`, extended `parity.test.ts` and `triggers.test.ts` (no email in ticket mode; other pools byte-identical; store failure → code path); IAM read/update on the table already held
- [X] T042 [US1] Driver routes `GET /driver/v1/phone/roster` and `POST /driver/v1/phone/sign-in` (phone-signed) - functions, `serverless.yml`, metrics `phone_pin_wrong`, `phone_pin_locked`, `phone_paused`, `phone_ticket_issued`; tests for every answer in contracts/driver-phone-api.md
- [X] T043 [US1] `AuthDriver.signInWithTicket(username, ticket)` in `DM/core/auth/AuthDriver.kt`, `DMA/core/auth/AmplifyAuthDriver.kt`, `DMI/core/auth/IosAuthDriver.kt` and `apps/driver-mobile/iosApp/iosApp/SwiftAuthBridge.swift`; `AuthStepMappingTest` pins the ticket step (and a code challenge in its place → `signIn.failed`) - *as built: that test does not exist in this app and was not added; the rule is in both drivers and `PhoneManagerTest`, the platform mapping itself is unpinned until the walk*
- [X] T044 [US1] App "Who's driving?" `DM/features/phone/roster/` (groups, locked row, paused state, "I'm not listed" → email-code sign-in) and Enter PIN (wrong with tries left, locked, paused countdown, forgot → email code); `RosterViewModel` + `PinSignInViewModel` (sign-in → ticket → Amplify → session start) + tests
- [X] T045 [US1] App start routing in `DM/app/`: registered phone with no session → roster; `410 phone_removed` anywhere → Phone removed screen, registry cleared; analytics `phone_sign_in` (method only)

**Checkpoint (MVP)**: register a phone, set a PIN, sign in by PIN with no email - US1–US3 complete.

## Phase 6: User Story 5 - Nothing passes from one driver to the next (P2)

**Goal**: hand-over is safe. **Independent test**: quickstart checks 8 and 9.

- [X] T046 [P] [US5] `DM/core/platform/PinVerifierStore.kt` (expect) + Android (EncryptedSharedPreferences over a Keystore key) + iOS (Keychain, this-device-only): PBKDF2 verifier per session, wrong-try count, wipe; tests on the common part
- [X] T047 [US5] `DM/core/phones/DriverStores.kt` - one registry of per-driver stores (identity cache, inbox, today/run caches, refused list, verifier) with `clearAll()`; every existing store registers itself; a test fails a store that holds driver data and is not registered - *as built: `AppContainer.clearDriver` + `ScopedTo`, held by `DriverStoresGuardTest`*
- [X] T048 [US5] `DM/core/phones/HandOver.kt` (R8): flush queue + outbox → blocked state with count → unregister push → session end (reason, goOffDuty) → Amplify sign-out → `DriverStores.clearAll()`; "phone removed" path drops with a count; `HandOverUseCaseTest` (offline blocks, refused shown, order of steps, removed path)
- [X] T049 [US5] Hand-over blocked screen `DM/features/phone/handover/` (waiting steps list, Try again, Back to work) and the live kind `phone` in the driver's `LiveClient` collector → re-check roster/session → hand over; analytics `phone_hand_over` (reason)
- [X] T050 [US5] Server backstop: session end deletes the driver's `device_token` row for the phone; a test proves a notification to the previous driver is not sent to the claimed token (`EA/shared/src/lib/devices.test.ts`)

## Phase 7: User Story 4 - Lock while working, end shift when done (P2)

**Goal**: lock and End shift. **Independent test**: quickstart checks 5, 7 and 14.

- [X] T051 [P] [US4] `DM/core/phones/LockPolicy.kt` (10 min in background by monotonic clock, never while on screen, `endsAt` check) with lifecycle hooks in `DMA` (ProcessLifecycleOwner ON_STOP/ON_START) and `DMI` (didEnterBackground/willEnterForeground); `LockPolicyTest`
- [X] T052 [US4] Locked screen `DM/features/phone/locked/` - offline unlock via the verifier, five misses → online `pin/check`, then hand-over with `pin_tries`; "Switch driver" → hand-over; no work, inbox or notification text drawn while locked
- [X] T053 [US4] Account tab on a registered phone `DM/features/account/`: Shared Effy phone row, Lock now (and the top-bar lock on Today), Change your PIN, End shift replacing Sign out; End shift sheet (Go off duty too, unfinished-run warning, "Everything you did has been sent.")
- [X] T054 [US4] Overnight: app ends the session at `endsAt` through the hand-over (`overnight`); scheduled function `phoneSessionsClose` (hourly) in `EA/fleet/serverless.phones.yml` calling `closeOvernight`; container test
- [X] T055 [P] [US4] Purge: `phone_pin_attempt` and `phone_request_nonce` older than a day removed by the notifications purge's housekeeping step (`EA/notifications/src/...purge`); test

## Phase 8: Polish & cross-cutting

- [X] T056 [P] Observability: metrics via the shared helper in `pin.ts`, `ticket.ts`, `registry.ts`; Terraform alarm on `phone_ticket_failed` in `infra/envs/dev/alerts.tf` (or a new `driver-phones` alarms file)
- [X] T057 [P] Driver app guards still pass: `scripts/driver-guard.sh`, `scripts/check-no-refresh-timers.sh` (the paused countdown and `endsAt` timer are UI clocks, not data refreshes - confirm the guard's rule allows them, else use its documented exemption), `scripts/check-driver-delivery-words.sh`
- [X] T058 [P] Docs: `docs/api/path-assignment.md` (7 shared routes incl. 3 public phone-signed, `fleet-phones` row, counts), CLAUDE.md (Auth section: the PIN rule; Current status), FEATURE-HISTORY.md entry for 124 with deploy order and open operator steps
- [X] T059 Run every suite in quickstart "Automated" and fix what fails; record pre-existing failures by name
- [ ] T060 OPERATOR: Stage B in quickstart order (`make apply` → `make db-up` → `auth` → `driver` → `fleet` → `fleet-phones` → back-office → `make dm-apk`), then walk quickstart checks 1–16 on two Android phones; iPhone when a device build is possible

## Dependencies

- Phase 1 (Stage A) before any staff route goes live (T024 deploy). Code for later phases may be written in parallel.
- Phase 2 blocks everything. Inside it: T008 before T011–T015; T009 before T018; T017 before T019.
- US2 (Phase 3) → US3 (Phase 4) → US1 (Phase 5). US5 (Phase 6) needs US1's session; US4 (Phase 7) needs US5's hand-over.
- Back-office tasks (T027–T032, T037) depend only on T024/T026 and can run beside the app tasks.

## Parallel examples

- Phase 2: T009, T010, T011, T012, T016, T017 together (different packages).
- US2: T022, T025, T027, T031, T032 beside T028–T030; the app's T033 beside all back-office work.
- US3: T036 (emails) beside T037 (back-office) beside T038 (app).
- US5/US4: T046 and T051 together.

## Implementation strategy

1. Stage A alone, deployed and walked (no feature change visible).
2. MVP = Phases 2–5: register a phone, set a PIN, sign in by PIN with no email. Deployable to dev for a first walk with
   End shift still the plain sign-out.
3. Then US5 (safe hand-over) and US4 (lock, End shift, overnight) - required before real shared use.
4. Polish and the full quickstart walk.
