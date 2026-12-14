#!/usr/bin/env bash
# review-tools.sh - runs one of the fleet service's operator tools against an environment, with the database, the pools and
# the secrets it needs read from SSM and Secrets Manager under the operator's own profile. Behind three make targets:
#
#   seed-fleet     the vans (and any dev drivers) in db/seeds/fleet_dev.json - dev only
#   review-ready   per review set (SET=apple|google|both): its shop, three accounts, marks, codes, access on until UNTIL,
#                  its own vans, one upkeep pass (129 amendment B)
#   review-check   signs in as each reviewer of the set(s) and checks what they will see; asks for the passwords and codes
#   review-retire  unmarks and deletes every review account at an address no longer in REVIEW_ACCOUNTS (DRY_RUN=1 previews)
#
# The tools are apis/edge-api/fleet/scripts/<tool>.ts. Nothing here is written to disk.
#
# Env: ENV (default dev), AWS_PROFILE (default ef), AWS_REGION (default ap-southeast-2); review-ready and review-check: SET
# (default both); review-ready: UNTIL, NEW_CODES, NEW_PASSWORDS; review-check: REVIEW_CHECK_MIN_DAYS; review-retire: DRY_RUN.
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
  review-ready|review-check|review-retire) ;;
  *) echo "usage: review-tools.sh seed-fleet|review-ready|review-check|review-retire" >&2; exit 1 ;;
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
    export UNTIL SET="${SET:-both}" NEW_CODES="${NEW_CODES:-0}" NEW_PASSWORDS="${NEW_PASSWORDS:-0}" ;;
  review-check)
    SET="${SET:-both}"
    case "$SET" in apple) sets=(apple) ;; google) sets=(google) ;; both) sets=(apple google) ;; *) echo "review-check: SET must be apple, google or both" >&2; exit 1 ;; esac
    # Asked for, never stored or echoed. Blank skips that check. Already set in the environment = not asked.
    for set in "${sets[@]}"; do
      for what in customer driver_code phone_code; do
        var="REVIEW_SECRET_$(tr '[:lower:]' '[:upper:]' <<<"${set}_${what}")"
        if [[ -z "${!var:-}" ]]; then
          case "$what" in
            customer) label="$set set - customer password" ;;
            driver_code) label="$set set - driver code" ;;
            phone_code) label="$set set - phone setup code" ;;
          esac
          read -r -s -p "  $label (blank to skip): " value; echo
          export "$var=$value"
        fi
      done
    done
    export SET REVIEW_CHECK_MIN_DAYS="${REVIEW_CHECK_MIN_DAYS:-7}" ;;
  review-retire)
    export DRY_RUN="${DRY_RUN:-0}" ;;
esac

cd "$ROOT/apis/edge-api/fleet"
exec "$ROOT/node_modules/.bin/tsx" "scripts/$TOOL.ts" ${ARGS[@]+"${ARGS[@]}"}
