# Tasks: Sign In with Google and Apple (132)

**Input**: `specs/132-google-apple-sign-in/` - plan.md, spec.md, research.md, data-model.md, contracts/
**Rests on**: constitution v4.7.0 (approved 2026-12-16).

Paths: `EA` = `apis/edge-api`, `CW` = `apps/customer-web`, `CM` = `apps/customer-mobile/shared/src`, `ST` = `packages/shared-types/src`.

## Phase 1: Setup

- [x] T001 Cognito module: `apple` + `apple_private_key` beside `google`; one hosted domain for either; `federation_providers` output (`infra/modules/cognito-user-pool/`)
- [x] T002 Dev root: `customer_apple` variable (null until the paid Apple account), the key from SSM, the mobile client lists the pool's federated providers (`infra/envs/dev/auth-customer.tf`, `variables.tf`)
- [x] T003 [P] Migration `db/migrations/20261216110000_apple_sign_in.sql`: `customer_apple_authorization`
- [x] T004 [P] `ST/sign-in-words.ts` (labels, refusals, `offersGoogle` rule) + fixtures + test; Kotlin twin `CM/commonMain/.../features/auth/domain/SignInWords.kt` pinned to the fixtures

## Phase 2: US1/US2 - Google (P1) 🎯 MVP

- [x] T005 [US1] customer-web: `GoogleButton` starts Google for real when `NEXT_PUBLIC_SIGN_IN_GOOGLE=on`, hidden otherwise; `GOOGLE_UNAVAILABLE` and the "unavailable" handler deleted; Amplify `oauth` config from the hosted domain
- [x] T006 [US1] (built 2026-12-16; config keys `COGNITO_AUTH_DOMAIN`, `GOOGLE_SIGN_IN`, `APPLE_SIGN_IN`; Android `HostedUIRedirectActivity` for `effy-customer://`, iOS `CFBundleURLTypes` + private `ASWebAuthenticationSession`; one retry of the first-link failure) customer app: `AppConfig.googleSignIn` / `appleSignIn` from `secrets.properties`; `AuthDriver.signInWithProvider(provider)` (Amplify web UI, both platforms); the welcome's buttons drawn only when offered (`offersGoogle`: never on iPhone without Apple); "coming soon" removed
- [x] T007 [US2] (website; the app with T006, done) Linking refusal words on both surfaces (the trigger's refusal reaches the callback as an OAuth error)

## Phase 3: US3 - Apple (P1, switched off until the Apple account)

- [x] T008 [US3] `EA/customer/src/sign-in/apple/verify.ts` - Apple identity token (issuer, audience = bundle id, expiry, nonce = SHA-256 of the raw nonce), `email_verified`
- [x] T009 [US3] (built 2026-12-16; no per-source rate limit yet - Apple's signed token is the credential) `EA/customer/src/sign-in/apple/service.ts` - link or create by the ONE linking function (`lib/account-linking.ts`), exchange the code for Apple's refresh token, store it encrypted (`token-store.ts`), issue the 124 ticket for the customer pool; `EA/customer/src/functions/sign-in-apple-v1-post.ts` (public, rate-limited per source; 422s never 401/403); `EA/customer/serverless.yml`
- [x] T010 [US3] auth worker: `create-auth-challenge` offers a ticket to the customer pool too; `verify-auth-challenge` accepts it for the customer pool (`EA/auth/src/functions/`)
- [x] T011 [US3] customer-web Apple button (`signInWithRedirect({ provider: "Apple" })`), behind `NEXT_PUBLIC_SIGN_IN_APPLE`
- [~] T012 [US3] (Android Apple through the web UI is in with T006; the iPhone sheet not started) customer app: Android Apple through the web UI; iPhone native sheet (`iosMain` bridge + `iosApp` Swift `ASAuthorizationController`, entitlement added only when enabled) calling the route, then `CUSTOM_AUTH` with the ticket

## Phase 4: US4 - Leaving (P2)

- [~] T013 [US4] (revocation done; the account-deletion statement and privacy policy wording still to do) Customer erasure revokes Apple (`EA/customer/src/erasure/apple.ts`, a step in the job), the row deleted; the account-deletion statement and the privacy policy name the Google/Apple links

## Phase 5: Polish

- [ ] T014 Store privacy mappings, CLAUDE.md, FEATURE-HISTORY.md; run every touched suite
