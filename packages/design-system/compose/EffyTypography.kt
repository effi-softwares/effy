// GENERATED FROM packages/design-system/src/tokens.css - DO NOT EDIT.
// Regenerate: pnpm --filter @effy/design-system tokens:gen
package com.effyshopping.customer.mobile.design

import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import org.jetbrains.compose.resources.Font
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.geist_bold
import com.effyshopping.customer.mobile.resources.geist_medium
import com.effyshopping.customer.mobile.resources.geist_mono_medium
import com.effyshopping.customer.mobile.resources.geist_regular
import com.effyshopping.customer.mobile.resources.geist_semibold

/** Geist, bundled; no run-time download. */
@Composable
fun effyFontFamily(): FontFamily = FontFamily(
    Font(Res.font.geist_regular, FontWeight.Normal),
    Font(Res.font.geist_medium, FontWeight.Medium),
    Font(Res.font.geist_semibold, FontWeight.SemiBold),
    Font(Res.font.geist_bold, FontWeight.Bold),
)

/** Geist Mono - one-time codes and order numbers, read out digit by digit. */
@Composable
fun effyMonoFontFamily(): FontFamily = FontFamily(Font(Res.font.geist_mono_medium, FontWeight.Medium))

/**
 * The type ladder (2026-12-04) - NINE sizes, one for both apps; every Text takes a slot, never a font size of its own
 * (mobile-guard.sh / driver-guard.sh). All fifteen Material slots are defined, so none falls back to the platform font; some
 * are the same step on purpose.
 *
 *   34/41 Bold      displayLarge · displayMedium   a large title (a tab root, "Delivered", "Thank you")
 *   28/34 Bold      headlineLarge                  a page's headline (a name, an address, "Choose your avatar")
 *   24/30 Bold      displaySmall                   a count or price that leads a block ("3 packages", $4.20)
 *   22/28 SemiBold  headlineMedium                 a sheet or section page's title
 *   20/26 SemiBold  headlineSmall · titleLarge     a section heading, a total
 *   17/22 SemiBold  titleMedium                    a row's title, a button's label, a bar's title
 *   16/22           bodyLarge · titleSmall (SemiBold) · labelLarge (Medium)   body text
 *   14/20           bodyMedium · labelMedium (Medium)   subtext - the second line, a note
 *   12/16           bodySmall · labelSmall (Medium)     a caption, a tag
 */
@Composable
fun effyTypography(): Typography {
    val family = effyFontFamily()
    return Typography(
        displayLarge = effyTextStyle(family, FontWeight.Bold, 34, 41, -0.025f),
        displayMedium = effyTextStyle(family, FontWeight.Bold, 34, 41, -0.025f),
        displaySmall = effyTextStyle(family, FontWeight.Bold, 24, 30, -0.02f),
        headlineLarge = effyTextStyle(family, FontWeight.Bold, 28, 34, -0.02f),
        headlineMedium = effyTextStyle(family, FontWeight.SemiBold, 22, 28, -0.015f),
        headlineSmall = effyTextStyle(family, FontWeight.SemiBold, 20, 26, -0.01f),
        titleLarge = effyTextStyle(family, FontWeight.SemiBold, 20, 26, -0.01f),
        titleMedium = effyTextStyle(family, FontWeight.SemiBold, 17, 22, -0.01f),
        titleSmall = effyTextStyle(family, FontWeight.SemiBold, 16, 22),
        bodyLarge = effyTextStyle(family, FontWeight.Normal, 16, 22),
        bodyMedium = effyTextStyle(family, FontWeight.Normal, 14, 20),
        bodySmall = effyTextStyle(family, FontWeight.Normal, 12, 16),
        labelLarge = effyTextStyle(family, FontWeight.Medium, 16, 22),
        labelMedium = effyTextStyle(family, FontWeight.Medium, 14, 20),
        labelSmall = effyTextStyle(family, FontWeight.Medium, 12, 16),
    )
}

private fun effyTextStyle(
    family: FontFamily,
    weight: FontWeight,
    size: Int,
    lineHeight: Int,
    /** Tracking as a fraction of the font size (em). */
    letterSpacingEm: Float = 0f,
) = TextStyle(
    fontFamily = family,
    fontWeight = weight,
    fontSize = size.sp,
    lineHeight = lineHeight.sp,
    letterSpacing = (size * letterSpacingEm).sp,
)
