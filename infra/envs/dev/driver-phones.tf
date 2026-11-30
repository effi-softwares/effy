# Shared driver phones (124, constitution v4.1.0).

# The pepper that keys a driver's PIN hash. A six-digit PIN has a million values: without a secret kept outside the
# database, a copied table is cracked in seconds whatever the hash.
#
# Terraform creates the shell and never the value, for the same reason as otp-store.tf. The operator seeds it once per
# environment, BEFORE the driver service is deployed:
#
#   aws secretsmanager put-secret-value --profile ef --region ap-southeast-2 \
#     --secret-id effy-dev-driver-pin-pepper \
#     --secret-string "{\"key\":\"$(openssl rand -hex 32)\"}"
#
# ⚠ Never change it afterwards: every PIN would stop matching, and each driver would choose a new one after an email
# code. Until it is seeded nobody can set or use a PIN (the driver service answers 503); the email code still works.
resource "aws_secretsmanager_secret" "driver_pin_pepper" {
  name        = "${module.shared.name_prefix}-driver-pin-pepper"
  description = "124 - keys the hash of a driver's PIN for Effy phones. Seeded by the operator, never by Terraform. Read only by the driver service."

  # Dev convenience only: lets `make destroy ENV=dev` actually reclaim the name.
  recovery_window_in_days = 0
}

resource "aws_ssm_parameter" "driver_pin_pepper_arn" {
  name  = "/effy/${var.env}/driver/pin_pepper_arn"
  type  = "String"
  value = aws_secretsmanager_secret.driver_pin_pepper.arn
  tier  = "Standard"
}

# A PIN that was right, whose ticket Cognito then refused. Drivers cannot sign in by PIN and nothing else says so: the
# PIN service saw a success. No `ok_actions` (they would double the mail).
resource "aws_cloudwatch_metric_alarm" "pin_ticket_failed" {
  alarm_name          = "${module.shared.name_prefix}-pin-ticket-failed"
  alarm_description   = "124 - drivers' PIN sign-ins are being refused after the PIN was accepted (more than 3 in 15 minutes). The email code still works. Look at the auth service's verify-auth-challenge logs, and that `auth` was deployed with or before `driver`."
  namespace           = "Effy/Auth"
  metric_name         = "pin_ticket_failed"
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  threshold           = 3
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
