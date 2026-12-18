package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.features.addresses.domain.AddAddress
import com.effyshopping.customer.mobile.features.addresses.domain.UpdateAddress
import com.effyshopping.customer.mobile.features.addresses.domain.AddressDraft
import com.effyshopping.customer.mobile.features.addresses.domain.AddressRepository
import com.effyshopping.customer.mobile.features.addresses.domain.ListAddresses
import com.effyshopping.customer.mobile.features.addresses.domain.SaveAddressInstructions
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.features.checkout.data.deliveryRefusalOrNull
import com.effyshopping.customer.mobile.features.checkout.domain.CheckoutIntent
import com.effyshopping.customer.mobile.features.checkout.domain.CheckoutRepository
import com.effyshopping.customer.mobile.features.checkout.domain.CreateIntent
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefusal
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefused
import com.effyshopping.customer.mobile.features.checkout.domain.ChosenDay
import com.effyshopping.customer.mobile.features.checkout.domain.CourierDelivery
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoice
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType
import com.effyshopping.customer.mobile.features.checkout.domain.EffyDays
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFee
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeLine
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeLineKind
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryQuote
import com.effyshopping.customer.mobile.features.checkout.domain.PlaceOrder
import com.effyshopping.customer.mobile.features.checkout.domain.QuoteDelivery
import com.effyshopping.customer.mobile.features.checkout.presentation.CheckoutUiState
import com.effyshopping.customer.mobile.features.checkout.presentation.CheckoutViewModel
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.InstructionsDraft
import com.effyshopping.customer.mobile.features.payment.domain.PaymentHandoff
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * 133: the order's day and the courier's acceptance through refusals - the app never moves the shopper to a day they did
 * not see without telling them, never carries a chosen day that has gone, and keeps a later day they chose while it is
 * still offered. Choosing is covered in `CheckoutViewModelTest`.
 */
class DeliveryChoiceTest {

    @BeforeTest fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private val address = SavedAddress(
        id = "a", label = null, recipientName = "Test", phone = "0412 345 678", line1 = "1 Test St", line2 = null,
        city = "Melbourne", region = "VIC", postalCode = "3000", country = "AU", isDefault = true,
    )

    private val fee = DeliveryFee(listOf(DeliveryFeeLine(DeliveryFeeLineKind.Delivery, "6.00")), "6.00")

    /** Effy delivers: the next day and the days the shopper may choose instead. */
    private fun quote(next: String = "2026-12-18", days: List<String> = listOf("2026-12-18", "2026-12-19", "2026-12-21")) =
        DeliveryQuote(serviced = true, effy = EffyDays(nextDay = next, cutoffAt = null, choosableDays = days, fee = fee))

    private val courierQuote = DeliveryQuote(
        serviced = true,
        courier = CourierDelivery("usually 3-5 business days", DeliveryFee(listOf(DeliveryFeeLine(DeliveryFeeLineKind.Courier, "9.00")), "9.00")),
    )

    private class Addresses(private val a: SavedAddress) : AddressRepository {
        override suspend fun list() = listOf(a)
        override suspend fun create(draft: AddressDraft) = a
        override suspend fun update(id: String, draft: AddressDraft) = a
        override suspend fun setDefault(id: String) = a
        override suspend fun delete(id: String) = Unit
        override suspend fun saveInstructions(id: String, instructions: InstructionsDraft) = a
    }

    private class Checkout(var quote: DeliveryQuote) : CheckoutRepository {
        val orders = mutableListOf<PlaceOrder>()
        var refuseWith: DeliveryChoiceRefused? = null
        var quoteCalls = 0

        override suspend fun createIntent(order: PlaceOrder): CheckoutIntent {
            orders += order
            refuseWith?.let { refuseWith = null; throw it }
            return CheckoutIntent(orderId = "o1", orderNumber = "EFY-1", clientSecret = "cs", publishableKey = "pk", grandTotalAmount = "21.00", currency = "AUD")
        }
        override suspend fun confirm(orderId: String) = true
        override suspend fun quote(addressId: String): DeliveryQuote {
            quoteCalls += 1
            return quote
        }
    }

    private fun vm(checkout: Checkout, handoff: PaymentHandoff = PaymentHandoff()): CheckoutViewModel {
        val repo = Addresses(address)
        return CheckoutViewModel(
            listAddresses = ListAddresses(repo),
            addAddress = AddAddress(repo),
            updateAddress = UpdateAddress(repo),
            createIntent = CreateIntent(checkout),
            handoff = handoff,
            quoteDelivery = QuoteDelivery(checkout),
            saveAddressInstructions = SaveAddressInstructions(repo),
        )
    }

    private fun ready(vm: CheckoutViewModel) = assertNotNull(vm.state.value as? CheckoutUiState.Ready)

    @Test
    fun `the order starts on the next day, kept - ready to pay`() = runTest {
        val checkout = Checkout(quote())
        val vm = vm(checkout)
        assertEquals(ChosenDay("2026-12-18", DeliveryChoice.NEXT), ready(vm).day)
        assertTrue(ready(vm).deliveryChosen)
        vm.payNow()
        val order = checkout.orders.single()
        assertEquals(DeliveryType.EFFY, order.deliveryType)
        assertEquals(ChosenDay("2026-12-18", DeliveryChoice.NEXT), order.deliveryDay)
        assertFalse(order.courierAccepted)
    }

    @Test
    fun `a day that filled is refused - the day sheet opens on the fresh days, and the full day is gone`() = runTest {
        val checkout = Checkout(quote())
        val handoff = PaymentHandoff()
        val vm = vm(checkout, handoff)
        vm.chooseDay("2026-12-21")
        assertEquals(ChosenDay("2026-12-21", DeliveryChoice.CHOSEN), ready(vm).day)

        checkout.refuseWith = DeliveryChoiceRefused(DeliveryChoiceRefusal.DayFull, quote(days = listOf("2026-12-18", "2026-12-19")))
        vm.payNow()

        val s = ready(vm)
        assertEquals(ChosenDay("2026-12-18", DeliveryChoice.NEXT), s.day) // back on the next day, never another chosen one
        assertTrue(s.choosingDay)
        assertFalse(s.handedOffToPayment)
        assertEquals("That day is now full. Please choose another day.", s.error)
        assertEquals(listOf("2026-12-18", "2026-12-19"), s.effy!!.choosableDays)
    }

    @Test
    fun `a later day still offered survives a re-quote, and the next day follows the quote`() = runTest {
        val checkout = Checkout(quote())
        val vm = vm(checkout)
        vm.chooseDay("2026-12-21")
        checkout.refuseWith = DeliveryChoiceRefused(DeliveryChoiceRefusal.DeliveryDayChanged, quote(next = "2026-12-19", days = listOf("2026-12-19", "2026-12-21")))
        vm.payNow()
        assertEquals(ChosenDay("2026-12-21", DeliveryChoice.CHOSEN), ready(vm).day)
        assertEquals("Your delivery day has changed. Please check it before paying.", ready(vm).error)
    }

    @Test
    fun `a day the quote does not offer cannot be chosen`() = runTest {
        val vm = vm(Checkout(quote()))
        vm.chooseDay("2026-12-20")
        assertEquals(ChosenDay("2026-12-18", DeliveryChoice.NEXT), ready(vm).day)
    }

    @Test
    fun `a courier order waits for acceptance, sends it, and sends no day`() = runTest {
        val checkout = Checkout(courierQuote)
        val vm = vm(checkout)
        assertFalse(ready(vm).deliveryChosen)
        vm.payNow()
        assertTrue(checkout.orders.isEmpty())
        assertEquals("Accept courier delivery to continue.", ready(vm).error)
        vm.setCourierAccepted(true)
        vm.payNow()
        val order = checkout.orders.single()
        assertEquals(DeliveryType.COURIER, order.deliveryType)
        assertTrue(order.courierAccepted)
        assertNull(order.deliveryDay)
    }

    @Test
    fun `who delivers changed - acceptance is not carried to what is now shown`() = runTest {
        val checkout = Checkout(courierQuote)
        val vm = vm(checkout)
        vm.setCourierAccepted(true)
        checkout.refuseWith = DeliveryChoiceRefused(DeliveryChoiceRefusal.DeliveryTypeChanged, courierQuote)
        vm.payNow()
        assertFalse(ready(vm).courierAccepted)
        assertFalse(ready(vm).deliveryChosen)
    }

    @Test
    fun `a refusal without fresh options asks for them`() = runTest {
        val checkout = Checkout(quote())
        checkout.refuseWith = DeliveryChoiceRefused(DeliveryChoiceRefusal.DeliveryDayChanged, null)
        val vm = vm(checkout)
        val before = checkout.quoteCalls
        vm.payNow()
        assertEquals(before + 1, checkout.quoteCalls)
    }

    @Test
    fun `no delivery day is said in its own words`() = runTest {
        val vm = vm(Checkout(DeliveryQuote(serviced = false, refusal = com.effyshopping.customer.mobile.features.checkout.domain.DeliveryRefusal.NoDeliveryDay)))
        vm.payNow()
        assertEquals("Sorry, there's no delivery day available right now.", ready(vm).error)
    }

    // ── The wire ────────────────────────────────────────────────────────────────────────────────────

    @Test
    fun `the server's refusal decodes, with its fresh quote`() {
        val wire = """{"type":"https://effyshopping.com/problems/conflict","title":"Conflict","status":409,"code":"day_full","quote":${DeliveryWireContractTest.DELIVERY_QUOTE_WIRE}}"""
        val refused = assertNotNull(deliveryRefusalOrNull(wire))
        assertEquals(DeliveryChoiceRefusal.DayFull, refused.reason)
        assertEquals("2026-08-24", refused.quote?.effy?.nextDay)
    }

    @Test
    fun `any other conflict is not mistaken for a delivery refusal`() {
        assertNull(deliveryRefusalOrNull("""{"type":"https://effyshopping.com/problems/conflict","title":"Conflict","status":409}"""))
        assertNull(deliveryRefusalOrNull("""{"title":"Conflict","status":409,"code":"promotion_changed"}"""))
        assertNull(deliveryRefusalOrNull("not json"))
    }
}
