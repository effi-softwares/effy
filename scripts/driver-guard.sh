#!/usr/bin/env bash
# Driver guard - the redesign's rules for apps/driver-mobile, made build-failing.
#
# 1. No colour literal in a screen. Colours come from the theme (MaterialTheme.colorScheme / EffyRoles),
# generated from the storefront file; a Color(0x…) in a screen is a second palette.
# 2. Rose is the theme's problem role (EffyRoles.problem*, v4.2.0), never a raw Material or Color hue.
# 3. Counts, never money. No currency on any driver screen.
# 4. No map tab, no activity feed. Removed by the redesign; they must not come back by accident.
# 5. Screens change only through DriverStage / DriverSteps (opaque, whole-width). A screen's own AnimatedContent or Crossfade lets
# one screen be seen through another. The two files named move words INSIDE a screen, on its own ground.
# 6. One way to draw a line (2026-12-01, DriverLines.kt): a hairline is DriverRows / DriverDivider / driverFrame, never a
# HorizontalDivider or an outlineVariant border of a screen's own - so a list is never boxed and no hairline differs.
#
# Run: scripts/driver-guard.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/apps/driver-mobile/shared/src"
FAIL=0

fail() { echo "✗ driver-guard: $1"; echo "$2" | sed 's/^/    /'; FAIL=1; }

# Screens = presentation code and the shell; the theme and platform surfaces are exempt.
SCREENS="$(find "$SRC" -path '*/build' -prune -o -name '*.kt' -print \
  | grep -E '/(features/[^/]+/presentation|features/(account|onboarding)|app|core/presentation|core/scan)/' \
  | grep -vE 'Test\.kt$' || true)"

HITS="$(echo "$SCREENS" | xargs grep -nE 'Color\(0x[0-9A-Fa-f]{6,8}\)' 2>/dev/null || true)"
[ -n "$HITS" ] && fail "a colour literal in a screen - use MaterialTheme.colorScheme or EffyRoles:" "$HITS"

HITS="$(echo "$SCREENS" | xargs grep -nE 'Color\.(Red|Yellow|Magenta)\b|colorScheme\.(error|onError)|errorContainer' 2>/dev/null || true)"
[ -n "$HITS" ] && fail "a raw red or Material error colour - a problem is EffyRoles.problem / problemMuted / problemFill (v4.2.0):" "$HITS"

HITS="$(echo "$SCREENS" | xargs grep -nE '"[^"]*\$[0-9]|\bAUD\b|formatMoney' 2>/dev/null || true)"
[ -n "$HITS" ] && fail "money on a driver screen - counts, never money:" "$HITS"

HITS="$(grep -rnE 'MapRoot|ActivityRoute|EffyMapCanvas' --include='*.kt' "$SRC" 2>/dev/null | grep -v '/build/' || true)"
[ -n "$HITS" ] && fail "the Map tab or the activity feed is back (E1, E4):" "$HITS"

HITS="$(grep -rnE '\b(AnimatedContent|Crossfade)[[:space:]]*\(' --include='*.kt' "$SRC/commonMain" 2>/dev/null \
  | grep -E '/(features|app)/' | grep -vE '/(PinPad|TodayScreen)\.kt:' || true)"
[ -n "$HITS" ] && fail "a screen changed outside DriverStage / DriverSteps - it can be seen through:" "$HITS"

HITS="$(grep -rnE '\bModalBottomSheet[[:space:]]*\(' --include='*.kt' "$SRC/commonMain" 2>/dev/null | grep -v '/core/presentation/DriverSheet.kt:' || true)"
[ -n "$HITS" ] && fail "a sheet of its own - use DriverSheet, which keeps the room above and below (SheetSpace):" "$HITS"

HITS="$(grep -rnE '\b(HorizontalDivider|VerticalDivider)[[:space:]]*\(|border\([^)]*outlineVariant' --include='*.kt' "$SRC/commonMain" 2>/dev/null \
  | grep -v '/core/presentation/DriverLines.kt:' || true)"
[ -n "$HITS" ] && fail "a line of its own - use DriverRows, DriverDivider or driverFrame (DriverLines.kt):" "$HITS"

# One control shape (2026-12-04, DriverShape.kt): buttons, fields, chips, choices and panels take a DriverShape (continuous
# corners), never the generated `EffyStorefrontShape.card` / `.banner` / `.lg` nor a `RoundedCornerShape(n.dp)` of their own.
# (`.control` stays for small tags - a window, a status word - which are not controls.)
HITS="$(grep -rnE 'EffyStorefrontShape\.(card|banner|lg)\b|RoundedCornerShape\([1-9][0-9]*\.dp\)' --include='*.kt' "$SRC/commonMain" 2>/dev/null \
  | grep -v '/core/theme/EffyTheme.kt:' || true)"
[ -n "$HITS" ] && fail "a corner of its own - use DriverShape (control, compact, chip, card, thumb):" "$HITS"

# One type ladder (2026-12-04, the generated EffyTypography.kt): a Text takes a Material slot, never a font size of its own;
# a hero figure or a map label may leave it only with "off the ladder" on the line.
HITS="$(grep -rnE 'fontSize = [0-9.]+\.sp' --include='*.kt' "$SRC/commonMain" 2>/dev/null | grep -v 'off the ladder' || true)"
[ -n "$HITS" ] && fail "a font size of its own - use a MaterialTheme.typography slot (the ladder):" "$HITS"

# One spacing grid (2026-12-04): a padding, a gap or a spacer is a multiple of 4; 1-3dp only as an optical nudge.
HITS="$(grep -rnE '(padding\(|spacedBy\(|Spacer\(Modifier\.(height|width)\()[^()]*[^0-9.](5|6|7|9|10|11|13|14|15|17|18|19|21|22|23|25|26|27|29|30|31|33|34|35|37|38|39)\.dp' --include='*.kt' "$SRC/commonMain" 2>/dev/null || true)"
[ -n "$HITS" ] && fail "a gap off the 4dp grid - use a multiple of 4 (4 8 12 16 20 24 32 40):" "$HITS"

# 128: the shared document renderer draws in BOTH apps, so it holds neither app's line nor a colour of its own - each app
# passes its kit's hairline (LegalDocumentLook) and the type and colour come from the app's theme.
LEGAL_KIT="$ROOT/packages/mobile-kit/common/legal"
HITS="$(grep -rnE '\b(HorizontalDivider|VerticalDivider)[[:space:]]*\(|border\([^)]*outlineVariant|Color\(0x' --include='*.kt' "$LEGAL_KIT" 2>/dev/null \
  | grep -vE '^[^:]+:[0-9]+: *(//|\*|/\*)' || true)"
[ -n "$HITS" ] && fail "the shared document renderer draws a line or a colour of its own - pass it in LegalDocumentLook / read the theme:" "$HITS"

if [ "$FAIL" -eq 0 ]; then echo "✓ driver-guard: theme colours only, no money, three tabs"; fi
exit "$FAIL"
