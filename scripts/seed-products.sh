#!/usr/bin/env bash
# seed-products.sh (129) - load one product list into several shops through the import's own steps
# (apis/edge-api/catalog/scripts/seed-products.ts). Reads the database and media bucket from SSM with the operator's
# profile, as db-dsn.sh does for goose; nothing is written to disk.
#
# Usage: ENV=dev SHOPS="FRESH=<code> CHILLED=<code> PANTRY=<code>" [MARGIN=percent:25] scripts/seed-products.sh <list.csv>
set -euo pipefail

ENV="${ENV:-dev}"
AWS_PROFILE="${AWS_PROFILE:-ef}"
REGION="${EFFY_CONTRACT_REGION:-ap-southeast-2}"
export AWS_PROFILE AWS_REGION="$REGION"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIST="${1:?usage: seed-products.sh <list.csv>}"
[[ -f "$LIST" ]] || { echo "seed-products: no such file $LIST" >&2; exit 1; }
[[ -n "${SHOPS:-}" ]] || { echo 'seed-products: SHOPS is required, e.g. SHOPS="FRESH=<code> CHILLED=<code> PANTRY=<code>"' >&2; exit 1; }

param() { aws ssm get-parameter --name "$1" --region "$REGION" --query Parameter.Value --output text; }

export DB_HOST="$(param "/effy/$ENV/db/endpoint")"
export DB_PORT="$(param "/effy/$ENV/db/port")"
export DB_NAME="$(param "/effy/$ENV/db/name")"
export DB_USER="$(param "/effy/$ENV/db/master_username")"
SECRET_ARN="$(param "/effy/$ENV/db/master_secret_arn")"
DB_PASSWORD="$(aws secretsmanager get-secret-value --secret-id "$SECRET_ARN" --region "$REGION" --query SecretString --output text \
  | python3 -c 'import sys, json; print(json.load(sys.stdin)["password"])')"
export DB_PASSWORD EFFY_LOCAL_TOOL=1
export S3_MEDIA_BUCKET="$(param "/effy/$ENV/media/bucket")"
export OPERATING_TZ="$(param "/effy/$ENV/operating_tz")"
export EFFY_ENV="$ENV" LOG_LEVEL=warn METRIC_NAMESPACE=Effy/Catalog SHOPS MARGIN="${MARGIN:-percent:25}"

LIST_ABS="$(cd "$(dirname "$LIST")" && pwd)/$(basename "$LIST")"
cd "$ROOT/apis/edge-api/catalog"
exec "$ROOT/node_modules/.bin/tsx" scripts/seed-products.ts "$LIST_ABS"
