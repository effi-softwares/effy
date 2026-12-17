variable "env" {
  description = "Environment name - feeds naming, tags, and the SSM path prefix."
  type        = string

  validation {
    condition     = contains(["dev", "qa", "staging", "prod"], var.env)
    error_message = "env must be one of: dev, qa, staging, prod."
  }
}

variable "aws_region" {
  description = "Region all of this env's resources are placed in. The single relocation knob (FR-019/FR-020)."
  type        = string
}

variable "operating_timezone" {
  description = "Effy's clock: delivery days, windows, cutoffs, \"today\" and printed dates. Changing it: README.md."
  type        = string

  validation {
    condition     = contains(["Australia/Melbourne", "Australia/Sydney", "Asia/Colombo"], var.operating_timezone)
    error_message = "operating_timezone must be Australia/Melbourne, Australia/Sydney or Asia/Colombo."
  }
}

variable "aws_account_id" {
  description = "Target AWS account id (12 digits) - pinned via provider allowed_account_ids (research.md D8)."
  type        = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id))
    error_message = "aws_account_id must be the 12-digit AWS account id - set the real value in this env's .tfvars."
  }
}

variable "user_pool_tier" {
  description = "Cognito feature tier for all four pools. ESSENTIALS is the passwordless minimum; prod may opt up to PLUS via tfvars."
  type        = string
  default     = "ESSENTIALS"
}

variable "email_configuration" {
  description = "OTP email delivery for all four pools. dev: COGNITO_DEFAULT built-in sender. Higher envs switch to SES (DEVELOPER + source_arn) when promoted (research.md D6)."
  type = object({
    email_sending_account  = optional(string, "COGNITO_DEFAULT")
    source_arn             = optional(string)
    from_email_address     = optional(string)
    reply_to_email_address = optional(string)
  })
  default = {}
}

variable "customer_google_enabled" {
  description = <<-EOT
    Google federated sign-in for the CUSTOMER pool. PARKED (false) since 2026-07-14 by operator
    decision.

    false → the customer keeps TWO credential routes: email+password and email OTP. Both are
            pure-SDK and need NO external dependency, so the whole slice can be applied, deployed
            and signed off with nothing outside this repo.
    true  → adds a Cognito hosted domain + the Google identity provider + OAuth on the app client.
            Requires a Google OAuth client (an out-of-code, operator-owned dependency) with its
            id/secret in SSM at /effy/<env>/auth/customer/google_client_{id,secret}.

    ⚠ TURNING THIS ON REQUIRES `customer_pre_sign_up_lambda_arn` IN THE SAME CHANGE. Federation
    without the linking trigger gives a customer who already has an account a SECOND one the first
    time they use Google - and there is NO retroactive merge (AdminLinkProviderForUser requires the
    federated user not to exist yet). The only fix at that point is deleting an account.
  EOT
  type        = bool
  default     = false
}

variable "customer_apple" {
  description = <<-EOT
    132: Sign in with Apple for the CUSTOMER pool (constitution v4.7.0). null until the paid Apple developer account exists.
    Then: the web Services ID, the iPhone app's bundle id, the Team ID and the Sign in with Apple key id. Two secrets are
    created by hand in Secrets Manager first: /effy/<env>/auth/customer/apple_private_key (the .p8) and
    /effy/<env>/auth/customer/apple_token_key (32 random bytes, base64). Like Google, it REQUIRES
    `customer_pre_sign_up_lambda_arn`.
  EOT
  type = object({
    services_id = string
    bundle_id   = string
    team_id     = string
    key_id      = string
  })
  default = null
}

variable "customer_auth_custom_domain" {
  description = <<-EOT
    132: serve the customer pool's hosted sign-in pages at auth.<zone> (auth.dev.effyshopping.com) beside the
    amazoncognito.com prefix domain, and make it the domain the website and app are given. Needed for Google to show
    "Effy" on its consent screen: brand verification accepts only domains Effy owns.
    ⚠ Before applying, add https://auth.<zone>/oauth2/idpresponse to the Google client's redirect URIs; after, rebuild
    the website and the app (COGNITO_AUTH_DOMAIN). The prefix domain stays live, so older builds keep working.
  EOT
  type        = bool
  default     = false

  validation {
    condition     = !var.customer_auth_custom_domain || var.customer_google_enabled || var.customer_apple != null
    error_message = "customer_auth_custom_domain needs a federated provider on (customer_google_enabled or customer_apple) - the hosted pages exist only for federation."
  }
}

variable "customer_pre_sign_up_lambda_arn" {
  description = "ARN of the Cognito pre-sign-up ACCOUNT-LINKING trigger (011, apis/edge-api/customer). Null until `make edge-deploy SERVICE=customer` has run once - the Lambda must EXIST before the pool can reference it, so the first apply leaves it null and a second apply wires it. Without the trigger, Google sign-in silently creates a DUPLICATE account for a customer who already has one, and there is no retroactive merge (FR-011)."
  type        = string
  default     = null

  # 132: a filled-in ARN or nothing - and never Google without it (the duplicate-account case above). Fails the plan,
  # before anything reaches the pool.
  validation {
    condition     = var.customer_pre_sign_up_lambda_arn == null || can(regex("^arn:aws:lambda:[a-z0-9-]+:[0-9]{12}:function:[A-Za-z0-9_-]+$", var.customer_pre_sign_up_lambda_arn))
    error_message = "customer_pre_sign_up_lambda_arn must be the pre-sign-up function's ARN (aws lambda get-function --function-name effy-edge-customer-<env>-preSignUp), or left unset."
  }
  validation {
    condition     = !var.customer_google_enabled || var.customer_pre_sign_up_lambda_arn != null
    error_message = "customer_google_enabled = true needs customer_pre_sign_up_lambda_arn in the same change - without the linking trigger an existing customer gets a second account."
  }
}

variable "custom_auth_lambda_arns" {
  description = <<-EOT
    The four 035 sign-in-code trigger ARNs, shared by ALL FOUR pools.

    ⚠ TWO-STAGE, and the order is load-bearing:
      1. apply with this null  → pools exist, still on Cognito's managed 8-digit EMAIL_OTP
      2. make edge-deploy SERVICE=auth ENV=dev
      3. set this in dev.tfvars from the deployed ARNs
      4. apply again  → the pools switch to the platform's 6-digit code
    Cognito validates a trigger on UpdateUserPool, so a not-yet-deployed ARN fails the apply.

    ⚠ SEED THE HMAC SECRET BEFORE STEP 4 (see infra/envs/dev/otp-store.tf). Without it the triggers
    fail closed and NOBODY on the attached pools can sign in.
  EOT
  type = object({
    define              = string
    create              = string
    verify              = string
    post_authentication = string
  })
  default = null
}

variable "custom_message_lambda_arn" {
  description = <<-EOT
    The 038 CustomMessage trigger ARN, shared by ALL FOUR pools - brands Cognito's own sign-up,
    password-reset, email-verification and MFA messages.

    ⚠ TWO-STAGE, same shape as custom_auth_lambda_arns:
      1. apply with this null  → pools keep Cognito's default (unbranded) messages
      2. make edge-deploy SERVICE=auth ENV=dev   (the function is in the auth service, already there)
      3. set this in dev.tfvars from the deployed `customMessage` ARN
      4. apply again  → the four messages switch to the platform design
    Cognito validates a trigger on UpdateUserPool, so a not-yet-deployed ARN fails the apply. Setting
    it is an IN-PLACE update, but read the plan anyway (035 FR-030): a replaced pool destroys accounts.
  EOT
  type        = string
  default     = null
}

variable "mail_postal_address" {
  description = <<-EOT
    Operator-supplied postal address for the email footer (constitution: Real-World Identifiers).

    ⚠ Optional at runtime for transactional mail (CAN-SPAM-exempt) - empty omits the footer line
    rather than shipping a guessed address. It MUST NOT be a placeholder if given; the validation
    below refuses obvious ones. Lifecycle mail (none in this slice) must enforce presence separately.
  EOT
  type        = string
  default     = ""

  validation {
    # Empty is allowed (absent, not guessed). A NON-empty value must be real, not a placeholder
    # a wrong outward-facing value that silently works is worse than an omitted line, because it
    # reaches real people. This is the constitution's "refuse a placeholder" applied to the one
    # real-world identifier this slice prints on every email.
    condition = var.mail_postal_address == "" || !can(regex(
      "(?i)(placeholder|example|todo|xxx|123 (main|test|fake))", var.mail_postal_address
    ))
    error_message = "mail_postal_address looks like a placeholder. Supply the operator's real address, or leave it empty to omit the footer line."
  }
}

variable "auth_urls" {
  description = "Per-audience app-client callback/logout URLs (dev placeholders for now). Keys: customer, driver, shop, back_office."
  type = map(object({
    callback_urls = list(string)
    logout_urls   = list(string)
  }))
  default = {}
}

# --- Database (002-dev-database) - defaults are the cost floor; each is a grow-later lever ---

variable "db_instance_class" {
  description = "RDS instance size lever."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_storage" {
  description = "Storage GB (grow-only in RDS)."
  type        = number
  default     = 20
}

variable "db_storage_type" {
  description = "gp3 preferred (research.md 002 D2)."
  type        = string
  default     = "gp3"
}

variable "db_allowed_cidrs" {
  description = "Operator /32 allowlist for port 5432. [] = nobody can connect."
  type        = list(string)
  default     = []
}

variable "db_multi_az" {
  description = "Durability lever (~2x instance cost)."
  type        = bool
  default     = false
}

variable "db_backup_retention_days" {
  description = "0 = automated backups OFF (dev accepted risk); promotion sets 7+."
  type        = number
  default     = 0
}

variable "db_deletion_protection" {
  description = "Flip true before an env holds real data."
  type        = bool
  default     = false
}

variable "db_performance_insights" {
  description = "Paid observability lever; false = free floor."
  type        = bool
  default     = false
}

variable "db_publicly_accessible" {
  description = "true is the documented DEV-ONLY allowlisted-public posture (002 research.md D4); qa+ must stay false."
  type        = bool
  default     = false
}

variable "db_allow_public_ingress" {
  description = "DEV-ONLY (002 FR-006, amended 2026-07-12). false = 0.0.0.0/0 in db_allowed_cidrs is REJECTED, so a public database cannot be created by accident. dev sets true because the edge-api Lambdas run outside the VPC and egress from unpinnable AWS IPs. NEVER true where real data lives."
  type        = bool
  default     = false
}

# --- Domain & DNS (010-domain-dns-foundation) ---

variable "root_domain" {
  description = "The platform's registered domain. This env's namespace is <env>.<root_domain>; the parent zone is owned by infra/global/ and looked up by name."
  type        = string
  default     = "effyshopping.com"
}

variable "api_subdomain" {
  description = "Single label for the backend gateway under this env's namespace → edge-api.dev.effyshopping.com. MUST stay one label - the wildcard certificate matches exactly one (010 research R3). (Named `edge-api` rather than `api` from when a second backend had its own name; that backend was retired by 070.)"
  type        = string
  default     = "edge-api"
}

variable "staff_api_subdomain" {
  description = "Single label for the STAFF gateway (back-office only, 075) under this env's namespace → staff-api.dev.effyshopping.com. One label, for the same wildcard-certificate reason as api_subdomain, and never the same label as it."
  type        = string
  default     = "staff-api"

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?$", var.staff_api_subdomain))
    error_message = "staff_api_subdomain must be ONE lowercase DNS label (letters, digits, hyphens) - the wildcard certificate matches exactly one."
  }

  validation {
    condition     = var.staff_api_subdomain != var.api_subdomain
    error_message = "staff_api_subdomain must differ from api_subdomain - they are two gateways on two hostnames."
  }
}

variable "catalogue_api_subdomain" {
  description = "Single label for the CATALOGUE gateway (back-office catalogue and stock, 124) under this env's namespace → catalogue-api.dev.effyshopping.com. One label (the wildcard certificate matches exactly one), never the same as the other two."
  type        = string
  default     = "catalogue-api"

  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?$", var.catalogue_api_subdomain))
    error_message = "catalogue_api_subdomain must be ONE lowercase DNS label (letters, digits, hyphens) - the wildcard certificate matches exactly one."
  }

  validation {
    condition     = var.catalogue_api_subdomain != var.api_subdomain && var.catalogue_api_subdomain != var.staff_api_subdomain
    error_message = "catalogue_api_subdomain must differ from api_subdomain and staff_api_subdomain - three gateways on three hostnames."
  }
}

variable "dmarc_rua" {
  description = "Address receiving this namespace's DMARC aggregate reports (037 FR-017). Without it, monitor mode collects nothing and there is never evidence on which to tighten the policy."
  type        = string
  default     = "mailto:dmarc@effyshopping.com"
}

variable "alert_email" {
  description = <<-EOT
    Address every operator alarm notifies (037 FR-037). OPERATOR-SUPPLIED - empty means the topic is
    created with no subscriber, which is the correct state until someone chooses an address.

    ⚠ AWS sends a confirmation link on first apply, and the subscription notifies NOBODY until a
    human clicks it - while `terraform apply` reports success either way.
  EOT
  type        = string
  default     = ""

  validation {
    condition     = var.alert_email == "" || can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.alert_email))
    error_message = "alert_email must be empty or a single email address."
  }

  # Mechanical enforcement of the Real-World Identifiers rule: the banned address belongs to an assistant
  # session. Scoped to the whole domain, so a sibling address on it is refused too.
  validation {
    condition     = !can(regex("(?i)phantm\\.com$", var.alert_email))
    error_message = "PROHIBITED: no phantm.com address (or any subdomain of it) may be used in this project - constitution v1.12.0, Real-World Identifiers. Approved Effy mailboxes: workspace-admin@effyshopping.com (operational), hello@effyshopping.com (customer-facing). Anything else: ask the operator."
  }
}

variable "ses_suppressed_reasons" {
  description = <<-EOT
    Which outcomes add an address to - and block it from - the ACCOUNT-WIDE suppression list, for
    mail sent through this environment's configuration set (037 FR-041).

    ⚠ [] IN NON-PRODUCTION, and not for convenience: the account-level list is account-wide and
    region-wide, so a mistyped address in dev would otherwise make that real person unreachable in
    PRODUCTION, with no warning and no visible relationship between the two events.

    Production keeps the default ["BOUNCE","COMPLAINT"] - there, suppression is protection.
  EOT
  type        = list(string)
  default     = ["BOUNCE", "COMPLAINT"]
}

variable "ses_sender_enabled" {
  description = "Flip to true ONLY after the SES domain identity reports VERIFIED (`make mail-verify ENV=dev`). Cognito REJECTS a source_arn whose identity is unverified, and verification is asynchronous - it completes minutes after the apply that creates the DKIM records returns. false = the four pools stay on the Cognito built-in sender; true = they send as no-reply@<env>.<root_domain>. This flag is the gate made explicit (010 tasks T028a)."
  type        = bool
  default     = false
}

# ── Customer storefront CI/CD (042-customer-web-cicd) ─────────────────────────────────────────
# the prod-portability knobs: producing effyshopping.com from the production branch
# is these values changed in a prod.tfvars, not a code edit.

variable "amplify_repository_url" {
  description = "HTTPS URL of the Git repo Amplify connects to for the customer storefront. github.com is natively supported by Amplify."
  type        = string
  default     = "https://github.com/effi-softwares/effy"

  # 128: github-oidc.tf reads "owner/repo" from this address to decide which repository may publish documents.
  validation {
    condition     = can(regex("^https://github\\.com/[^/]+/[^/]+$", var.amplify_repository_url))
    error_message = "amplify_repository_url must be https://github.com/<owner>/<repo> - no trailing slash, no .git."
  }
}

variable "amplify_deploy_branch" {
  description = "The branch whose pushes auto-deploy the storefront to THIS environment. dev → the dev integration branch; prod → the production release branch. A variable, never a literal (FR-018)."
  type        = string
  default     = "dev"
}

variable "amplify_build_trigger" {
  description = <<-EOT
    What starts a web build on amplify_deploy_branch, for all three Amplify apps:
      "webhook" - only the apps a push touched are built: Amplify's own push build is off and
                  .github/workflows/amplify-deploy.yml calls each affected app's webhook
                  (scripts/amplify-affected.mjs). Needs the repo secret AMPLIFY_WEBHOOKS_<ENV>
                  (make amplify-hooks ENV=...) - without it NOTHING deploys.
      "push"    - Amplify builds every app on every push (the behaviour before 2026-11-07).
  EOT
  type        = string
  default     = "webhook"
}

variable "stripe_publishable_key_ssm" {
  description = "SSM path holding the (public, browser-safe) Stripe publishable key for this env. Operator-supplied (constitution: Real-World Identifiers). Its presence is required - a missing key fails the plan loudly rather than shipping a guess."
  type        = string
  default     = "/effy/dev/stripe/publishable_key"
}

variable "amplify_domain_enabled" {
  description = <<-EOT
    Two-stage custom-domain cutover (042, quickstart §2–3), same shape as ses_sender_enabled.

    false → STAGE A: the Amplify app + dev branch are created and build on the Amplify default
            hostname (…​.amplifyapp.com). Verify the first build there.
    true  → STAGE B (cutover): attach dev.effyshopping.com (apex + www) and - in the SAME apply -
            remove the old apex alias records that pointed the apex at the edge API gateway (037).
            ⚠ Highest-risk apply; confirm resolution + a valid cert live afterwards.
  EOT
  type        = bool
  default     = false
}

variable "amplify_service_role_arn" {
  description = <<-EOT
    ARN of the Amplify service role (SSR CloudWatch Logs role) for the storefront app.

    ⚠ Leave "" only for the first attempt. Amplify's build orchestrator often CANNOT assume a
    Terraform-created role (build fails at step 0 with "Unable to assume specified IAM Role"). The
    reliable fix: in the Amplify console → the app → App settings → IAM roles, let Amplify create/use
    a new service role, confirm a build passes, then paste that ARN here and re-apply so Terraform
    references the working role instead of creating its own (quickstart §2a).
  EOT
  type        = string
  default     = ""
}

# ── Internal console CI/CD (048-console-web-cicd) ─────────────────────────────────────────────
# two Vite SPA consoles on subdomains of this env's namespace. Prod portability:
# producing shop.effyshopping.com / back-office.effyshopping.com is these values changed in a prod
# .tfvars, not a code edit. The GitHub connection + deploy branch are reused from 042 above.

variable "shop_web_subdomain" {
  description = "Single label the shop console is served under within this env's zone → shop.dev.effyshopping.com. A variable, never a literal (FR-010/FR-020). Also composed into the gateway CORS allowlist."
  type        = string
  default     = "shop"
}

variable "back_office_subdomain" {
  description = "Single label the back-office console is served under within this env's zone → back-office.dev.effyshopping.com. A variable, never a literal (FR-010/FR-020). Also composed into the gateway CORS allowlist."
  type        = string
  default     = "back-office"
}

variable "amplify_consoles_domain_enabled" {
  description = <<-EOT
    Two-stage custom-domain cutover for the two consoles (048, quickstart §1–2), same shape as
    amplify_domain_enabled.

    false → STAGE A: both Amplify apps + the dev branch are created and build on the Amplify default
            hostname (…​.amplifyapp.com). Verify the first builds there.
    true  → STAGE B: attach shop.<zone> and back-office.<zone> (Amplify creates + verifies the Route53
            records + us-east-1 certs). No apex/email cutover - these are fresh subdomains (research D4).
  EOT
  type        = bool
  default     = false
}

# --- Telemetry & push (050-observability-push-foundation) ---

variable "posthog_host" {
  description = "PostHog ingest host for the region matching the platform's jurisdiction (FR-029): https://us.i.posthog.com or https://eu.i.posthog.com. Operator-supplied; empty = clients no-op."
  type        = string
  default     = ""

  validation {
    condition     = var.posthog_host == "" || can(regex("^https://(us|eu)\\.i\\.posthog\\.com$", var.posthog_host))
    error_message = "posthog_host must be empty or one of https://us.i.posthog.com | https://eu.i.posthog.com."
  }
}

variable "posthog_project_id" {
  description = "122 - the PostHog project's numeric id (Project settings), used only to delete an erased customer's analytics. Operator-supplied; empty = analytics deletion is skipped."
  type        = string
  default     = ""

  validation {
    condition     = can(regex("^[0-9]*$", var.posthog_project_id))
    error_message = "posthog_project_id must be empty or the project's numeric id."
  }
}

variable "posthog_project_key" {
  description = "PostHog PROJECT API key (phc_...). Client-embeddable/public-safe, not a secret. Operator-supplied; empty = analytics no-op."
  type        = string
  default     = ""
}

variable "telemetry_enabled" {
  description = "Platform-wide analytics kill switch (FR-026). Scope is analytics ONLY - crash reporting and push are unaffected."
  type        = bool
  default     = true
}

variable "fcm_project_id" {
  description = "Firebase project id the notifications worker targets. Operator-supplied; empty = push send no-ops."
  type        = string
  default     = ""
}

# The shop console's Firebase web app identity, build-inlined. All five are public (the FCM service account
# stays in Secrets Manager) and all are required with no defaults: an empty one gives a console whose
# notification toggle turns on and never rings.
#
# Source: Firebase console → Project settings → Your apps → Web (four), and → Cloud Messaging → Web
# configuration → Web Push certificates (the public half of the VAPID pair).

variable "firebase_api_key" {
  description = "Firebase web app API key (public; identifies the project, authorises nothing). Operator-supplied."
  type        = string

  validation {
    condition     = length(trimspace(var.firebase_api_key)) > 0
    error_message = "firebase_api_key must be supplied - see the Firebase console. An empty value produces a console whose notifications silently never arrive."
  }
}

# there is no `firebase_project_id`, deliberately. 050 already declares `fcm_project_id`, and it
# is the same Firebase project - the console's web app and the worker's service account live in one
# project by definition. A second variable naming the same fact is how the two drift, one gets
# updated and the other does not, and the console ends up talking to a project the worker never
# sends from. The env map below reads `var.fcm_project_id`.

variable "firebase_app_id" {
  description = "Firebase web app id, 1:NNN:web:HEX (public). Operator-supplied."
  type        = string

  validation {
    condition     = length(trimspace(var.firebase_app_id)) > 0
    error_message = "firebase_app_id must be supplied - see the Firebase console."
  }
}

variable "firebase_messaging_sender_id" {
  description = "Firebase Cloud Messaging sender id (public). Operator-supplied."
  type        = string

  validation {
    condition     = length(trimspace(var.firebase_messaging_sender_id)) > 0
    error_message = "firebase_messaging_sender_id must be supplied - see the Firebase console."
  }
}

variable "firebase_vapid_public_key" {
  description = "Web Push certificate PUBLIC key (VAPID, base64url ~87 chars). Public-safe. Operator-supplied."
  type        = string

  validation {
    # Shape-checked, not just presence-checked, because this is the one value whose absence and
    # whose wrongness look identical from the outside: getToken simply never resolves. A vapid
    # public key is a base64url-encoded uncompressed P-256 point - 87 or 88 characters, no padding.
    condition     = can(regex("^[A-Za-z0-9_-]{80,100}$", trimspace(var.firebase_vapid_public_key)))
    error_message = "firebase_vapid_public_key must be the base64url PUBLIC key from Firebase → Cloud Messaging → Web Push certificates (~87 chars, characters A-Z a-z 0-9 _ -). ⚠ Do NOT paste the private key."
  }
}

variable "delivery_override_daily_alarm" {
  description = "081 - alarm when more than this many orders are moved from Effy delivery to courier in one day. Moves are emergencies; a count above this says something is wrong."
  type        = number
  default     = 5

  validation {
    condition     = var.delivery_override_daily_alarm >= 1 && floor(var.delivery_override_daily_alarm) == var.delivery_override_daily_alarm
    error_message = "delivery_override_daily_alarm must be a whole number of at least 1."
  }
}

# ── 116: links that open the customer app, and iPhone urgency ───────────────────────────────────
# Real-world identifiers (constitution): asked for, never inferred - so NO DEFAULT. `<env>.tfvars` must say them on purpose;
# `[]` / `""` mean "off" (links open the website; no time-sensitive pushes). Format checks refuse a placeholder.

variable "android_app_cert_sha256" {
  description = "SHA-256 fingerprints of the key(s) that sign the customer Android app (`./gradlew :androidApp:signingReport`). Published in /.well-known/assetlinks.json so Effy links open the app. [] = links open the website."
  type        = list(string)

  validation {
    condition     = alltrue([for f in var.android_app_cert_sha256 : can(regex("^([0-9A-F]{2}:){31}[0-9A-F]{2}$", f))])
    error_message = "android_app_cert_sha256: each entry is 32 upper-case hex pairs separated by colons (AA:BB:…)."
  }
}

variable "apple_team_id" {
  description = "The Apple Developer team id (10 characters), once the paid account exists. Switches on iPhone universal links (apple-app-site-association) and time-sensitive pushes. \"\" = off."
  type        = string

  validation {
    condition     = var.apple_team_id == "" || can(regex("^[A-Z0-9]{10}$", var.apple_team_id))
    error_message = "apple_team_id: empty, or the 10-character team id from the Apple Developer account."
  }
}

variable "apple_customer_bundle_id" {
  description = "The customer iOS app's bundle id (our own code's identifier). Changes with 050's \"after paying\" steps."
  type        = string
  default     = "com.effyshopping.customer.mobile"
}

variable "stripe_livemode" {
  description = "130: whether this environment takes LIVE payments (production) or test ones (dev). No default: a production root that forgot it must not record test disputes, nor dev live ones."
  type        = bool
}
