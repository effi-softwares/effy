#!/usr/bin/env bash
# review-tools.sh - runs one of the fleet service's operator tools against an environment, with the database, the pools and
# the secrets it needs read from SSM and Secrets Manager under the operator's own profile. Behind three make targets:
#
#   seed-fleet     the vans (and any dev drivers) in db/seeds/fleet_dev.json - dev only
#   review-ready   the four store review accounts, marked, codes set, review access on until UNTIL, one upkeep pass
#   review-check   signs in as each reviewer and checks what they will see; asks for the passwords and codes
#
# The tools are apis/edge-api/fleet/scripts/<tool>.ts. Nothing here is written to disk.
#
# Env: ENV (default dev), AWS_PROFILE (default ef), AWS_REGION (default ap-southeast-2); review-ready: UNTIL, NEW_CODES,
# NEW_PASSWORDS; review-check: REVIEW_CHECK_MIN_DAYS.
set -euo pipefail

TOOL="${1:-}"
ENV="${ENV:-dev}"
AWS_PROFILE="${AWS_PROFILE:-ef}"
AWS_REGION="${AWS_REGION:-ap-southeast-2}"
export AWS_PROFILE AWS_REGION

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
case "$TOOL" in
  seed-fleet)
    [[ "$ENV" == "dev" ]] || { echo "seed-fleet: refusing ENV=$ENV - dev only (production vans are added in back-office)." >&2; exit 1; } ;;
  review-ready|review-check) ;;
  *) echo "usage: review-tools.sh seed-fleet|review-ready|review-check" >&2; exit 1 ;;
esac
for tool in aws python3; do
  command -v "$tool" >/dev/null || { echo "$TOOL: $tool not found on PATH" >&2; exit 1; }
done

param() { aws ssm get-parameter --name "$1" --query Parameter.Value --output text; }
secret() { aws secretsmanager get-secret-value --secret-id "$1" --query SecretString --output text; }

echo "$TOOL: env '$ENV'"
DB_SECRET="$(secret "$(param "/effy/$ENV/db/master_secret_arn")")"
OTP_ARN="$(param "/effy/$ENV/auth/otp/hmac_secret_arn")"
export DB_HOST="$(param "/effy/$ENV/db/endpoint")" DB_PORT="$(param "/effy/$ENV/db/port")"
export DB_NAME="$(param "/effy/$ENV/db/name")" DB_USER="$(param "/effy/$ENV/db/master_username")"
export DB_PASSWORD="$(python3 -c 'import sys, json; print(json.load(sys.stdin)["password"])' <<<"$DB_SECRET")"
export EFFY_LOCAL_TOOL=1 EFFY_ENV="$ENV" LOG_LEVEL=warn METRIC_NAMESPACE=Effy/Fleet
export OPERATING_TZ="$(param "/effy/$ENV/operating_tz")"
export DRIVER_USER_POOL_ID="$(param "/effy/$ENV/auth/driver/user_pool_id")"
export DRIVER_APP_CLIENT_ID="$(param "/effy/$ENV/auth/driver/mobile_app_client_id")"
export CUSTOMER_USER_POOL_ID="$(param "/effy/$ENV/auth/customer/user_pool_id")"
export CUSTOMER_APP_CLIENT_ID="$(param "/effy/$ENV/auth/customer/mobile_app_client_id")"
export EDGE_API_URL="$(param "/effy/$ENV/edge/api_endpoint")"
export LIVE_HTTP_HOST="$(param "/effy/$ENV/live/http_host")"
export OTP_TABLE_NAME="$(param "/effy/$ENV/auth/otp/table_name")"
export OTP_HMAC_SECRET_ARN="$OTP_ARN"
export STRIPE_SECRET_KEY_ARN="$(param "/effy/$ENV/stripe/secret_key_arn")"
# The OTP key: a review code is kept only as HMAC('review:' + code) under it, exactly as the sign-in trigger computes it.
export EFFY_LOCAL_SECRETS="$(OTP_ARN="$OTP_ARN" python3 -c 'import os, sys, json; print(json.dumps({os.environ["OTP_ARN"]: sys.stdin.read().rstrip("\n")}))' <<<"$(secret "$OTP_ARN")")"
# The grant writer signs its DynamoDB calls itself, from the environment's credentials (as in a Lambda).
eval "$(aws configure export-credentials --profile "$AWS_PROFILE" --format env)"

ARGS=()
case "$TOOL" in
  seed-fleet) ARGS=("$ROOT/db/seeds/fleet_dev.json") ;;
  review-ready)
    [[ -n "${UNTIL:-}" ]] || { echo "review-ready: UNTIL=<yyyy-mm-dd> is required - the last day reviewers may sign in (at most 30 days ahead)" >&2; exit 1; }
    export UNTIL NEW_CODES="${NEW_CODES:-0}" NEW_PASSWORDS="${NEW_PASSWORDS:-0}" ;;
  review-check)
    # Asked for, never stored or echoed. Blank skips that account. Already set in the environment = not asked.
    for slot in apple_customer google_customer apple_driver google_driver phone_code; do
      var="REVIEW_SECRET_$(tr '[:lower:]' '[:upper:]' <<<"$slot")"
      if [[ -z "${!var:-}" ]]; then
        if [[ "$slot" == phone_code ]]; then label="review phone setup code"
        elif [[ "$slot" == *driver ]]; then label="${slot/_/ } code"
        else label="${slot/_/ } password"; fi
        read -r -s -p "  $label (blank to skip): " value; echo
        export "$var=$value"
      fi
    done
    export REVIEW_CHECK_MIN_DAYS="${REVIEW_CHECK_MIN_DAYS:-7}" ;;
esac

cd "$ROOT/apis/edge-api/fleet"
exec "$ROOT/node_modules/.bin/tsx" "scripts/$TOOL.ts" ${ARGS[@]+"${ARGS[@]}"}
