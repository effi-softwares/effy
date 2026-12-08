# ── 128: GitHub Actions publishes dev's documents ───────────────────────────────────────────────────────────
#
# In dev, a push to the deploy branch that touches packages/legal-content runs .github/workflows/legal-documents.yml,
# which publishes the apps' documents (`publish-legal-documents.ts publish --env dev --ci`). Production is never
# published from here: `make legal-docs ENV=prod` is run by a person (quickstart.md).
#
# This is the platform's FIRST AWS access from GitHub Actions. It is short-lived (OIDC, no stored key) and narrow: the
# role below may write legal-documents/* in the media bucket, invalidate the media CDN and read three parameters -
# nothing else.
#
# ⚠ THIS IS THE ACCOUNT'S GITHUB PROVIDER. An account holds one provider per URL: another environment in this account
# must reference it (a data source), never declare a second.
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
  # AWS checks GitHub's certificate against its own trusted roots for this provider; the list is still required.
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

locals {
  # "owner/repo", from the repository Amplify deploys (validated in variables.tf) - never a literal.
  github_repository = trimprefix(var.amplify_repository_url, "https://github.com/")
}

data "aws_iam_policy_document" "legal_publisher_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    # Only a run on this environment's deploy branch - not a pull request, not another branch, not a fork.
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${local.github_repository}:ref:refs/heads/${var.amplify_deploy_branch}"]
    }
  }
}

resource "aws_iam_role" "legal_publisher" {
  name                 = "${module.shared.name_prefix}-legal-publisher"
  description          = "128 - GitHub Actions publishes the apps' documents to the media CDN (dev only)"
  assume_role_policy   = data.aws_iam_policy_document.legal_publisher_trust.json
  max_session_duration = 3600
}

data "aws_iam_policy_document" "legal_publisher" {
  statement {
    sid       = "ReadAndWriteTheDocuments"
    actions   = ["s3:GetObject", "s3:PutObject"]
    resources = ["${aws_s3_bucket.product_media.arn}/legal-documents/*"]
  }

  statement {
    sid       = "InvalidateTheMediaCdn"
    actions   = ["cloudfront:CreateInvalidation"]
    resources = [aws_cloudfront_distribution.media.arn]
  }

  statement {
    sid     = "ReadWhereToPublish"
    actions = ["ssm:GetParameter"]
    resources = [
      aws_ssm_parameter.media_bucket.arn,
      aws_ssm_parameter.media_distribution_id.arn,
      aws_ssm_parameter.media_public_base_url.arn,
      aws_ssm_parameter.web_deploy_branch.arn,
    ]
  }
}

resource "aws_iam_role_policy" "legal_publisher" {
  name   = "publish-legal-documents"
  role   = aws_iam_role.legal_publisher.id
  policy = data.aws_iam_policy_document.legal_publisher.json
}

output "legal_publish_role_dev" {
  description = "128 - the GitHub repository variable LEGAL_PUBLISH_ROLE_DEV (the legal-documents workflow's role)"
  value       = aws_iam_role.legal_publisher.arn
}
