package com.effyshopping.customer.mobile.core.nav

import androidx.compose.runtime.mutableStateOf
import androidx.navigation3.runtime.NavBackStack
import androidx.navigation3.runtime.NavKey
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The four-tab bar (Home · Search · Cart · Account; Orders is a page in Account).
 *
 * Three rules: the cart is a TAB (every way into it selects the tab, so it has one back stack and one
 * place in the bar), and tapping the tab you are already in returns it to its root (the iOS
 * convention), and every way to the orders opens them in Account. Everything else about the per-tab stacks is unchanged and covered by
 * [CustomerNavStateTest].
 */
class TabNavigationTest {

    private fun state(active: CustomerNavKey = CustomerNavKey.Home) = CustomerNavState(
        stacks = CUSTOMER_TAB_ROOTS.associateWith { NavBackStack<NavKey>(it) },
        activeTabState = mutableStateOf(active),
    )

    @Test
    fun `the cart is a tab root, between Search and Account`() {
        val i = CUSTOMER_TAB_ROOTS.indexOf(CustomerNavKey.Cart)
        assertTrue(i >= 0, "Cart must be a tab root")
        assertEquals(CustomerNavKey.Search, CUSTOMER_TAB_ROOTS[i - 1])
        assertEquals(CustomerNavKey.Account, CUSTOMER_TAB_ROOTS[i + 1])
    }

    @Test
    fun `orders open in Account, the order on top of the list`() {
        val nav = state(active = CustomerNavKey.Search)
        nav.push(CustomerNavKey.Product("p1"))

        nav.openOrders("o1")

        assertEquals(CustomerNavKey.Account, nav.activeTab)
        assertEquals(
            listOf<NavKey>(CustomerNavKey.Account, CustomerNavKey.Orders, CustomerNavKey.OrderDetail("o1")),
            nav.currentStack.toList(),
        )
        assertFalse(nav.showBottomBar)
        nav.selectTab(CustomerNavKey.Search)
        assertEquals(CustomerNavKey.Search, nav.current, "the tab left behind is returned to its root")
    }

    @Test
    fun `opening the cart from a product keeps the product where the shopper left it`() {
        val nav = state(active = CustomerNavKey.Home)
        nav.push(CustomerNavKey.Product("p1"))

        nav.selectTab(CustomerNavKey.Cart)
        assertEquals(CustomerNavKey.Cart, nav.current)
        assertTrue(nav.showBottomBar, "the cart tab's root shows the bar")

        nav.selectTab(CustomerNavKey.Home)
        assertEquals(CustomerNavKey.Product("p1"), nav.current, "Home's history survives the trip to the cart")
    }

    @Test
    fun `tapping the active tab returns it to its root`() {
        val nav = state(active = CustomerNavKey.Cart)
        nav.push(CustomerNavKey.Checkout)
        assertFalse(nav.showBottomBar)

        nav.tapTab(CustomerNavKey.Cart)

        assertEquals(listOf<NavKey>(CustomerNavKey.Cart), nav.currentStack.toList())
        assertTrue(nav.showBottomBar)
    }

    @Test
    fun `tapping another tab switches without touching either stack`() {
        val nav = state(active = CustomerNavKey.Home)
        nav.push(CustomerNavKey.Product("p1"))

        nav.tapTab(CustomerNavKey.Cart)
        assertEquals(CustomerNavKey.Cart, nav.activeTab)

        nav.tapTab(CustomerNavKey.Home)
        assertEquals(CustomerNavKey.Product("p1"), nav.current, "switching tabs is not a reset")
    }

    @Test
    fun `the order confirmation ends the flow - no tab bar, and leaving it puts the cart back`() {
        val nav = state(active = CustomerNavKey.Cart)
        nav.push(CustomerNavKey.Checkout)
        nav.push(CustomerNavKey.Payment)

        // Paid: the confirmation replaces the Cart tab's stack (CustomerShell's onPaid).
        nav.resetTo(CustomerNavKey.Receipt("o1"))
        assertFalse(nav.showBottomBar, "the end of the ordering flow, not a tab's page")
        assertFalse(nav.isTabPage(CustomerNavKey.Receipt("o1").toString()))

        // Back (or Keep shopping): Home, and the Cart tab is its own page again.
        nav.leaveToHome()
        assertEquals(CustomerNavKey.Home, nav.activeTab)
        nav.selectTab(CustomerNavKey.Cart)
        assertEquals(listOf<NavKey>(CustomerNavKey.Cart), nav.currentStack.toList())
        assertTrue(nav.showBottomBar)
        assertTrue(nav.isTabPage(CustomerNavKey.Cart.toString()))
    }
}
