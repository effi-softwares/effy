# Research: Shared Driver Phones (124)

Each decision: what was chosen, why, and what was rejected. Code read for this: `apis/edge-api/auth` (035's custom
challenge), `driver/src/driver/guard.ts`, `fleet/src/drivers/cognito.ts`, `shared/src/lib/devices.ts`,
`infra/modules/cognito-user-pool`, `infra/envs/dev/{auth-driver,staff-gateway,otp-store}.tf`, the driver app's
`core/auth`, `core/session`, `core/offline`, `core/push`, and `docs/api/path-assignment.md`.

## R1 - How a PIN becomes Cognito tokens

**Decision**: the PIN is checked by the **driver service** (Postgres), which then lets Cognito finish the sign-in
through the **existing custom challenge** with a one-time **ticket**:

1. The phone calls `POST /driver/v1/phone/sign-in` (no token; signed by the phone's key, R2) with the driver and PIN.
2. The service checks the phone, the driver, both attempt limits and the PIN (R3, R4). On success it writes a
   **ticket** - 32 random bytes, stored only as its SHA-256 digest - to the auth worker's DynamoDB table (035's OTP table,
   `pk = "pin#<poolId>#<cognito sub>"`, `windowStart = 0`, 30 s, `offered = false`) with a hand-signed `PutItem`
   (`lib/sigv4.ts`; no AWS SDK added) and returns the ticket and the username to sign in with - the driver's work email.
3. The app runs today's Amplify `CUSTOM_AUTH_WITHOUT_SRP` sign-in with that username. **CreateAuthChallenge**, on its
   first invocation for the **driver pool only**, **offers** that ticket once (a conditional update): it issues a ticket
   challenge (`publicChallengeParameters.kind = "ticket"`) and **sends no email**; otherwise it behaves exactly as today.
   Offered once, so a ticket nobody used cannot swallow the next email code; the app re-issues one email sign-in if it
   meets one.
4. The app answers with the ticket. **VerifyAuthChallengeResponse** compares digests in constant time, with no I/O (60 s to
   answer). DefineAuthChallenge is unchanged (one correct answer → tokens).

The key uses the sub (`driver.cognito_sub`, `userAttributes.sub` in the trigger), never the username.

**Rationale**: Cognito triggers have 5 s and deliberately no Postgres (auth `serverless.yml`); the PIN, the phone and the
limits live in Postgres. DynamoDB is already on the sign-in path and the triggers already hold its role. The app keeps
one sign-in library and one token store; nothing token-shaped is minted by the platform.

**Rejected**:
- *A second app client for PIN sign-in* (trigger branches on `callerContext.clientId`): Amplify is configured once per
  app run from an in-code string; two clients means two token stores.
- *Client metadata on the first call*: Cognito passes `InitiateAuth` metadata only to pre-sign-up, pre-auth and
  migration triggers, never to CreateAuthChallenge, which is the one that would send the email.
- *PIN check inside the trigger*: needs Postgres inside Cognito's 5 s.
- *Cognito device tracking / remembered devices*: device SRP on top of custom auth, poorly supported by Amplify Swift
  through our bridge, and it still does not hold a PIN.
- *The service minting tokens*: that is an auth proxy (constitution IV).

## R2 - How a phone proves it is a registered Effy phone

**Decision**: at registration the app creates a **P-256 key pair that cannot leave the phone** - Android Keystore
(StrongBox where present), iOS Secure Enclave through the Security framework from Kotlin/Native - and sends the public
key (SPKI, base64). Every phone-signed request carries `X-Effy-Phone: <phoneId>`, `X-Effy-Time: <unix s>`,
`X-Effy-Nonce: <16 random bytes>` and `X-Effy-Signature`: ECDSA-SHA256 over

```
effy-phone-v1\n<METHOD>\n<path>\n<time>\n<nonce>\n<hex sha256 of body>
```

The server (`@effy/edge-shared/phones` `verifyPhoneRequest`) refuses a time more than 120 s away, a nonce it has seen
(`phone_request_nonce`, keyed by the key's digest so a registering phone has one too, purged after a day), an unknown or removed phone, and a bad signature (`node:crypto` `verify`
with `dsaEncoding: "der"`). Signed requests: register (signs with the new key, proving possession), roster, sign-in,
session start, session end.

**Rationale**: the constitution's v4.1.0 condition - a PIN works only on a registered phone - must hold even if a PIN
leaks; a key the hardware will not export is the standard way to bind a credential to a device. Security is reachable
from Kotlin/Native (unlike Amplify Swift), so no Swift bridge is added.

**Rejected**: a random secret in app storage (copyable from a rooted phone or a backup); device ids or Play Integrity /
App Attest alone (they identify an app install or a genuine app, not a registration Effy made, and App Attest needs the
paid Apple account, which is not set up).

## R3 - Storing a PIN

**Decision**: `scrypt(HMAC-SHA256(pepper, pin), salt, N=2^15, r=8, p=1, 32 bytes)`, a fresh 16-byte salt per PIN, the
pepper a Secrets Manager secret holding `{"key": "…"}` seeded by the operator (`/effy/<env>/driver/pin_pepper_arn`, read through the Parameters-and-Secrets layer as the
OTP key is). Compare with `timingSafeEqual`. Only `@effy/edge-shared/phones` `pin.ts` hashes or compares.

**Rationale**: a six-digit PIN has a million values; without a secret kept outside the database a stolen table is
cracked in seconds whatever the hash. The pepper makes a database copy alone useless; scrypt slows the rest.

## R4 - Attempt limits

**Decision**, all in Postgres, all in `pin.ts`:
- **Per driver**: `driver_pin.failed_count` counts wrong PINs in a row from any phone; the fifth sets `locked_at`. A
  correct PIN resets it. Unlock (staff) or a new PIN after an email-code sign-in clears it.
- **Per phone**: `phone_pin_attempt` rows (wrong only); 10 in the last 15 minutes → the phone's PIN sign-in is paused
  until the oldest of them is 15 minutes old (the roster answer says until when).
- A refused PIN answers `422 pin_wrong {triesLeft}` (never 401 or 403: the app's HTTP client ends a sign-in on those); locked `423 pin_locked`; paused `429 phone_paused {until}`. A wrong
  PIN for a locked or unknown driver is counted against the phone the same way, so the answers reveal nothing more.

## R5 - Ending sessions, including from back-office

Cognito access tokens cannot be revoked, and the driver pool's last 60 minutes.

**Decision**:
- **End shift / switch driver / overnight** (the phone co-operates): the app ends the session (`POST
  /driver/v1/phone/session/end` with the reason), removes its push registration, then Amplify's local sign-out, which
  revokes this phone's refresh token. Nothing else of the driver's is touched.
- **A phone removed, a driver suspended or offboarded** (the phone may not co-operate): the writer sets
  `driver.signed_out_before = now()` for every driver signed in on it, calls `AdminUserGlobalSignOut`, and announces
  the live kind `phone` on each driver's channel. The driver **guard** refuses a token whose `auth_time` is earlier than
  `signed_out_before` (`401 signed_out`), so the stolen phone's next request fails at once, and the app's re-read on the
  `phone` update reaches the sign-in screen within the minute (SC-005).
- **Trade-off** (spec edge case updated): the remote path signs that driver out of every phone, because Cognito has no
  per-device revocation we can address. Drivers use one phone at a time; this only happens on removal or suspension.

**Rejected**: a session claim added by a pre-token-generation trigger (custom claims are not carried across refreshes,
and the refresh call carries no client data to re-derive it); a header naming the session (a thief strips it).

## R6 - Overnight end and the lock

- **Overnight**: session start answers `endsAt` = the next 03:00 on Effy's clock (`OPERATING_TZ`). The app compares
  against the device's clock on every return to the foreground and on a timer while open, and runs the hand-over (R8)
  with reason `overnight`. An hourly function (`phoneSessionsClose`, in `fleet-phones`) closes records still open
  past `endsAt`, so back-office never shows a ghost, and purges the nonces, attempts and grants (R4).
- **Lock**: the app records a monotonic time when it goes to the background (Android `ON_STOP`, which a screen-off also
  causes; iOS `didEnterBackground`) and locks on return if 10 minutes have passed. It never locks while on screen.
- **Offline unlock**: after any sign-in on a registered phone the app knows the PIN (just typed, R7), and keeps a
  **local verifier** for that session only - Android: an HMAC made with a Keystore key that cannot leave the phone; iOS:
  PBKDF2-HMAC-SHA256, 210 000 iterations, random salt, in the Keychain (this device only). Five wrong
  unlocks stop offline unlocking; the next try is checked by the server (`POST /driver/v1/pin/check`, which counts
  against R4). Wiped at sign-out.

## R7 - Email-code sign-in on a registered phone

**Decision**: after an email-code sign-in on a registered phone, a driver with no PIN must choose one (`PUT
/driver/v1/pin` without the current PIN, allowed only within 10 minutes of an email-code sign-in: the token's `auth_time`,
and NO `phone_pin_grant` near it - every PIN sign-in the server grants is recorded there, so the app cannot say how it
signed in and a later sign-in cannot hide it); a driver with a PIN enters it once (`POST /driver/v1/pin/check`) or
chooses a new one. Either way the app holds the PIN for the local verifier. **Spec updated** (Story 3 scenario 3,
FR-012): the earlier "offered a new PIN, may skip" left offline unlock with nothing to compare against.

## R8 - Hand-over on the phone

**Decision**: one use case, `HandOver` (`core/phones/HandOver.kt`), the only path to sign out on a registered phone (End shift, Switch
driver, overnight, five wrong unlocks, phone removed):
1. Send the offline queue and the proof outbox, in order. Each `PendingAction` and `PendingProof` gains `owner`; replay sends an action
   only while its owner is signed in, so another driver's token can never carry it.
2. Anything left that cannot be sent → stop and show "N steps are waiting to be sent" (except "phone removed": the
   server would refuse them anyway; they are dropped with a count in the telemetry event).
3. End the shift, when End shift is what was asked: refused with packages held (shown, then the driver's choice), and no sign-out if
   it fails. Then unregister the push token, `POST …/session/end`, Amplify sign-out.
4. Clear every per-driver store in one place (`AppContainer.clearDriver`, held by `DriverStoresGuardTest`), and the
   screens' ViewModels with them (`ScopedTo`: they were kept under fixed names, so the next driver met the last one's
   Today). Device settings (appearance, the phone's key and id) stay.
On a personal phone `HandOver.endShiftHere` runs 1-3 without the sign-out; signing out itself is unchanged.

## R9 - Push follows the driver

**Decision**: nothing new at session start - `registerDevice` already re-points a phone's unique `fcm_token` to whoever
registers it. Session end deletes the ending driver's row as a backstop for a failed unregister. Lock-screen privacy (FR-034) needs
nothing new: every driver notification is already written for a public lock screen (`notifications/catalogue.ts`).

## R10 - "Who's driving?"

**Decision**: `GET /driver/v1/phone/roster` (phone-signed) answers the phone's name and state, any pause, and up to 12
recent drivers plus everyone with work today: `status = 'active'` drivers with a non-cancelled `driver_round` whose
`deadline_at` falls today on Effy's clock, and drivers with a session on this phone in the last 30 days. Each person:
`id`, short name (first word + last word's initial; full name when two collide), initials, `hasPin`, `pinLocked`, and a
line (`Collection run · 08:30` / `Here yesterday`). No email, phone or address. A removed phone answers `410
phone_removed`.

## R11 - The third gateway (constitution v4.1.0)

The staff gateway holds 258/300 (86%); this feature adds 11 staff routes, and 119 recorded that the next staff-routes
feature must first amend for a third gateway (112's plan: move `catalog` and `inventory-staff`, 45 routes).

**Decision**: **Stage A** of this feature: a **catalogue gateway** at `catalogue-api.<zone>` - same back-office JWT
authorizer, own domain, certificate reuse, SSM `/effy/<env>/catalogue_http_api_id` / `_endpoint` - and `catalog` and
`inventory-staff` redeploy onto it. Back-office's API client gains one routing rule: paths under `/catalog/` and
`/inventory/v1/admin/` go to the catalogue base URL (`VITE_CATALOGUE_API_URL`). Staff 258 → 213 + 11 = **224/300
(75%)**; catalogue 45/300.

**Rejected**: mapping both APIs onto `staff-api.<zone>` by base path (the mapping strips the prefix, so every route key
and every handler reading `rawPath` would change); merging routes to fit (forbidden by path-assignment.md).

## R12 - Where the code goes

- `driver` (shared): seven new routes (R1, R2, R6, R7, R10). Shared gateway 199/300 as built.
- **New stack `fleet-phones`** (staff), from the `fleet` source (`fleet/serverless.phones.yml`), like `admin-team`:
  `fleet` is near CloudFormation's 500-resource limit at 61 functions.
- `@effy/edge-shared/phones`: the one writer of phones, sessions and PINs; the signature check; the roster query.
- `auth`: CreateAuthChallenge and VerifyAuthChallengeResponse learn the ticket (driver pool only).
- Words: `packages/shared-types/src/shared-phones.ts` (Kotlin twin `SharedPhoneWords.kt`, pinned to
  `shared-phones.fixtures.json`), including `pinProblem`.
