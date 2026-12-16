# Quickstart: Sign In with Google and Apple (132)

## Operator setup (dev, Google now)

1. Google Cloud console → a project for Effy → OAuth consent screen (External, app name "Effy", support email
   `hello@effyshopping.com`, the privacy policy URL) → OAuth client "Web application", authorised redirect URI
   `https://<customer pool hosted domain>/oauth2/idpresponse` (printed by `make output ENV=dev`).
2. Put the client id and secret in SSM (`/effy/dev/auth/customer/google_client_id`, `…/google_client_secret`).
3. Approve constitution v4.7.0 (Apple as a customer sign-in route; the native Apple ticket).

## Deploy (dev)

1. `make db-up ENV=dev`.
2. `customer_google_enabled = true` in `dev.tfvars` → `make apply ENV=dev` → `make edge-deploy ENV=dev SERVICE=customer` →
   set `customer_pre_sign_up_lambda_arn` → `make apply ENV=dev` again (the linking trigger; never enable Google without it).
3. `SERVICE=auth` (customer tickets), `SERVICE=customer` (Apple route, erasure step).
4. Push customer-web with `NEXT_PUBLIC_SIGN_IN_GOOGLE=on`. Android build with `GOOGLE_SIGN_IN=on`, `APPLE_SIGN_IN=off`.

## Walk (Google, dev)

1. Website: a Google account never used with Effy → joins, name and email filled, lands where it started.
2. Website: an existing email+password customer → Continue with Google on the same email → same orders and points; the
   password still works.
3. Android: both of the above; cancel Google's chooser → back where it was, no message.
4. iPhone build: no Google or Apple button while Apple is off.
5. Delete an account that used Google; after erasure, the same Google account creates a new account.

## Later (Apple, after the paid Apple account)

Team ID, Services ID (`com.effyshopping.customer.web`) with the hosted domain's return URL, a Sign in with Apple key, the
app's capability, the relay email sources (`effyshopping.com`) → SSM → `customer_apple_enabled = true` → apply → builds with
`APPLE_SIGN_IN=on`. Walk: native sheet on iPhone (share and hide email), web and Android via Apple's page, a receipt reaches
a relay address, delete an Apple account and see Effy gone from Settings › Apple ID › Sign in with Apple.
