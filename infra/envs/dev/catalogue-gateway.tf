# The catalogue gateway (124, constitution v4.1.0): a third front door, back-office only. The staff
# gateway reached 258 of its 300 integrations (one per function; not raised by quota) and 119 recorded
# that the next feature adding staff routes must first move `catalog` and `inventory-staff` (45 routes)
# to their own gateway. Still one backend: the same `apis/edge-api/` services attach here; a FOURTH
# gateway needs a constitution amendment.
#
# Exactly one authorizer, the same back-office pool and clients as the staff gateway's: a customer, shop
# or driver token has nothing here that could accept it. What attaches: catalog, inventory-staff
# (docs/api/path-assignment.md). Back-office sends `/catalog/…` and `/inventory/v1/admin/…` here
# (VITE_CATALOGUE_API_URL).

locals {
  catalogue_api_domain = "${var.catalogue_api_subdomain}.${module.dns.zone_name}" # catalogue-api.dev.effyshopping.com
  catalogue_api_url    = "https://${local.catalogue_api_domain}"
}

resource "aws_apigatewayv2_api" "catalogue" {
  name          = "${module.shared.name_prefix}-catalogue"
  protocol_type = "HTTP"
  description   = "Effy catalogue HTTP API - back-office catalogue and stock services only (124)"

  # disable_execute_api_endpoint stays false, as on the shared gateway: the raw URL
  # is the break-glass fallback, published at /effy/<env>/catalogue/api_default_endpoint.

  # only the back-office origins - tighter than the shared gateway's list, which serves every
  # browser surface. A page on the storefront or the shop console has no reason to call a staff
  # route, so it is not given the CORS grant to try. Methods and headers match the shared gateway:
  # the same client library makes the calls.
  cors_configuration {
    allow_origins  = local.back_office_origins
    allow_methods  = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
    allow_headers  = ["Authorization", "Content-Type", "X-Request-ID"]
    expose_headers = ["x-request-id"]
    max_age        = 43200
  }
}

# $default auto-deploy stage → paths carry no stage segment, exactly as on the shared gateway, so a
# service's routes are identical on either.
resource "aws_apigatewayv2_stage" "catalogue_default" {
  api_id      = aws_apigatewayv2_api.catalogue.id
  name        = "$default"
  auto_deploy = true
}

resource "aws_apigatewayv2_authorizer" "catalogue_back_office" {
  api_id           = aws_apigatewayv2_api.catalogue.id
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  name             = "${module.shared.name_prefix}-catalogue-back-office"

  jwt_configuration {
    # The same pool and clients the shared gateway's back-office authorizer named - read from the
    # one map, so the two cannot disagree while both exist.
    issuer   = "https://cognito-idp.${var.aws_region}.amazonaws.com/${local.edge_pools["back-office"].pool_id}"
    audience = concat([local.edge_pools["back-office"].client_id], local.edge_pools["back-office"].extra_client_ids)
  }
}

# ── The platform-owned address ───────────────────────────────────────────────────────────────────
#
# Its own hostname, not a path on the shared one. Several APIs can be mapped to one domain by path,
# but the provider's documentation does not say whether the mapping key is removed before the API
# matches its routes - and every route here begins with its service's name. A design should not rest
# on that. One more label under the zone is covered by the wildcard certificate.
resource "aws_apigatewayv2_domain_name" "catalogue" {
  domain_name = local.catalogue_api_domain

  domain_name_configuration {
    certificate_arn = module.dns.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

# No mapping key → paths pass through untouched (/admin/v1/…, /fleet/v1/…).
resource "aws_apigatewayv2_api_mapping" "catalogue" {
  api_id      = aws_apigatewayv2_api.catalogue.id
  domain_name = aws_apigatewayv2_domain_name.catalogue.id
  stage       = aws_apigatewayv2_stage.catalogue_default.id
}

resource "aws_route53_record" "catalogue_api_a" {
  zone_id = module.dns.zone_id
  name    = local.catalogue_api_domain
  type    = "A"

  alias {
    name                   = aws_apigatewayv2_domain_name.catalogue.domain_name_configuration[0].target_domain_name
    zone_id                = aws_apigatewayv2_domain_name.catalogue.domain_name_configuration[0].hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "catalogue_api_aaaa" {
  zone_id = module.dns.zone_id
  name    = local.catalogue_api_domain
  type    = "AAAA"

  alias {
    name                   = aws_apigatewayv2_domain_name.catalogue.domain_name_configuration[0].target_domain_name
    zone_id                = aws_apigatewayv2_domain_name.catalogue.domain_name_configuration[0].hosted_zone_id
    evaluate_target_health = false
  }
}

# ── App↔infra contract: /effy/<env>/catalogue/… (docs/api/shared-gateway.md) ─────────────────────────
#
# The same four facts the shared gateway publishes under /edge/, under their own prefix. `catalog` and
# `inventory-staff` read the id and the authorizer at deploy time.
resource "aws_ssm_parameter" "catalogue_http_api_id" {
  name  = "/effy/${var.env}/catalogue/http_api_id"
  type  = "String"
  value = aws_apigatewayv2_api.catalogue.id
  tier  = "Standard"
}

resource "aws_ssm_parameter" "catalogue_api_endpoint" {
  name  = "/effy/${var.env}/catalogue/api_endpoint"
  type  = "String"
  value = local.catalogue_api_url
  tier  = "Standard"
}

resource "aws_ssm_parameter" "catalogue_api_default_endpoint" {
  name  = "/effy/${var.env}/catalogue/api_default_endpoint"
  type  = "String"
  value = aws_apigatewayv2_api.catalogue.api_endpoint
  tier  = "Standard"
}

resource "aws_ssm_parameter" "catalogue_authorizer_back_office_id" {
  name  = "/effy/${var.env}/catalogue/authorizer/back-office_id"
  type  = "String"
  value = aws_apigatewayv2_authorizer.catalogue_back_office.id
  tier  = "Standard"
}

# ── "A back-office route is failing" ─────────────────────────────────────────────────────────────
#
# The staff gateway's 5xx alarm (staff-gateway.tf) is keyed to that gateway's id. The moment
# `catalog` or `inventory-staff` is redeployed here, its server errors stop counting there. Without this alarm
# every back-office route would have gone unwatched on the day it moved, with nothing to say so.
# Same threshold, same topic, and no ok_actions for the same reason.
resource "aws_cloudwatch_metric_alarm" "catalogue_api_5xx" {
  alarm_name          = "${module.shared.name_prefix}-catalogue-api-5xx"
  alarm_description   = "Back-office catalogue and stock requests through the catalogue API gateway are failing with server errors (more than 5 in 5 minutes), on any service. Open the gateway's 5xx metric by route, then that function's logs."
  namespace           = "AWS/ApiGateway"
  metric_name         = "5xx"
  dimensions          = { ApiId = aws_apigatewayv2_api.catalogue.id }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

output "catalogue_http_api_id" {
  description = "Catalogue HTTP API id (also in SSM /effy/<env>/catalogue/http_api_id)."
  value       = aws_apigatewayv2_api.catalogue.id
}

output "catalogue_api_endpoint" {
  description = "The catalogue gateway's platform-owned address (also in SSM /effy/<env>/catalogue/api_endpoint)."
  value       = local.catalogue_api_url
}
