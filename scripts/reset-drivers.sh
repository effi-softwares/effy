#!/usr/bin/env bash
# reset-drivers.sh - delete every dev driver, vehicle and registered Effy phone, and every driver login.
#
#   1. db/reset/reset_drivers.sql - drivers and vehicles and everything that depends on them; phones marked removed
#      (refused while a driver round is left: `make purge-orders` first).
#   2. Deletes every login in the driver Cognito pool.
#   3. Deletes those logins' review-code items (129: the grant, recorded sign-ins, tries) from the OTP table.
#
# Not touched: shops, customers, back-office, products, delivery set-up, review access's switch, the PIN pepper.
#
# Usage:
#   ./scripts/reset-drivers.sh --dry-run   # what would go, rolled back; nothing changes
#   ./scripts/reset-drivers.sh             # the same preview, then all three steps after the confirmation phrase
#
# Env: ENV (must be dev), AWS_PROFILE (default ef), AWS_REGION (default ap-southeast-2).
set -euo pipefail

ENV="${ENV:-dev}"
AWS_PROFILE="${AWS_PROFILE:-ef}"
AWS_REGION="${AWS_REGION:-ap-southeast-2}"
export AWS_PROFILE AWS_REGION

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SQL="$ROOT/db/reset/reset_drivers.sql"

DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1

[[ "$ENV" == "dev" ]] || { echo "reset-drivers: refusing ENV=$ENV - this only ever runs against dev." >&2; exit 1; }
for tool in psql aws jq; do
  command -v "$tool" >/dev/null || { echo "reset-drivers: $tool not found on PATH" >&2; exit 1; }
done

DSN="$(bash "$ROOT/infra/scripts/db-dsn.sh" "$ENV")"
HOST="$(printf '%s\n' "$DSN" | tr ' ' '\n' | sed -n 's/^host=//p')"
param() { aws ssm get-parameter --name "$1" --query Parameter.Value --output text; }
POOL_ID="$(param "/effy/$ENV/auth/driver/user_pool_id")"
OTP_TABLE="$(param "/effy/$ENV/auth/otp/table_name")"

run_sql() { psql "$DSN" -v ON_ERROR_STOP=1 -v dry_run="$1" -q -f "$SQL" 2>&1 | sed -E 's/^psql:[^ ]+ NOTICE:  //'; }

# "username<TAB>sub" for every login in the driver pool.
pool_users() {
  aws cognito-idp list-users --user-pool-id "$POOL_ID" \
    --query 'Users[].[Username, Attributes[?Name==`sub`].Value | [0]]' --output text | sed '/^$/d'
}

# Every OTP-table item of one login's review code: the grant (review#), its sign-ins (review-use#) and tries (review-tries#).
review_items() {
  local sub="$1" prefix
  for prefix in review review-use review-tries; do
    aws dynamodb query --table-name "$OTP_TABLE" \
      --key-condition-expression 'pk = :p' \
      --expression-attribute-values "{\":p\":{\"S\":\"$prefix#$POOL_ID#$sub\"}}" \
      --projection-expression 'pk, windowStart' --output json | jq -c '.Items[]'
  done
}

echo "reset-drivers: env '$ENV', database $HOST, driver pool $POOL_ID"
echo "These would go (rolled back):"
set +e
preview="$(run_sql true)"; status=$?
set -e
printf '%s\n' "$preview"
if [[ $status -ne 0 ]] || grep -q 'ERROR' <<<"$preview"; then
  echo; echo "reset-drivers: stopped - nothing changed." >&2; exit 1
fi
users="$(pool_users)"
echo "driver-pool logins removed: $(printf '%s' "$users" | grep -c . || true)"

if [[ "$DRY_RUN" == "1" ]]; then
  echo; echo "Dry run: nothing changed."; exit 0
fi

echo
read -r -p "Type 'reset drivers' to delete every driver, vehicle and phone above permanently: " answer
[[ "$answer" == "reset drivers" ]] || { echo "aborted - nothing changed"; exit 1; }

echo "== database"
set +e
out="$(run_sql false)"; status=$?
set -e
printf '%s\n' "$out"
if [[ $status -ne 0 ]] || grep -q 'ERROR' <<<"$out"; then
  echo "reset-drivers: the database step failed and rolled back - nothing else was done." >&2; exit 1
fi

n=0; items=0
while IFS=$'\t' read -r username sub; do
  [[ -n "$username" ]] || continue
  while read -r key; do
    [[ -n "$key" ]] || continue
    aws dynamodb delete-item --table-name "$OTP_TABLE" --key "$key"
    items=$((items + 1))
  done < <(review_items "$sub")
  aws cognito-idp admin-delete-user --user-pool-id "$POOL_ID" --username "$username"
  n=$((n + 1))
done <<<"$users"
echo "== cognito: driver pool - deleted $n login(s); OTP table - deleted $items review item(s)"

echo
echo "Done. No drivers, vehicles or phones are left."
