# Contracts: Sign In with Google and Apple (132)

## `POST /customer/v1/sign-in/apple` - shared gateway, no authorizer, customer service

Request:
```json
{ "identityToken": "<jwt>", "authorizationCode": "<code>", "rawNonce": "<string>",
  "givenName": "Mia", "familyName": "Ng" }
```
Answers:
- `200 { "username": "<cognito username>", "ticket": "<single-use>" }` - start `CUSTOM_AUTH` for that username; the
  first challenge is `{ kind: "ticket" }`, answered with the ticket (124's mechanism: offered once, 30 s, digest only).
- `404 apple_off` while Apple is switched off in this environment.
- `422 apple_email_unverified` - no email, or Apple did not assert it verified. Words from `sign-in-words.ts`.
- `401`-free by design: a bad token is `422 apple_token_invalid` (the app's HTTP client ends sessions on 401/403).
- `429` per source, like the OTP routes.

Names are kept only on account creation, only when Apple sent them.

## Auth challenge (changed)

`create-auth-challenge` / `verify-auth-challenge` accept `mode: "ticket"` on the **customer** pool as well as the driver
pool; a customer ticket is single-use, 60 s, keyed by sub. No email is sent when a ticket is offered.

## Build switches

| Surface | Name | Values |
|---|---|---|
| Terraform (per env) | `customer_google_enabled`, `customer_apple_enabled`, `customer_apple = { team_id, key_id, services_id }` | bool / required when on |
| customer-web | `NEXT_PUBLIC_SIGN_IN_GOOGLE`, `NEXT_PUBLIC_SIGN_IN_APPLE` | `on` / `off` |
| customer app | `GOOGLE_SIGN_IN`, `APPLE_SIGN_IN` (`secrets.properties`) | `on` / `off` |

`AppConfig.offersGoogle = googleOn && (!isIos || appleOn)`; `AppConfig.offersApple = appleOn`.

## Words - `@effy/shared-types/sign-in-words.ts` (Kotlin twin, fixtures pinned)

| Key | Words |
|---|---|
| `continueWithGoogle` | Continue with Google |
| `continueWithApple` | Continue with Apple |
| `providerUnverified` | That {provider} account's email isn't verified. Sign in with your email instead. |
| `providerUnavailable` | {provider} isn't answering right now. Continue with your email instead. |

Cancelling at the provider shows nothing.
