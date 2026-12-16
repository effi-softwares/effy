# Wiring for the shopper-facing services (`storefront`, `commerce`): where the shopper database role's
# credentials are, and where the payment-provider secrets are. No secret value enters Terraform state: the
# three secrets are operator-created and looked up by name for their ARNs:
#
# /effy/<env>/db/shopper - created by `make db-shopper-role ENV=<env>`
# /effy/<env>/stripe/secret_key - operator-created
# /effy/<env>/stripe/webhook_secret - operator-created
#
# A missing one fails this root's plan. Order:
# make db-up → the migration creates role effy_shopper, with no password
# make db-shopper-role → sets a password, creates /effy/<env>/db/shopper
# make apply → this file can now resolve that secret and publish its ARN

# ── 1. The shopper database role ──────────────────────────────────────────────────────────────────
#
# Shopper services connect as a role with a connection limit rather than as the master user, so a
# burst of shopper traffic is refused at the database instead of taking the connections the shop
# console, the driver app and the back office share (specs/070-retire-core-api/research.md R4).

data "aws_secretsmanager_secret" "db_shopper" {
  name = "/effy/${var.env}/db/shopper"
}

resource "aws_ssm_parameter" "db_shopper_username" {
  name        = "/effy/${var.env}/db/shopper_username"
  description = "The database role shopper-facing edge services (storefront, commerce) connect as. Connection-limited; created by the shopper_role migration."
  type        = "String"
  value       = "effy_shopper"
  tier        = "Standard"
}

resource "aws_ssm_parameter" "db_shopper_secret_arn" {
  name        = "/effy/${var.env}/db/shopper_secret_arn"
  description = "ARN of the Secrets Manager secret holding the shopper role's credentials ({username,password}). Written by make db-shopper-role."
  type        = "String"
  value       = data.aws_secretsmanager_secret.db_shopper.arn
  tier        = "Standard"
}

# ── 2. The payment-provider secrets ───────────────────────────────────────────────────────────────
#
# Looked up by name for their ARNs. They must exist before apply; a missing one fails loudly here.
#
# Three services move money (commerce, orders, shop) and each is granted read on the secret key
# by its own serverless.yml. These lookups are the one place their ARNs are published.

data "aws_secretsmanager_secret" "stripe_secret_key" {
  name = "/effy/${var.env}/stripe/secret_key"
}

data "aws_secretsmanager_secret" "stripe_webhook_secret" {
  name = "/effy/${var.env}/stripe/webhook_secret"
}

resource "aws_ssm_parameter" "stripe_secret_key_arn" {
  name        = "/effy/${var.env}/stripe/secret_key_arn"
  description = "ARN of the payment provider's secret key. The VALUE is never in the parameter store, an environment variable or Terraform state - services fetch it at runtime by this ARN."
  type        = "String"
  value       = data.aws_secretsmanager_secret.stripe_secret_key.arn
  tier        = "Standard"
}

resource "aws_ssm_parameter" "stripe_webhook_secret_arn" {
  name        = "/effy/${var.env}/stripe/webhook_secret_arn"
  description = "ARN of the payment provider's webhook signing secret. Read only by the commerce service, which is the only one that receives provider notifications."
  type        = "String"
  value       = data.aws_secretsmanager_secret.stripe_webhook_secret.arn
  tier        = "Standard"
}

# 130: which provider mode this environment's webhook records disputes from. Dev is test mode; production is live.
resource "aws_ssm_parameter" "stripe_livemode" {
  name        = "/effy/${var.env}/stripe/livemode"
  description = "\"true\" when this environment takes live payments. The commerce webhook ignores a dispute event from the other mode (130 FR-022)."
  type        = "String"
  value       = var.stripe_livemode ? "true" : "false"
  tier        = "Standard"
}
