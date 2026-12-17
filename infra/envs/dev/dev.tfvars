# dev - the only environment applied now (ap-southeast-2, spec 001-infra-foundation).
# Committed on purpose: nothing here is secret.

env        = "dev"
aws_region = "ap-southeast-2"

# Effy's clock for this env. Changing it: README.md, "Switching the time zone".
operating_timezone = "Australia/Melbourne"
# operating_timezone = "Asia/Colombo"

# Fill in the real 12-digit account id before the first plan/apply - the placeholder
# fails validation (and the provider allowed_account_ids guard) loudly on purpose.
aws_account_id = "724289623101"

# ESSENTIALS = the passwordless minimum (research.md D4).
user_pool_tier = "ESSENTIALS"

# The FALLBACK sender, used whenever ses_sender_enabled = false: Cognito's built-in sender - zero
# setup, ~50 emails/day cap, generic AWS from-address (001 research D6).
email_configuration = {
  email_sending_account = "COGNITO_DEFAULT"
}

# --- Domain & DNS (010-domain-dns-foundation) ---

# ⚠ TWO-STAGE. Leave this false for the FIRST apply: it creates the SES identity and its DKIM/SPF/
# DMARC records, but AWS verifies them ASYNCHRONOUSLY - minutes after the apply returns. Cognito
# REJECTS a source_arn whose identity is not yet verified, so switching the pools in the same apply
# fails.
#
# Sequence: apply (false) → `make mail-verify ENV=dev` reports verified → set this true → apply
# again. The second apply switches all four pools to no-reply@dev.effyshopping.com IN PLACE.
#
# ⚠ On that second apply: ABORT if any Cognito pool shows "must be replaced" / "-/+". A replaced
# pool destroys every account in it - the 006 first admin and the 009 shop users included.
#
# ⚠ FLIPPED TO true BY 037 (FR-002/FR-007). Until now the four pools were still on the Cognito
# built-in sender: a generic third-party from-address AND a ~50-messages-per-day-per-pool ceiling on
# sign-up confirmation, password recovery, email-change and both step-up codes. That cap - not the
# SES sandbox, which was lifted before 037 began - was the platform's real onboarding ceiling.
ses_sender_enabled = true

# --- Email delivery (037-platform-email-delivery) ---

# ⚠ OPERATOR-SUPPLIED, and OPERATIONAL - workspace-admin@ rather than hello@. The two are aliases on
# one mailbox, so both land in the same place; hello@ is the CUSTOMER-facing name and alarm mail is
# not customer-facing. Empty is also valid: it creates the topic and every alarm with NO subscriber
# (they still fire and record, they just page nobody), which is honest in a way that pointing at
# whatever address was to hand is not.
#
# ⚠ THIS WAS GOT WRONG ONCE, ON 2026-08-06. An address read out of assistant session context was
# written here, applied, and AWS mailed a live subscription request to a person who had not chosen to
# receive it. Every automated gate passed, because the defect was AUTHORITY, not correctness. See the
# constitution's "Real-World Identifiers" section (v1.12.0). Ask; never infer.
alert_email = "workspace-admin@effyshopping.com"

# ⚠ [] CANCELS SUPPRESSION FOR THIS ENVIRONMENT - deliberately (FR-041).
# The account-level block list is account-wide AND region-wide. Left at the default, one mistyped
# address in dev would permanently block that person in PRODUCTION too. The cost is that dev keeps
# sending to genuinely dead addresses and each attempt counts toward the shared bounce rate; that is
# survivable only because 037 now RECORDS every such failure instead of absorbing it.
#
# ⚠ VERIFY AFTER APPLY - the provider's update path may not send this the way the plan implies:
#   aws sesv2 get-configuration-set --configuration-set-name effy-dev-mail --query 'SuppressionOptions'
#   {"SuppressedReasons": []} → active.   null → INHERITING, and FR-041 is NOT met.
ses_suppressed_reasons = []

# Placeholder dev URLs - inert until an OAuth flow is enabled; the Amplify choice-based
# EMAIL_OTP flow talks to Cognito directly and does not use them (data-model.md E4).
auth_urls = {
  customer = {
    callback_urls = ["http://localhost:3000/callback", "effy-customer://auth/callback"]
    logout_urls   = ["http://localhost:3000/", "effy-customer://signed-out"]
  }
  driver = {
    callback_urls = ["effy-driver://auth/callback"]
    logout_urls   = ["effy-driver://signed-out"]
  }
  # 011: these two were SWAPPED - shop-web runs on :5174 and back-office on :5173. Inert until
  # now (neither pool had an OAuth flow), but 011 turns OAuth on for the first time, so the latent
  # error is corrected before it can become a live one.
  shop = {
    callback_urls = ["http://localhost:5174/auth/callback", "effy-shop://auth/callback"]
    logout_urls   = ["http://localhost:5174/", "effy-shop://signed-out"]
  }
  back_office = {
    callback_urls = ["http://localhost:5173/auth/callback"]
    logout_urls   = ["http://localhost:5173/"]
  }
}

# --- Database (002-dev-database): the cost floor - ≈ US$22/mo, every paid extra OFF ---

db_instance_class    = "db.t4g.micro"
db_allocated_storage = 20
db_storage_type      = "gp3"

# ⚠️ OPEN TO THE INTERNET - a deliberate DEV-ONLY choice (2026-07-12), not an oversight.
# The edge-api Lambdas run OUTSIDE the VPC (see edge-network.tf) so they egress from arbitrary,
# unpinnable AWS IPs and no allowlist can admit them. Rather than pay ~$18/mo in interface
# endpoints to keep them inside the VPC, dev exposes the DB and accepts the risk: the data is
# disposable (backups off; the env was destroyed and rebuilt on 2026-07-12 keeping nothing), and
# the defences are forced TLS (rds.force_ssl=1) + the RDS-managed 32-char master password.
#
# Public Postgres IS scanned and brute-forced continuously - this is a real exposure, accepted
# only because the blast radius is a throwaway dev box.
#
# qa/staging/prod MUST NOT copy this: db_publicly_accessible = false, DB in private subnets, and
# a private path back for the functions. Tracked as debt in infra/envs/README.md.
db_allowed_cidrs = ["0.0.0.0/0"] # DEV ONLY - public Postgres; see the note above

# The conscious opt-in that unlocks 0.0.0.0/0 above (002 FR-006, amended 2026-07-12). Without
# this the module REJECTS the plan - the guard is intact, the exception is just named. Leave this
# false (its default) in every other environment.
db_allow_public_ingress = true

# Dev-only posture (002 research.md D4): public endpoint + strict allowlist + forced TLS
# is the $0 network design; qa/staging/prod must use private placement instead.
db_publicly_accessible = true

# Grow-later levers - all at the floor (see quickstart runbook before flipping):
db_multi_az              = false
db_backup_retention_days = 0 # backups OFF: accepted dev risk, data is disposable
db_deletion_protection   = false
db_performance_insights  = false

# 035 - the sign-in code triggers. Setting this is THE CUTOVER: it attaches the
# triggers AND flips every client to ALLOW_CUSTOM_AUTH. Removing it is the rollback.
custom_auth_lambda_arns = {
  define              = "arn:aws:lambda:ap-southeast-2:724289623101:function:effy-edge-auth-dev-defineAuthChallenge"
  create              = "arn:aws:lambda:ap-southeast-2:724289623101:function:effy-edge-auth-dev-createAuthChallenge"
  verify              = "arn:aws:lambda:ap-southeast-2:724289623101:function:effy-edge-auth-dev-verifyAuthChallenge"
  post_authentication = "arn:aws:lambda:ap-southeast-2:724289623101:function:effy-edge-auth-dev-postAuthentication"
}

# 132 - Google sign-in for customers. Both lines go in TOGETHER: Google without the
# account-linking trigger gives an existing customer a second account on their first Google sign-in.
# The ARN: aws lambda get-function --function-name effy-edge-customer-dev-preSignUp (after SERVICE=customer).
customer_google_enabled         = true
customer_pre_sign_up_lambda_arn = "arn:aws:lambda:ap-southeast-2:724289623101:function:effy-edge-customer-dev-preSignUp"

# 132 - the sign-in pages at auth.dev.effyshopping.com, so Google's consent screen can say "Effy". Add
# https://auth.dev.effyshopping.com/oauth2/idpresponse to the Google client BEFORE applying.
customer_auth_custom_domain = true

# --- Customer storefront CI/CD (042-customer-web-cicd) ---

# ⚠ TWO-STAGE custom-domain cutover (quickstart §2–3).
# Leave false for STAGE A: creates the Amplify app + dev branch, first build serves on the Amplify
# default hostname (…​.amplifyapp.com) - verify there. Then flip to true for STAGE B (cutover):
# attaches dev.effyshopping.com (apex + www) and removes the old apex→gateway alias records in the
# same apply. ⚠ Highest-risk apply; confirm `dig dev.effyshopping.com` + a valid cert afterwards, and
# that the api. subdomain is unchanged.
amplify_domain_enabled = true

# ⚠ Internal console cutover (048, quickstart §2). Stage A (false) built both consoles on their
# …​.amplifyapp.com hostnames successfully; flip to true for STAGE B - attaches shop.dev.effyshopping.com
# and back-office.dev.effyshopping.com (Amplify creates + verifies the Route53 records + us-east-1
# certs; the apply BLOCKS on wait_for_verification). No apex/email cutover - these are fresh subdomains.
# Afterwards confirm each subdomain resolves + serves its own console over a valid cert.
amplify_consoles_domain_enabled = true

# --- Telemetry & push (050-observability-push-foundation) ---
# PostHog PROJECT key - client-embeddable/public-safe (ships in every client build, like the Cognito
# client id + Stripe pk). Terraform writes it to SSM (/effy/dev/telemetry/*) AND injects it into the
# three Amplify web builds, so this ONE place is the source of truth. Mobile reads it from each app's
# git-ignored secrets.properties (a device build cannot read SSM). Region MUST match the host.
posthog_project_key = "phc_spcqvxVGBz2zp3hNaS4ENXXrddGJovCJqgn4i4yGFUeb"
posthog_host        = "https://us.i.posthog.com"
telemetry_enabled   = true
# fcm_project_id - set to your Firebase project ID when wiring backend push (see quickstart §A1).
fcm_project_id = "effy-dev-bbd5a"

# ── 059 shop-web PWA / web push ─────────────────────────────────────────────────────────────────
# ⚠ OPERATOR: fill these in before `make apply ENV=dev`. `terraform plan` refuses while they are
# absent, and that refusal is the feature - see infra/envs/dev/variables.tf for why.
#
# All four are PUBLIC (they identify the Firebase project; they authorise nothing). The secret half
# is the FCM service account, already in Secrets Manager since 050.
#
# Where they come from, in the Firebase console for project `effy-dev-bbd5a`:
#   • Project settings → Your apps → Web app → SDK setup and configuration
#       apiKey            → firebase_api_key
#       appId             → firebase_app_id
#       messagingSenderId → firebase_messaging_sender_id
#     (projectId is NOT repeated here - `fcm_project_id` above already carries it.)
#   • Project settings → Cloud Messaging → Web configuration → Web Push certificates
#       "Key pair" (the PUBLIC key, ~87 chars) → firebase_vapid_public_key
#       ⚠ Generate one if the section is empty. ⚠ Never paste the private key.
#
firebase_api_key             = "AIzaSyBnSIBJ-eJVbX3TZJr81i7MATVjJSxvnak"
firebase_app_id              = "1:156903323347:web:775e1a55ce33ae7a3c4626"
firebase_messaging_sender_id = "156903323347"
firebase_vapid_public_key    = "BFtiWZrQmvX7pUildkzxb3mfRZ5Yl0P6mnaZPDUPW33smtGv_jRXOJ6NCNDeaada9K0c2ZOy5TMVhfw1k6BJfMQ"

# 116 - off until the operator supplies them (asked for, never inferred). Keep or change these on purpose.
# android_app_cert_sha256: the dev build's signing key fingerprint, from `./gradlew :androidApp:signingReport`.
android_app_cert_sha256 = ["A1:1F:EB:BD:2E:36:C2:7B:71:E3:14:72:DF:AD:18:75:1F:F6:99:BC:B9:2E:6A:B4:B1:A8:5C:D1:E9:01:36:CF",
  "55:BC:D6:13:27:4D:23:4A:88:41:70:75:00:39:B9:A0:81:32:63:A2:95:5F:18:B2:F7:6F:74:0A:03:A2:50:D7",]
# apple_team_id: the paid Apple Developer account's team id (docs/observability-apple-blockers.md, "After paying").
apple_team_id = ""

# 130: dev takes test payments only.
stripe_livemode = false
