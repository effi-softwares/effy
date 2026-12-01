package com.effyshopping.driver.mobile.core.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import com.effyshopping.driver.mobile.design.EffyColor
import com.effyshopping.driver.mobile.design.EffyDarkColorScheme
import com.effyshopping.driver.mobile.design.EffyLightColorScheme
import com.effyshopping.driver.mobile.design.EffyStorefrontShape
import com.effyshopping.driver.mobile.design.effyTypography

/** True while the driver app is drawn dark - what [EffyRoles] follows. */
val LocalEffyDark = staticCompositionLocalOf { false }

/**
 * The driver app's theme (092, constitution v3.5.0): the storefront identity, generated from
 * `packages/design-system/src/tokens.css` - Effy blue for the next action, Effy green for
 * done, rose for a problem (constitution v4.2.0), Geist, light and dark.
 */
@Composable
fun EffyTheme(
    mode: AppearanceMode = AppearanceMode.System,
    content: @Composable () -> Unit,
) {
    val dark = mode.resolveDark(isSystemInDarkTheme())
    CompositionLocalProvider(LocalEffyDark provides dark) {
        MaterialTheme(
            colorScheme = if (dark) EffyDarkColorScheme else EffyLightColorScheme,
            typography = effyTypography(),
            shapes = Shapes(
                extraSmall = EffyStorefrontShape.small,
                small = EffyStorefrontShape.control,
                medium = EffyStorefrontShape.card,
                large = EffyStorefrontShape.banner,
                extraLarge = EffyStorefrontShape.sheetTop,
            ),
            content = content,
        )
    }
}

/**
 * The roles Material 3 has no slot for - read them here, never as literals. Each follows the appearance.
 *
 * - [brand] Effy green: collected, delivered, on duty, done. Never an action.
 * - [brandMuted] the green tint a done word sits on.
 * - [primaryMuted] the blue tint: the next stop's badge, info notes, the swipe track.
 * - [link] the blue that is READ: links, back chevrons, icons. `colorScheme.primary` is the fill under white type, too dark on dark.
 * - [problem] rose, read: what went wrong, and what is refused. [problemMuted] the tint it sits on, [problemFill] under white type.
 *   Never decoration, and never alone: the words and a glyph say it too.
 * - [attention] orange: time pressure only (due now). [attentionMuted] its tint.
 * - [blockOff] … the grounds Today's block says the driver's state with. The same in both appearances, under white type.
 * - [scrim] the backdrop behind a sheet.
 */
object EffyRoles {
    val brand: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.brand, EffyColor.Dark.brand)
    val brandForeground: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.brandForeground, EffyColor.Dark.brandForeground)
    val brandMuted: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.brandMuted, EffyColor.Dark.brandMuted)
    val brandFill: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.brandFill, EffyColor.Dark.brandFill)
    val primaryMuted: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.primaryMuted, EffyColor.Dark.primaryMuted)
    val link: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.primary, EffyColor.Dark.primary)
    val problem: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.destructive, EffyColor.Dark.destructive)
    val problemMuted: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.destructiveMuted, EffyColor.Dark.destructiveMuted)
    val problemFill: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.destructiveFill, EffyColor.Dark.destructiveFill)
    val onProblemFill: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.destructiveForeground, EffyColor.Dark.destructiveForeground)
    val attention: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.attention, EffyColor.Dark.attention)
    val attentionMuted: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.attentionMuted, EffyColor.Dark.attentionMuted)
    val scrim: Color @Composable @ReadOnlyComposable get() = pick(EffyColor.Light.scrim, EffyColor.Dark.scrim)

    /** zinc-800: one step above the dark ground (#18181B, the `.dark` ground), so the off-shift block still shows in dark. */
    val blockOff: Color get() = EffyColor.Dark.muted
    val blockReady: Color get() = EffyColor.Light.brand
    val blockRun: Color get() = EffyColor.Light.primaryFill
    val blockDue: Color get() = EffyColor.Light.attention
    val blockLate: Color get() = EffyColor.Light.destructive
    val blockInk: Color get() = EffyColor.Light.primaryForeground
    val blockOn: Color get() = EffyColor.Light.brandMuted

    /** The launch splash's fixed ground - charcoal, the dark ground (#18181B, packages/brand SPLASH_GROUND) - and its ink. No appearance. */
    val splashGround: Color get() = EffyColor.Dark.background
    val splashInk: Color get() = EffyColor.Light.background
    /** The driver mark's full stop on the splash: Effy blue (packages/brand colourways.driver.dot). */
    val splashDot: Color get() = EffyColor.Light.primary

    @Composable
    @ReadOnlyComposable
    private fun pick(light: Color, dark: Color) = if (LocalEffyDark.current) dark else light
}
