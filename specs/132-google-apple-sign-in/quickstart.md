# Quickstart: Sign In with Google and Apple (132)

## Operator setup (dev, Google now)

1. Google Cloud console → a project for Effy → OAuth consent screen (External, app name "Effy", support email
   `hello@effyshopping.com`, the privacy policy URL) → OAuth client "Web application", authorised redirect URI
   `https://<customer pool hosted domain>/oauth2/idpresponse` (printed by `make output ENV=dev`).
2. Put the client id and secret in SSM (`/effy/dev/auth/customer/google_client_id`, `…/google_client_secret`).
3. Approve constitution v4.7.0 (Apple as a customer sign-in route; the native Apple ticket).

## Deploy (dev)

The hosted domain is predictable before it exists: `effy-dev-customer.auth.ap-southeast-2.amazoncognito.com` (Google's
redirect URI: `https://effy-dev-customer.auth.ap-southeast-2.amazoncognito.com/oauth2/idpresponse`).

1. `make db-up ENV=dev` (132's `customer_apple_authorization`, and any other pending migration).
2. `make apply ENV=dev` with Google still OFF - creates `/effy/dev/auth/customer/apple_sign_in` ("off"), which the customer
   stack reads, and the web client's new `/callback` URLs.
3. `make edge-deploy ENV=dev SERVICE=customer`, then `SERVICE=auth`.
4. In `dev.tfvars`: `customer_google_enabled = true` AND `customer_pre_sign_up_lambda_arn = "<effy-edge-customer-dev-preSignUp
   ARN>"` together → `make apply ENV=dev`. One apply: Google is never on without the linking trigger.
5. customer-web: the apply set `NEXT_PUBLIC_SIGN_IN_GOOGLE=on` and `NEXT_PUBLIC_COGNITO_DOMAIN` on the Amplify app; build it
   again (push, or Redeploy in the Amplify console).
6. The app: `COGNITO_AUTH_DOMAIN=effy-dev-customer.auth.ap-southeast-2.amazoncognito.com` and `GOOGLE_SIGN_IN=on` in
   `apps/customer-mobile/secrets.properties`; build Android. (iPhone shows no Google until Apple is on.)

## Effy's name on Google's consent screen (dev)

Until the brand is verified, Google shows the redirect host ("to continue to effy-dev-customer.auth…amazoncognito.com"),
and it verifies only domains Effy owns. So `customer_auth_custom_domain = true` also serves the sign-in pages at
`auth.dev.effyshopping.com` (certificate in us-east-1, an A alias; the prefix domain stays live for older builds).

1. Google client (Clients › the web client): add redirect URI `https://auth.dev.effyshopping.com/oauth2/idpresponse` and
   JavaScript origin `https://auth.dev.effyshopping.com`. Keep the amazoncognito ones.
2. `make plan ENV=dev` - expect a certificate, its validation record, a Cognito domain, an A record, the SSM domain and the
   website's `NEXT_PUBLIC_COGNITO_DOMAIN` changing. Nothing on the pool is replaced. Then `make apply ENV=dev`.
3. Rebuild the website (Amplify) and the app with `COGNITO_AUTH_DOMAIN=auth.dev.effyshopping.com`.
4. Google Auth Platform: Branding (name, logo, links, authorised domain `effyshopping.com`), Audience → In production,
   then Verification centre → submit the brand. Search Console must show `effyshopping.com` verified by the same account.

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
