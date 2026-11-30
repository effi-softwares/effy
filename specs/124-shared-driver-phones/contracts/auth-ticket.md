# Contract: the PIN ticket in the auth worker (research R1)

Applies to the **driver pool only** (`audienceForPool(userPoolId) === "driver"`); every other pool's sign-in is byte-for-
byte today's.

**Ticket item** (035's OTP DynamoDB table): `pk = "pin#<userPoolId>#<sub>"`, `windowStart = 0`,
`digest = SHA-256(ticket)` hex (a 32-byte random ticket needs no key, so the driver service holds no auth secret),
`expiresAt` (epoch s, now + 30, also the TTL attribute), `offered = false`. Written by the driver service (`PutItem`,
overwriting any older ticket for the driver).

**CreateAuthChallenge**, on the first call for a known user of the driver pool: a conditional update `SET offered = true
IF offered = false AND expiresAt > :now`. If it lands → `publicChallengeParameters = { kind: "ticket" }`,
`challengeMetadata = "t1:<exp>:<digest>"`; **no email, no send reserved**. If not, or on any DynamoDB failure → today's
code path (fail to the email code, never open). Later calls in the same session reuse the metadata.

**VerifyAuthChallengeResponse** in ticket mode: constant-time compare of `SHA-256(answer)` with the digest, within 60 s.
**No I/O.** Never throws.

**DefineAuthChallenge**: unchanged; the three-attempt cap applies to tickets too.

**App**: `AuthDriver` gains `signInWithTicket(username, ticket)` (Android Amplify, iOS bridge): `signIn(username,
CUSTOM_AUTH_WITHOUT_SRP)` → expects `CONFIRM_SIGN_IN_WITH_CUSTOM_CHALLENGE` with `kind = "ticket"` → `confirmSignIn(ticket)`.
If the ticket expired before the sign-in reached Cognito (over 30 s), CreateAuthChallenge finds no ticket and takes the
code path, so an email code is sent; the app does not ask for it, shows "Couldn't sign you in. Try again.", and the
driver retries the PIN. ⚠ No test pins the mapping: the
`AuthStepMappingTest` that `AmplifyAuthDriver`'s comment names does not exist in this app. An email sign-in that meets a
leftover ticket re-issues itself once and gets the code.

**Tests**: `auth/src/otp/ticket.test.ts` (modes, expiry, reuse, other pools unaffected, store failure falls back),
`parity.test.ts` extended (no email in ticket mode).
