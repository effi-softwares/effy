# 122 - the list of erased accounts, kept apart from the database (specs/122-account-deletion-store-ready, research R11).
#
# One small object per erased account, named by its closure and holding internal ids only. It exists for one day: the
# day a database backup is restored, when `make reapply-erasures` uses it to erase the same people again before anyone
# can use the system (docs/runbooks/restore-a-backup.md). Written only by the customer service's accountErasure.
#
# Kept 400 days: longer than any database backup is.

resource "aws_s3_bucket" "erasure_ledger" {
  bucket = "${module.shared.name_prefix}-erasure-ledger"

  tags = {
    Slice = "122-account-deletion-store-ready"
  }
}

resource "aws_s3_bucket_public_access_block" "erasure_ledger" {
  bucket = aws_s3_bucket.erasure_ledger.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# SSE-S3: internal ids only (same rationale as media.tf).
# trivy:ignore:avd-aws-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "erasure_ledger" {
  bucket = aws_s3_bucket.erasure_ledger.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_versioning" "erasure_ledger" {
  bucket = aws_s3_bucket.erasure_ledger.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "erasure_ledger" {
  bucket = aws_s3_bucket.erasure_ledger.id

  rule {
    id     = "expire"
    status = "Enabled"

    filter {}

    expiration {
      days = 400
    }

    noncurrent_version_expiration {
      noncurrent_days = 1
    }
  }

  depends_on = [aws_s3_bucket_versioning.erasure_ledger]
}

resource "aws_s3_bucket_policy" "erasure_ledger" {
  bucket = aws_s3_bucket.erasure_ledger.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.erasure_ledger.arn, "${aws_s3_bucket.erasure_ledger.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })

  depends_on = [aws_s3_bucket_public_access_block.erasure_ledger]
}

resource "aws_ssm_parameter" "erasure_ledger_bucket" {
  name  = "/effy/${var.env}/customer/erasure_ledger_bucket"
  type  = "String"
  value = aws_s3_bucket.erasure_ledger.bucket
  tier  = "Standard"
}
