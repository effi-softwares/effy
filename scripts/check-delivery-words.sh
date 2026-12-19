#!/usr/bin/env bash
# No screen, email or notification speaks the delivery model Effy no longer has. Delivery is a DAY: one cut-off, the
# next delivery day or a later one the customer chose (`DELIVERY_DAY_WORDS`, packages/shared-types/src/delivery-day.ts),
# or a courier estimate. A package is one of eight words (`STATUS_WORD`, package-status.ts). Drivers work routes made at
# run times. There are no windows, slots, same-day or standard sections, "as soon as possible", hub or collection runs.
#
# A source guard, because a restored label compiles and reads plausibly. Scans every surface's UI source (not tests) for
# a quoted string or JSX text containing one of the old words. Comments, tests and generated files (documents, emails) are
# not hits: documents are checked against their own versions by `legal:check`.
set -euo pipefail
cd "$(dirname "$0")/.."

SURFACES=(
  apps/customer-web/app apps/customer-web/components apps/customer-web/lib
  apps/customer-mobile/shared/src/commonMain
  apps/shop-web/src
  apps/back-office/src
  apps/driver-mobile/shared/src/commonMain
  packages/web-kit/src
  packages/emails/templates
  apis/edge-api/shared/src/notifications
)

# Lower-case "same day" and "as soon as possible" are ordinary English ("the same day last week"); the labels are not.
WORDS="[Cc]hoose a window|[Pp]ick a window|a window you choose|[Ss]ame-[Dd]ay|Same [Dd]ay|[Ss]tandard delivery|[Dd]elivery window|[Tt]ime slot|[Dd]elivery slot|As soon as possible|At hub|[Cc]ollection run|Next collection|With carrier"

hits=$(grep -rnE "[\"'\`>][^\"'\`<]*\b(${WORDS})\b" "${SURFACES[@]}" \
    --include='*.ts' --include='*.tsx' --include='*.kt' --include='*.json' 2>/dev/null \
  | grep -vE "(\.test\.|__tests__/|/commonTest/|/_generated/|/e2e/|/composeResources/)" \
  | grep -vE "^[^:]+:[0-9]+:\s*(//|\*|/\*|\{/\*)" || true)

if [ -n "$hits" ]; then
  echo "✗ a screen, email or notification speaks the old delivery model: same-day / standard delivery / delivery window /"
  echo "  time slot / as soon as possible / At hub / collection run / Next collection / With carrier."
  echo "  Say the day (DELIVERY_DAY_WORDS) or the package word (STATUS_WORD)."
  echo "$hits"
  exit 1
fi
echo "✓ delivery words - no surface speaks of windows, slots, same-day, the hub or collection runs"
