# Contract: driver app ↔ `driver` service (shared gateway)

Seven routes. **Phone-signed** = no token; headers `X-Effy-Phone`, `X-Effy-Time`, `X-Effy-Nonce`, `X-Effy-Signature`
(research R2) checked by `verifyPhoneRequest` before anything else. A bad or stale signature, a seen nonce or an unknown
phone answers `412 phone_unrecognised` (one answer for all, so nothing is revealed); a removed phone `410 phone_removed`.
⚠ A PIN or phone refusal is never 401 or 403: the app's HTTP client takes either as the end of the sign-in.
Errors are problem+json (`ProblemType`), `code` as named.

## POST /driver/v1/phone/register - phone-signed with the NEW key

Request `{ code: "K7P4QX2MN", publicKey: "<SPKI base64>", platform: "android"|"ios", model, osVersion, appVersion }`.
The signature is checked against `publicKey` (possession). `X-Effy-Phone` is `new`.

- `201 { phoneId, name }`
- `400 code_invalid` - unknown, used, cancelled or expired (one answer). 44 random bits for ten
  minutes is the limit; nothing counts wrong codes.
- `409 phone_name_taken` - another phone took the name since the code was made.
- Announces `phones` (back-office).

## GET /driver/v1/phone/roster - phone-signed

`200 { phone: { id, name }, pausedUntil: string|null, people: Person[] }`

`Person = { driverId, shortName, initials, line, hasPin, pinLocked, group: "today"|"recent" }` - `today` first by
first round time, then `recent` by last session, at most 12 recent. No email, phone number or address.

## POST /driver/v1/phone/sign-in - phone-signed

Request `{ driverId, pin }`.

- `200 { username, ticket }` - then Amplify `CUSTOM_AUTH_WITHOUT_SRP` with `username`, answer the `kind = "ticket"`
  challenge with `ticket` (contracts/auth-ticket.md). Ticket lives 30 s, offered once.
- `422 pin_wrong { triesLeft }` · `423 pin_locked` · `429 phone_paused { until }` · `409 driver_unavailable` (not
  active, or not offered on this phone) · `409 pin_not_set`.

## POST /driver/v1/phone/session - token AND phone-signed

After any sign-in on a registered phone (PIN or email code). Request `{ appVersion? }` - the server decides
the method (`phone_pin_grant`).

- `201 { sessionId, endsAt, needsPin: "choose"|"enter"|null }` - `choose` when the driver has no PIN, `enter` after an
  email-code sign-in when they have one (research R7), `null` after a PIN sign-in.
- Ends any open session on the phone (`switch_driver`), announces `phones`.

## POST /driver/v1/phone/session/end - token AND phone-signed

Request `{ sessionId, reason: "end_shift"|"switch_driver"|"overnight"|"pin_tries", fcmToken? }`.
`204`. Idempotent. Going off duty is the app's existing duty route. Deletes this driver's push row for the
phone. Announces `phones`.

## PUT /driver/v1/pin - token

Request `{ current?: string, next: string }`.

- Without `current`: allowed only within 10 minutes of an email-code sign-in (token `auth_time` + the session's
  method); otherwise `409 current_pin_required`.
- `204`. `422 pin_too_easy { problem: "repeated"|"sequence"|"phone"|"length" }` (`pinProblem`, shared words).
  `422 pin_wrong { triesLeft }` for a wrong `current` (counts, R4).
- Clears a lock. Emails the driver ("Your Effy PIN was set/changed"). Announces `phones`.

## POST /driver/v1/pin/check - token

Request `{ pin }`. `204` · `422 pin_wrong { triesLeft }` · `423 pin_locked`. Used by "enter your PIN" after an email-code
sign-in and by an online unlock after five offline misses.

## Changes to existing behaviour

- Driver guard: a token whose `auth_time` is before `driver.signed_out_before` → `401 signed_out` (every driver route).
- Live: the driver's own channel accepts the new kind `phone` (this phone was removed, or my session was ended
  remotely); the app re-reads the roster/session and hands over.
