# Research: Sign In with Google and Apple (132)

Checked against the code on 2026-12-16.

## R0. What already exists (built in 011, parked)

- **Terraform**: the customer pool module takes `google = { domain_prefix, client_id }` + `google_client_secret`; with it,
  the pool gets a hosted domain, the Google identity provider (with the `email_verified` mapping) and OAuth on the web
  client. Switch: `customer_google_enabled` (false). The mobile client lists `["COGNITO"]` only.
- **Linking trigger**: `customer/src/functions/pre-sign-up.ts` + `lib/account-linking.ts` - on
  `PreSignUp_ExternalProvider`, refuses unless `email_verified === true`, then creates or finds the native user with that
  email and links the federated identity (`AdminLinkProviderForUser`). `pre_sign_up_lambda_arn` is unset (two-stage apply).
- **Website**: `GoogleButton.tsx` (shows "unavailable"), `auth-actions.ts` `startGoogleSignIn`, `callback/CallbackHandler.tsx`
  (Amplify redirect, one retry for the first-link `AliasExistsException`, hands the tokens to `startSessionAction`, merges
  cart and saved items).
- **App**: welcome screen shows "Continue with Google" / "Continue with Apple", both "coming soon"
  (`AuthScreens.kt`, `AuthViewModel.showComingSoon`).
- **Constitution IV** names email + password, email code and **federated (Google)** for customers.

## R1. Two mechanisms

| Surface | Google | Apple |
|---|---|---|
| Website | Cognito hosted sign-in (existing callback) | Cognito hosted sign-in, provider `SignInWithApple` |
| Android app | Cognito hosted sign-in in a Custom Tab (Amplify `signInWithSocialWebUI`) | same, `SignInWithApple` |
| iPhone app | Cognito hosted sign-in in `ASWebAuthenticationSession` (Amplify web UI) | **native** `ASAuthorizationAppleIDProvider` sheet + a platform ticket (R2) |

- **Decision**: one mechanism (Cognito federation, already built) everywhere except Apple on the iPhone, where Apple's
  review and HIG expect the native sheet (spec FR-002).
- **Rationale**: Cognito user pools cannot accept an identity token obtained natively; hosted sign-in reuses the linking
  trigger untouched. Google forbids embedded web views, not system browser sessions, so Custom Tabs /
  `ASWebAuthenticationSession` are allowed.
- **Alternatives**: native Google SDKs on both platforms through the ticket (more SDKs, two token verifiers, no gain for the
  store review); Apple web sign-in on the iPhone (works, but a worse sheet and a review risk).

## R2. Native Apple on the iPhone - a platform ticket

The 124 pattern, applied to the customer pool:

1. The app asks Apple's sheet for `email` and `fullName`, with a nonce (SHA-256 of a random value).
2. It sends `{ identityToken, authorizationCode, rawNonce, givenName?, familyName? }` to
   `POST /customer/v1/sign-in/apple` (customer service, shared gateway, **unauthenticated**, rate-limited per source like
   the OTP routes).
3. The route verifies the token against Apple's keys (issuer `https://appleid.apple.com`, audience = the app's bundle id,
   expiry, nonce hash), requires `email` and `email_verified`, then resolves the account with **the same linking function
   the pre-sign-up trigger uses** (`account-linking.ts`, moved behind one export): existing native user with that verified
   email → link `SignInWithApple:<apple sub>` to it; none → create the native user (email verified, no message) and link.
   The Apple `sub` is the same for the app and the web Services ID in one team, so a later web sign-in lands on the same
   account.
4. It exchanges `authorizationCode` at Apple's token endpoint (client secret = a JWT signed with the Apple key) for a
   **refresh token**, stored encrypted (R4).
5. It writes a single-use ticket (60 s) and answers `{ username }`; the app starts `CUSTOM_AUTH` for that user and the
   challenge offers the ticket once in place of the emailed code (`auth` service, `create`/`verify-auth-challenge`,
   `mode: "ticket"`, now for the customer pool too).
- A closing or barred account follows `/me`'s existing uniform 403 + `GET /customer/v1/closure` (122) - nothing new.
- **Constitution**: Principle IV lists only Google as a federated customer route, and its ticket exception is written for
  driver PINs. **Amendment v4.7.0 (MINOR)**: the customer pool MAY offer Google and Apple; a native Apple sign-in MAY be
  completed with a single-use platform ticket under the same linking rule. Operator approval needed before implementing R2.

## R3. Switches (FR-009–FR-011)

Build-time, like every other client value:
- Terraform: `customer_google_enabled`, `customer_apple_enabled` per env tfvars; each adds its identity provider and lists it
  on **both** app clients (web and mobile). Apple needs `apple = { team_id, key_id, services_id }` + the private key in SSM
  (operator-supplied after the paid account).
- Website: `NEXT_PUBLIC_SIGN_IN_GOOGLE` / `…_APPLE` from SSM in the Amplify build.
- App: `GOOGLE_SIGN_IN` / `APPLE_SIGN_IN` in `secrets.properties` → `AppConfig`; `AppConfig.offersGoogle` is
  `google && (platform != iOS || apple)` - FR-010 written once, tested.
- A switched-off button is not drawn; "coming soon" and `GOOGLE_UNAVAILABLE` are deleted.

## R4. Revoking Apple at erasure (FR-013)

- **Decision**: table `customer_apple_authorization (customer_id PK, apple_sub, refresh_token_ciphertext, created_at)`,
  written by R2's route; the ciphertext is AES-256-GCM under a key held in Secrets Manager (`apple/token_key`, like the 113
  fingerprint key). Customer erasure (113/122's job) gains a step: POST Apple's `/auth/revoke` with the refresh token, then
  delete the row; a failure retries next run, like analytics.
- Web and Android Apple sign-ins go through Cognito, which keeps Apple's tokens itself; they share the iPhone app's Apple
  authorisation (one team, one app group), so revoking the stored token removes "Effy" from the person's Apple ID. A person
  who only ever used Apple on the web has no stored token: recorded as a known limit (Apple's rule is for the app).
- Cognito user deletion removes the Google and Apple links with the user (FR-013's second half needs nothing new).

## R5. Hide My Email

Apple relays mail only from registered sources: the operator registers `effyshopping.com` (and the SES sending address) in
Apple's "Sign in with Apple for Email Communication", with SPF/DKIM already in place (037). Without it, receipts to relay
addresses are dropped. Operator step, per environment's sending domain.

## R6. Words and documents

- `@effy/shared-types/sign-in-words.ts`: button labels, "Use your email instead - Google isn't answering right now.",
  "That Google account's email isn't verified. Sign in with your email instead." (and Apple's), Kotlin twin pinned.
- Privacy policy: Apple added beside Google as an optional sign-in provider (only name, email, verified flag) → a new
  version or date (128). `account-deletion.ts`: "Your Google or Apple sign-in link" under erased.
- Store forms: App Privacy / Data safety mappings gain "Sign in with Apple / Google: email, name - account management".

## R7. Operator inputs (fail loudly when missing)

Google OAuth client per environment (id + secret in SSM, authorised redirect = the pool's hosted domain); Apple: Team ID,
Services ID, key id + private key, the app's Sign in with Apple capability, the relay email sources. Each Terraform variable
is required when its switch is on and has no default.
