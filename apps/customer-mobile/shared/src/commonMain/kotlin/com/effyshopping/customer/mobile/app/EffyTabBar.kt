package com.effyshopping.customer.mobile.app

import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.presentation.EffyBadge
import com.effyshopping.customer.mobile.core.presentation.effyBump
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_house
import com.effyshopping.customer.mobile.resources.lucide_search
import com.effyshopping.customer.mobile.resources.lucide_shopping_cart
import com.effyshopping.customer.mobile.resources.lucide_user_round
import com.effyshopping.mobile.kit.shell.FloatingTabBar
import com.effyshopping.mobile.kit.shell.FloatingTabBarSize
import com.effyshopping.mobile.kit.shell.floatingTabBarHeight
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/** One tab's glyph, in the bar and on the rail (Tab bar board). */
internal fun tabIcon(tab: CustomerNavKey): DrawableResource = when (tab) {
    CustomerNavKey.Home -> Res.drawable.lucide_house
    CustomerNavKey.Search -> Res.drawable.lucide_search
    CustomerNavKey.Cart -> Res.drawable.lucide_shopping_cart
    CustomerNavKey.Account -> Res.drawable.lucide_user_round
    else -> error("$tab is not a tab root")
}

/**
 * The tab bar: Home · Search · Cart · Account - mobile-kit's [FloatingTabBar], the driver app's, floating over the tabs' pages
 * (which leave room for it: `LocalBarRoom`). Four tabs, so the open capsule has room for "Account" on a 320dp phone; Orders lives
 * in Account. The cart carries its count, which bumps on add. Hidden on pages opened on top.
 */
@Composable
internal fun EffyTabBar(
    tabs: List<CustomerNavKey>,
    selected: CustomerNavKey,
    cartCount: Int,
    label: (CustomerNavKey) -> String,
    onSelect: (CustomerNavKey) -> Unit,
) {
    fun badgeOf(tab: CustomerNavKey) = if (tab == CustomerNavKey.Cart) cartCount else 0
    FloatingTabBar(
        count = tabs.size,
        selected = tabs.indexOf(selected).coerceAtLeast(0),
        onSelect = { onSelect(tabs[it]) },
        label = { label(tabs[it]) },
        still = !effyMotionFull(),
        description = { i ->
            val n = badgeOf(tabs[i])
            if (n > 0) "${label(tabs[i])}, $n ${if (n == 1) "item" else "items"}" else label(tabs[i])
        },
        icon = { i, tint, modifier ->
            Icon(painterResource(tabIcon(tabs[i])), contentDescription = null, tint = tint, modifier = modifier.then(Modifier.size(FloatingTabBarSize.icon)))
        },
        mark = { i, _ ->
            val n = badgeOf(tabs[i])
            if (n > 0) EffyBadge(n, Modifier.align(Alignment.TopStart).offset(x = 14.dp, y = (-8).dp).effyBump(n))
        },
    )
}

/** The whole bar's height: the room a tab's page leaves, and what a snackbar stays above. */
@Composable
internal fun customerTabBarHeight(): Dp = floatingTabBarHeight()
