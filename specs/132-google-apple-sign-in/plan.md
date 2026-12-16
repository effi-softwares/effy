# Implementation Plan: Sign In with Google and Apple

**Branch**: `dev` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/132-google-apple-sign-in/spec.md`

## Summary

Un-park 011's Google federation (Terraform switch, the existing linking trigger, the website's existing callback) and add
Apple through the same Cognito federation, offered by build-time switches on the website and both apps. The apps use the
system browser sign-in (Custom Tabs / `ASWebAuthenticationSession`), except Apple on the iPhone, which uses Apple's native
sheet: a new public customer route verifies Apple's token, links or creates the account by the same rule, stores Apple's
refresh token encrypted, and issues a single-use ticket the existing custom auth challenge accepts (124's mechanism,
extended to the customer pool). Erasure revokes the stored Apple token. Rests on **constitution v4.7.0** (Principle IV, approved 2026-12-16).

## Technical Context

**Language/Version**: TypeScript 5 (Lambdas, Next.js 16), Kotlin 2.4 / CMP 1.11 + Swift bridge (customer app), Terraform
**Primary Dependencies**: Cognito hosted sign-in, Amplify (web, Android, iOS), `jose` (Apple JWT verify + client secret),
AuthenticationServices (iOS)
**Storage**: PostgreSQL 16 (two tables), Secrets Manager (Apple key, token key)
**Testing**: vitest (route, linking, ticket, erasure), Playwright-free web tests (vitest), Kotlin host tests
**Target Platform**: customer-web, customer app Android + iOS, shared gateway
**Project Type**: web + mobile + service + infra
**Performance Goals**: sign-in in under 30 s end to end (SC-001)
**Constraints**: one account per person; linking only on a provider-verified email; no 401/403 from the Apple route
**Scale/Scope**: 1 route (shared gateway 201 → 202 / 300), 1 migration, auth trigger change, 3 surfaces

## Constitution Check

| Principle | Check | Result |
|---|---|---|
| I Spec-driven | spec → plan → tasks | ✅ |
| II Shared contracts | words and switches' rule in shared-types + Kotlin twin (fixtures) | ✅ |
| III One backend | `customer` (1 public route, shared gateway), `auth` (challenge), no new compute | ✅ |
| **IV Auth isolation** | Customer federated routes: Principle IV names **Google** only, and its ticket exception covers driver PINs only. Linking rule unchanged (verified email, one `sub`) | ✅ **Amended to v4.7.0** (approved by the operator 2026-12-16): Apple is a customer federated route; a single-use platform ticket may complete a native Apple sign-in, under the verified-email linking rule, never for any other pool or route |
| V Design | provider marks are assets (Google's colours under the standing exception; Apple's logo in ink); no "coming soon" | ✅ |
| VI Layered | route → service → repository; Apple client behind a port | ✅ |
| VII Observability | `FederatedSignIn{provider,outcome}`, `AppleTicketIssued`, `AppleRevoke{outcome}`; no email or token in logs | ✅ |
| Real-world identifiers | Google/Apple ids and keys are operator inputs in SSM, required when switched on, no defaults | ✅ |
| Session (084) | web keeps the three server-set cookies; the callback already hands over once | ✅ |
| Account deletion (122) | statement + privacy policy updated; erasure revokes Apple | ✅ |

Gate: **passes** (v4.7.0).

## Project Structure

### Documentation (this feature)

```text
specs/132-google-apple-sign-in/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/http-and-config.md
└── checklists/requirements.md
```

### Source Code

```text
.specify/memory/constitution.md                           # v4.7.0 (after approval)
db/migrations/20261216110000_apple_sign_in.sql

infra/modules/<cognito pool module>/                      # apple provider beside google
infra/envs/dev/auth-customer.tf, variables.tf, dev.tfvars  # switches, mobile client providers, trigger ARN

packages/shared-types/src/sign-in-words.ts (+ fixtures, test)
packages/shared-types/src/account-deletion.ts              # Google/Apple links erased
packages/legal-content/src/documents/privacy-policy/…      # Apple named, new date/version

apis/edge-api/customer/src/lib/account-linking.ts          # one linking function for trigger + route
apis/edge-api/customer/src/sign-in/apple/{verify,service,repository,token-store}.ts
apis/edge-api/customer/src/functions/sign-in-apple-v1-post.ts
apis/edge-api/customer/src/erasure/…                       # revoke Apple step
apis/edge-api/auth/src/functions/{create,verify}-auth-challenge.ts, auth/src/otp/ticket.ts  # customer tickets

apps/customer-web/app/(auth)/_components/GoogleButton.tsx, AppleButton.tsx, auth-actions.ts, sign-in/sign-up pages
apps/customer-mobile/shared/…/features/auth/…              # buttons by AppConfig, web UI sign-in, Apple bridge
apps/customer-mobile/shared/src/iosMain/…                   # ASAuthorization bridge
apps/customer-mobile/iosApp/…                              # Sign in with Apple entitlement (added only when enabled)
docs/store-submission/{app-privacy-mapping,data-safety-mapping}.md
```

**Structure Decision**: existing `customer` and `auth` services; no new stack.

## Phasing

1. **Google** (no amendment): Terraform switch + trigger, web button live, app buttons by switch with the web-UI sign-in,
   iPhone hides Google while Apple is off, words, deletion statement, store mappings.
2. **Apple** (after v4.7.0): Terraform provider, Apple route + ticket + token store, iOS native bridge, web/Android Apple,
   erasure revoke, privacy policy. Built now, switched off until the paid Apple account exists.

## Deploy order

`db-up` → `apply` (Google on) → `customer` → set the trigger ARN → `apply` → `auth` → customer-web → app builds.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
|---|---|---|
| A second sign-in mechanism (ticket) for Apple on the iPhone | Cognito cannot take a natively obtained Apple token; the native sheet is what Apple's review expects | Apple's web page inside the iPhone app works but risks review and is a worse experience |
