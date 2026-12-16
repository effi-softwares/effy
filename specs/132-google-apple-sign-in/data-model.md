# Data Model: Sign In with Google and Apple (132)

One migration, `db/migrations/20261216110000_apple_sign_in.sql`.

## `public.customer_apple_authorization`

| Column | Type | Notes |
|---|---|---|
| `customer_id` | uuid PK → `customer(id)` ON DELETE CASCADE | |
| `apple_sub` | text NOT NULL | Apple's stable user id for Effy's team |
| `refresh_token_ciphertext` | bytea NOT NULL | AES-256-GCM, key in Secrets Manager |
| `created_at` / `updated_at` | timestamptz | replaced on each native sign-in |
| `revoked_at` | timestamptz NULL | stamped by erasure before the row goes |

`REVOKE ALL … FROM effy_shopper`. Added to the erasure scan (122's `erasure.container.test.ts`).

## `public.customer_sign_in_ticket`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `customer_sub` | text NOT NULL | the Cognito user the ticket signs in |
| `digest` | bytea NOT NULL | keyed digest of the ticket; the ticket itself is never stored |
| `expires_at` | timestamptz NOT NULL | now + 60 s |
| `used_at` | timestamptz NULL | single use |

Mirrored into the OTP store the challenge already reads, as 124/129 do (`ticket#customer#<sub>`), if the plan's task finds
the challenge reads only DynamoDB; otherwise read here. Purged after a day (113's housekeeping).

## Cognito (Terraform)

- Customer pool: identity providers `Google` (existing, parked) and `SignInWithApple` (new), each behind its switch;
  attribute mapping `email`, `email_verified`, `given_name`, `family_name`.
- Both app clients: `supported_identity_providers = ["COGNITO", …enabled]`, the hosted domain, code grant + PKCE.
- `pre_sign_up_lambda_arn` set (two-stage apply, as the existing comment describes).
