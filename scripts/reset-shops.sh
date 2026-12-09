#!/usr/bin/env bash
# reset-shops.sh - replace every dev shop with the ones in db/seeds/shops_dev.json, products included.
#
#   1. db/reset/reset_shops.sql - deletes every shop but the hidden demo shop (129) and everything that depends on them
#      (refused while an order still points at one: `make purge-orders` first).
#   2. Deletes every shop-pool login except the demo shop's people.
#   3. apis/edge-api/admin/scripts/create-shops.ts - creates the shops in the file: manager login, shop, address.
#   4. scripts/seed-products.sh - loads db/seeds/129_review_catalogue.csv into them by group (skip with PRODUCTS=0).
#
# Not touched: the demo shop, back-office, customers, drivers, categories, delivery set-up, pictures in the media bucket.
#
# Usage:
#   ./scripts/reset-shops.sh --dry-run   # what would go, rolled back; nothing changes
#   ./scripts/reset-shops.sh             # the same preview, then all four steps after the confirmation phrase
#
# Env: ENV (must be dev), AWS_PROFILE (default ef), AWS_REGION (default ap-southeast-2), SHOPS_FILE, PRODUCTS (default 1),
# LIST (the product list), MARGIN (default percent:25).
set -euo pipefail

ENV="${ENV:-dev}"
AWS_PROFILE="${AWS_PROFILE:-ef}"
AWS_REGION="${AWS_REGION:-ap-southeast-2}"
export AWS_PROFILE AWS_REGION

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SQL="$ROOT/db/reset/reset_shops.sql"
SHOPS_FILE="${SHOPS_FILE:-$ROOT/db/seeds/shops_dev.json}"
LIST="${LIST:-$ROOT/db/seeds/129_review_catalogue.csv}"
PRODUCTS="${PRODUCTS:-1}"

DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1

[[ "$ENV" == "dev" ]] || { echo "reset-shops: refusing ENV=$ENV - this only ever runs against dev." >&2; exit 1; }
for tool in psql aws jq; do
  command -v "$tool" >/dev/null || { echo "reset-shops: $tool not found on PATH" >&2; exit 1; }
done
[[ -f "$SHOPS_FILE" ]] || { echo "reset-shops: no such file $SHOPS_FILE" >&2; exit 1; }
jq -e '.shops | length > 0' "$SHOPS_FILE" >/dev/null || { echo "reset-shops: $SHOPS_FILE lists no shops" >&2; exit 1; }

DSN="$(bash "$ROOT/infra/scripts/db-dsn.sh" "$ENV")"
HOST="$(printf '%s\n' "$DSN" | tr ' ' '\n' | sed -n 's/^host=//p')"
param() { aws ssm get-parameter --name "$1" --query Parameter.Value --output text; }
POOL_ID="$(param "/effy/$ENV/auth/shop/user_pool_id")"

# psql's own status survives the sed (pipefail), and an ERROR line is checked as well.
run_sql() { psql "$DSN" -v ON_ERROR_STOP=1 -v dry_run="$1" -q -f "$SQL" 2>&1 | sed -E 's/^psql:[^ ]+ NOTICE:  //'; }

# "username<TAB>sub" for every login in the shop pool.
pool_users() {
  aws cognito-idp list-users --user-pool-id "$POOL_ID" \
    --query 'Users[].[Username, Attributes[?Name==`sub`].Value | [0]]' --output text | sed '/^$/d'
}
# The logins that stay: whoever belongs to a shop that is not removed (the demo shop).
kept_subs() { psql "$DSN" -At -c "SELECT st.cognito_sub FROM public.shop_staff st JOIN public.shop s ON s.id = st.shop_id WHERE s.is_demo"; }
leaving_users() {
  local keep; keep="$(kept_subs)"
  pool_users | while IFS=$'\t' read -r username sub; do
    grep -qxF -- "$sub" <<<"$keep" || printf '%s\n' "$username"
  done
}

echo "reset-shops: env '$ENV', database $HOST, shop pool $POOL_ID"
echo "These would go (rolled back):"
set +e
preview="$(run_sql true)"; status=$?
set -e
printf '%s\n' "$preview"
if [[ $status -ne 0 ]] || grep -q 'ERROR' <<<"$preview"; then
  echo; echo "reset-shops: stopped - nothing changed." >&2; exit 1
fi
leaving="$(leaving_users)"
echo "shop-pool logins removed: $(printf '%s' "$leaving" | grep -c . || true)"
echo
echo "Then created, from $(basename "$SHOPS_FILE"):"
jq -r '.shops[] | "  \(.code)  \(.name) - \(.address.suburb) \(.address.postcode) - \(.manager.name) <\(.manager.email)>"' "$SHOPS_FILE"
[[ "$PRODUCTS" == "1" ]] && echo "and loaded with $(basename "$LIST") by group ($(jq -r '[.shops[] | "\(.group)=\(.code)"] | join(" ")' "$SHOPS_FILE"))."

if [[ "$DRY_RUN" == "1" ]]; then
  echo; echo "Dry run: nothing changed."; exit 0
fi

echo
read -r -p "Type 'reset shops' to delete the shops above permanently and create the new ones: " answer
[[ "$answer" == "reset shops" ]] || { echo "aborted - nothing changed"; exit 1; }

echo "== database"
set +e
out="$(run_sql false)"; status=$?
set -e
printf '%s\n' "$out"
if [[ $status -ne 0 ]] || grep -q 'ERROR' <<<"$out"; then
  echo "reset-shops: the database step failed and rolled back - nothing else was done." >&2; exit 1
fi

n=0
while read -r username; do
  [[ -n "$username" ]] || continue
  aws cognito-idp admin-delete-user --user-pool-id "$POOL_ID" --username "$username"
  n=$((n + 1))
done < <(leaving_users)
echo "== cognito: shop pool - deleted $n login(s)"

echo "== shops"
SECRET_ARN="$(param "/effy/$ENV/db/master_secret_arn")"
DB_PASSWORD="$(aws secretsmanager get-secret-value --secret-id "$SECRET_ARN" --query SecretString --output text \
  | python3 -c 'import sys, json; print(json.load(sys.stdin)["password"])')"
SHOPS_ABS="$(cd "$(dirname "$SHOPS_FILE")" && pwd)/$(basename "$SHOPS_FILE")"
(
  export DB_HOST="$(param "/effy/$ENV/db/endpoint")" DB_PORT="$(param "/effy/$ENV/db/port")"
  export DB_NAME="$(param "/effy/$ENV/db/name")" DB_USER="$(param "/effy/$ENV/db/master_username")"
  export DB_PASSWORD EFFY_LOCAL_TOOL=1 SHOP_USER_POOL_ID="$POOL_ID" OPERATING_TZ="$(param "/effy/$ENV/operating_tz")"
  export EFFY_ENV="$ENV" LOG_LEVEL=warn METRIC_NAMESPACE=Effy/Admin
  cd "$ROOT/apis/edge-api/admin"
  "$ROOT/node_modules/.bin/tsx" scripts/create-shops.ts "$SHOPS_ABS"
)

if [[ "$PRODUCTS" == "1" ]]; then
  echo "== products"
  ENV="$ENV" SHOPS="$(jq -r '[.shops[] | "\(.group)=\(.code)"] | join(" ")' "$SHOPS_FILE")" MARGIN="${MARGIN:-percent:25}" \
    bash "$ROOT/scripts/seed-products.sh" "$LIST"
fi

echo
echo "Done. Each manager signs in at the shop console with an emailed code."
