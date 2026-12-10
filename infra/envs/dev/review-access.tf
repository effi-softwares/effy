# 129 - store reviewer access. The fleet-review stack's IAM is in its serverless.review.yml (from the SSM parameters
# auth, the database and Stripe already publish); here are only the three alarms the plan names.

resource "aws_cloudwatch_metric_alarm" "review_code_limited" {
  alarm_name          = "${module.shared.name_prefix}-review-code-limited"
  alarm_description   = "129 - a review driver's code hit its try limit (6 an hour or 24 a day). Someone may be guessing it, or a store reviewer is locked out. Look at Settings › Review access › Code sign-ins; replace the code if in doubt."
  namespace           = "Effy/Auth"
  metric_name         = "review_code_limited"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "review_code_failed" {
  alarm_name          = "${module.shared.name_prefix}-review-code-failed"
  alarm_description   = "129 - ten or more wrong review driver codes in an hour. A reviewer may have an old code, or someone is guessing. Check the store forms hold the current code; replace it if in doubt."
  namespace           = "Effy/Auth"
  metric_name         = "review_code_failed"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 10
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "review_upkeep_failed" {
  alarm_name          = "${module.shared.name_prefix}-review-upkeep-failed"
  alarm_description   = "129 - a step of the review upkeep failed (grants, demo work, cancelling review orders, top-up or history). A store reviewer may find no demo work or a stale grant. Look at the fleet-review reviewUpkeep logs; it retries every five minutes."
  namespace           = "Effy/Fleet"
  metric_name         = "review_upkeep_failed"
  statistic           = "Sum"
  period              = 900
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

# Review access ends by itself on its end date (at most 30 days ahead). A store may re-check a live app at any time, and
# Google rejects or removes an app whose review sign-in stops working, so the operator is told a week before. The upkeep
# reports the days left every pass while access is on; nothing is reported while it is off (not breaching).
resource "aws_cloudwatch_metric_alarm" "review_access_ending" {
  alarm_name          = "${module.shared.name_prefix}-review-access-ending"
  alarm_description   = "129 - review access ends within 7 days. Store reviewers (and a store re-checking a live app) will be refused after that. Extend it: make review-ready ENV=<env> UNTIL=<yyyy-mm-dd>, or back-office › Settings › Review access › Change end date. Ignore if no review is expected."
  namespace           = "Effy/Fleet"
  metric_name         = "review_access_days_left"
  statistic           = "Minimum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 7
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
