output "user_pool_id" {
  description = "Pool id, e.g. ap-southeast-2_ABC123."
  value       = aws_cognito_user_pool.this.id
}

output "user_pool_arn" {
  description = "Pool ARN."
  value       = aws_cognito_user_pool.this.arn
}

output "user_pool_endpoint" {
  description = "Issuer host — per-pool JWT validation pins this in a later backend slice."
  value       = aws_cognito_user_pool.this.endpoint
}

output "app_client_id" {
  description = "The (public) app client id."
  value       = aws_cognito_user_pool_client.this.id
}

output "app_client_ids" {
  description = "Map of client name → id (room for additional clients later)."
  value = {
    (aws_cognito_user_pool_client.this.name) = aws_cognito_user_pool_client.this.id
  }
}

# --- Google federation (011; null on the internal pools) ---------------------------------------

output "auth_domain_fqdn" {
  description = "The hosted-domain host clients use: the custom domain when set (132), else the prefix domain. The storefront's Amplify oauth.domain, the app's COGNITO_AUTH_DOMAIN, and a host the Google OAuth client must authorize (redirect URI: https://<this>/oauth2/idpresponse)."
  value = !local.federated ? null : (
    var.custom_domain != null ? aws_cognito_user_pool_domain.custom[0].domain : local.prefix_domain_fqdn
  )
}

output "auth_prefix_domain_fqdn" {
  description = "132: the prefix domain (<prefix>.auth.<region>.amazoncognito.com), live beside a custom domain. Keep its redirect URI on the Google client while any build still uses it."
  value       = !local.federated ? null : local.prefix_domain_fqdn
}

output "custom_domain_alias_target" {
  description = "132: where the custom domain's Route 53 alias (A) points - Cognito's CloudFront distribution. Null without a custom domain."
  value = length(aws_cognito_user_pool_domain.custom) == 0 ? null : {
    name    = aws_cognito_user_pool_domain.custom[0].cloudfront_distribution
    zone_id = aws_cognito_user_pool_domain.custom[0].cloudfront_distribution_zone_id
  }
}

locals {
  prefix_domain_fqdn = !local.federated ? null : format(
    "%s.auth.%s.amazoncognito.com",
    aws_cognito_user_pool_domain.this[0].domain,
    data.aws_region.current.region,
  )
}

data "aws_region" "current" {}

output "federation_providers" {
  description = "132: the pool's federated identity provider names (Google, SignInWithApple) - for app clients outside this module."
  value       = local.federation_providers
}
