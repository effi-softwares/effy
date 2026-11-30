# Implementation Plan: Shared Driver Phones (profile and PIN sign-in on Effy phones)

**Branch**: `124-shared-driver-phones` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md) |
**Design**: [canvas](https://claude.ai/artifact/LbzH1MrFLeu8tXXEFSGbBh)

## Summary

Back-office registers a phone by showing a one-time code; the phone scans it and keeps a hardware key that never leaves
it. On a registered phone the driver app opens on "Who's driving?"; a driver taps their name and enters a six-digit PIN.
The **driver service** checks the phone's signature, the PIN (peppered scrypt) and the limits in Postgres, then writes a
60-second **ticket** that lets the **existing Cognito custom challenge** issue tokens without sending an email. The app
locks itself after 10 minutes away (offline unlock with a local verifier), and every way of handing the phone over runs
one use case that sends the offline queue first, moves push, ends the session and clears the driver's data. Back-office
gets Fleet › Phones (list, add, record, remove) and a PIN panel on the driver page. Because the staff gateway is at 258/300,
**Stage A** first moves `catalog` and `inventory-staff` to a third, catalogue gateway (constitution v4.1.0).

## Technical Context

**Language/Version**: TypeScript 5.9 (Node 22 Lambdas, React 19 back-office), Kotlin 2.4 + Compose Multiplatform 1.11
(driver app; Kotlin/Native `Security` interop on iOS), SQL (PostgreSQL 16), Terraform
**Primary Dependencies**: none new. `node:crypto` (scrypt, ECDSA verify, HMAC), AWS SDK v3 DynamoDB (already in `auth`),
Android Keystore / `androidx.security` EncryptedSharedPreferences (check the app's catalogue; add only if absent), the
app's existing camera reader (090) for the QR code, Amplify (unchanged flow type)
**Storage**: one migration - `shared_phone`, `phone_registration_code`, `driver_pin`, `phone_session`,
`phone_pin_attempt`, `phone_request_nonce`; `driver.signed_out_before`. Tickets in 035's DynamoDB table (data-model.md)
**Testing**: Vitest unit + container (local Postgres), auth trigger unit tests, back-office component tests and guards,
Kotlin host tests (`:shared:allTests`), the gateway-capacity contract test
**Target Platform**: `driver` (shared gateway), new stack `fleet-phones` (staff gateway), `fleet`, `auth` (Cognito
triggers), `catalog` + `inventory-staff` (moved to the catalogue gateway), back-office, driver app (Android + iOS)
**Project Type**: monorepo - serverless backend + web console + KMP mobile app
**Performance Goals**: PIN to Today under 10 s on a shared phone (SC-001): one signed request (scrypt ~60 ms) + two
Cognito round trips; unlock under 3 s offline (SC-002, local PBKDF2 ~200 ms)
**Constraints**: Cognito triggers 5 s and no Postgres; no polling (071 - live kind `phones`/`phone`); staff gateway
must end ≤ 270; one writer per fact; every console list on DataTable + `parseListQuery`; every console page a tour;
skeletons in the page's own shape; no PIN readable anywhere, including logs
**Scale/Scope**: tens of phones, tens of drivers; 7 shared routes, 11 staff routes; 16 app screens, 2 console pages,
1 panel, 4 dialogs

## Constitution Check

*Checked before Phase 0 and again after Phase 1. Constitution **v4.1.0 (proposed by this plan, awaiting the operator's
approval)** - the two amendments below are what make this feature lawful; under 4.0.0 it fails IV and III.*

| Principle | Check | Result |
|---|---|---|
| I. Spec-driven | spec (updated by R7/R5 findings), plan, design canvas; tasks next | Pass |
| II. Shared contracts | words, `pinProblem`, `shortName` in `@effy/shared-types` with a Kotlin twin pinned to fixtures; DTOs in shared-types | Pass |
| III. One backend | `driver` (+7 shared), new stack `fleet-phones` from `fleet`'s source (staff, +11), `auth` triggers; no always-on compute. **Third gateway**: v4.1.0 names the catalogue gateway (R11) | Pass with v4.1.0 |
| IV. Auth isolation | PIN only on registered phones, hardware-bound key, server limits, peppered hash, email code stays the root (R1–R4, R7); tokens still come only from the driver pool via Cognito; no auth proxy; shop/admin untouched | Pass with v4.1.0 |
| V. Design | design canvas in the Effy identity; driver kit components (sheets, no dialogs); console shadcn as-is, one control size; no cards beyond the existing record panels | Pass |
| VI. Layered architecture | handler → service → repository in `driver` and `fleet-phones`; app `ViewModel → UseCase → Repository/Driver`; `PhoneKeyDriver` and `PinVerifierStore` in `core/platform` | Pass |
| VII. Observability | metrics `phone_pin_wrong`, `phone_pin_locked`, `phone_paused`, `phone_ticket_issued`, `phone_ticket_failed`, `phone_registered`, `phone_removed`; PostHog events `phone_sign_in`, `phone_hand_over` (no PIN, no name); alarm on `phone_ticket_failed` | Pass |
| Real-world identifiers | none added; emails go to the driver's own address on file | Pass |
| Quality gates | guards listed under Structure; capacity test updated | Pass |

**Post-design re-check**: unchanged - every route has one service, every table one writer, no new runtime.

## Project Structure

### Documentation (this feature)

```text
specs/124-shared-driver-phones/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/ driver-phone-api.md · fleet-phones-api.md · auth-ticket.md · words.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source code

```text
.specify/memory/constitution.md                     # v4.1.0 (done in this plan, awaiting approval)

infra/envs/dev/
├── catalogue-gateway.tf                            # Stage A: API, stage, back-office JWT authorizer, domain, DNS, SSM
├── driver-phones.tf                                # PIN pepper secret + SSM ARN; driver IAM on the OTP table
└── variables.tf / dev.tfvars                       # catalogue_api_subdomain
apis/edge-api/
├── catalog/serverless.yml, inventory/serverless.staff.yml   # Stage A: attach to the catalogue gateway
├── shared/src/phones/                              # NEW: the one writer + rules
│   ├── signature.ts      verifyPhoneRequest (R2)
│   ├── pin.ts            hash/compare, pinProblem use, limits (R3, R4)
│   ├── registry.ts       codes, register, rename, remove (+ endDriverSessions)
│   ├── sessions.ts       start/end, claimDevice call, overnight close
│   ├── roster.ts         who's driving (R10)
│   ├── ticket.ts         DynamoDB ticket write (R1)
│   ├── activity.ts       phone_activity source (104)
│   └── phones.guard.test.ts
├── shared/src/lib/devices.ts                       # claimDevice (R9)
├── shared/src/lib/serverless-stacks.ts             # lists fleet-phones
├── auth/src/otp/ticket.ts + functions/{create,verify}-auth-challenge.ts   # ticket mode, driver pool only
├── driver/src/phone/ (handlers + service) and src/driver/guard.ts         # 7 routes; signed_out_before check
├── fleet/serverless.phones.yml + fleet/src/phones/                        # NEW stack fleet-phones (11 routes, hourly job)
└── fleet/src/drivers/                              # detail gains pin + phoneSession; suspension calls endDriverSessions
db/migrations/<ts>_shared_driver_phones.sql
packages/shared-types/src/shared-phones.ts (+ .fixtures.json, .test.ts), live.ts (+ "phones", "phone")
packages/email-kit/                                 # driver-pin-set / -changed / -cleared
apps/back-office/src/
├── lib/api (base URL routing for the catalogue gateway, Stage A)
├── features/phones/                                # PhonesListScreen, PhoneRecordScreen, AddPhoneDialog, RemovePhoneDialog, repo, queries, model
├── features/drivers/components/DriverPinPanel.tsx + ClearPinDialog
├── features/tours/tours.ts, codes.ts               # PH, PR, DD v2
└── features/live/routes.ts, nav                    # Fleet › Phones
specs/107-backoffice-guided-tours/spec.md           # PH, PR tours; DD step (contracts/words.md)
apps/driver-mobile/shared/src/
├── commonMain/.../core/phones/                     # PhoneManager, PhoneStore, SharedPhoneWords, HandOver (as built)
├── commonMain/.../core/auth/AuthDriver.kt          # + signInWithTicket
├── commonMain/.../core/offline/OfflineQueue.kt     # PendingAction.ownerSub; replay only for the owner
├── commonMain/.../features/phone/                  # setup, scan, roster, PIN pad, choose/confirm, locked, end shift, hand-over, removed
├── androidMain + iosMain/.../core/platform/        # PhoneKeyDriver (Keystore / Secure Enclave), PinVerifierStore
└── iosApp (Swift auth bridge: ticket sign-in)
Makefile                                            # edge-deploy knows fleet-phones; EDGE_ALL_SERVICES order
```

**Structure Decision**: existing services and one new stack from an existing source, as 119 did with `admin-team`; one
new shared module `@effy/edge-shared/phones` because the driver service, `fleet-phones` and `fleet` (suspension) all
write phone sessions.

## Stages and deploy order

- **Stage A - catalogue gateway** (no feature behaviour): Terraform, redeploy `catalog` and `inventory-staff`, back-office
  base-URL routing, capacity test and path-assignment.md. Shippable alone; must be live before Stage B's staff routes.
- **Stage B - shared phones**: Terraform (pepper, IAM) → migration → `auth` → `driver` → `fleet` → `fleet-phones` →
  back-office → driver app. `auth` before `driver` (quickstart).

## Risks

- **iOS Secure Enclave from Kotlin/Native**: interop is plain C APIs, but untested in this app. Fallback, if it fails on
  a device: a Keychain-stored P-256 key (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`), recorded as a deviation.
- **Amplify iOS bridge**: `signInWithTicket` must be added to the Swift bridge (Amplify Swift is unreachable from
  Kotlin); same calls as the code path with a different answer.
- **Remote sign-out reaches every phone of that driver** (R5) - accepted, in the spec.
- iPhone walk waits on the paid Apple account only for push; sign-in works without it.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| A PIN on an internal audience (constitution IV) | Shared phones; an email code per pickup is the problem the feature solves | Email code only: the operator's stated problem. Biometrics: a shared phone's fingerprints belong to whoever set it up |
| A third gateway (constitution III) | Staff gateway 258/300; +11 routes; 119's recorded rule | Merging routes to fit is forbidden; base-path mapping changes every route key (R11) |
| DynamoDB write from the driver service | The Cognito trigger cannot read Postgres in 5 s | A second app client (one Amplify config), trigger-side PIN check (Postgres), device tracking (R1) |
