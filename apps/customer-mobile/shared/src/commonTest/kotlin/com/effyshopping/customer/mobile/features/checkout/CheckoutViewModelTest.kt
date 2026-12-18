package com.effyshopping.customer.mobile.features.checkout

import com.effyshopping.customer.mobile.core.delivery.CoverageWords
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.DeliveryInstructions
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.Handover
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.InstructionsDraft
import com.effyshopping.customer.mobile.features.addresses.domain.SaveAddressInstructions
import com.effyshopping.customer.mobile.features.addresses.domain.AddAddress
import com.effyshopping.customer.mobile.features.addresses.domain.UpdateAddress
import com.effyshopping.customer.mobile.features.addresses.domain.AddressPhone
import com.effyshopping.customer.mobile.features.addresses.domain.AddressDraft
import com.effyshopping.customer.mobile.features.addresses.domain.AddressRepository
import com.effyshopping.customer.mobile.features.addresses.domain.ListAddresses
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.features.checkout.domain.CheckoutIntent
import com.effyshopping.customer.mobile.features.checkout.domain.CheckoutRepository
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryQuote
import com.effyshopping.customer.mobile.features.checkout.domain.CreateIntent
import com.effyshopping.customer.mobile.features.checkout.domain.QuoteDelivery
import com.effyshopping.customer.mobile.features.checkout.domain.PlaceOrder
import com.effyshopping.customer.mobile.features.payment.domain.PaymentHandoff
import com.effyshopping.customer.mobile.features.checkout.presentation.CheckoutUiState
import com.effyshopping.customer.mobile.features.checkout.presentation.CheckoutViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import com.effyshopping.customer.mobile.features.checkout.presentation.DeliveryFeeWords
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The checkout ViewModel: the shipping address and its quote, an optional billing address, and the hand-off to payment. */
class CheckoutViewModelTest {
    companion object {
        fun fee(vararg lines: Pair<com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeLineKind, String>, total: String) =
            com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFee(
                lines.map { com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeLine(it.first, it.second) }, total,
            )

        /** Effy delivers: the next day (18 Dec) and two later days; one fee for any of them. */
        fun effyQuote(total: String = "6.00", next: String = "2026-12-18", days: List<String> = listOf("2026-12-18", "2026-12-19", "2026-12-21")) = DeliveryQuote(
            serviced = true,
            effy = com.effyshopping.customer.mobile.features.checkout.domain.EffyDays(
                nextDay = next, cutoffAt = null, choosableDays = days,
                fee = fee(com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeLineKind.Delivery to total, total = total),
            ),
        )
    }


    // The ViewModel loads its addresses from `init` on `viewModelScope`, which dispatches to Main.
    // Without a test Main the state never leaves Loading and every assertion here reads a screen the
    // shopper would never see.
    @BeforeTest fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @AfterTest fun tearDown() = Dispatchers.resetMain()

    private fun addr(id: String, isDefault: Boolean = false) = SavedAddress(
        id = id, label = null, recipientName = "Test", phone = "0412 345 678",
        line1 = "1 Test St", line2 = null, city = "Melbourne", region = "VIC",
        postalCode = "3000", country = "AU", isDefault = isDefault,
    )

    private class FakeAddresses(private val items: List<SavedAddress>) : AddressRepository {
        override suspend fun list() = items
        override suspend fun create(draft: AddressDraft) = items.first()
        override suspend fun update(id: String, draft: AddressDraft) =
            items.first { it.id == id }.copy(phone = draft.phone, postalCode = draft.postalCode)
        override suspend fun setDefault(id: String) = items.first()
        override suspend fun delete(id: String) = Unit

        /** Every write to an address's saved instructions, in order. */
        val savedInstructions = mutableListOf<Pair<String, InstructionsDraft>>()
        override suspend fun saveInstructions(id: String, instructions: InstructionsDraft): SavedAddress {
            savedInstructions += id to instructions
            return items.first { it.id == id }.copy(defaultInstructions = instructions.toInstructions())
        }
    }

    private class FakeCheckout(
        // The quote the fake returns. An Effy quote by default, on purpose: one fee ($6.00) and the next day already
        // chosen, so the tests that are not about delivery can go straight to paying.
        private val quote: DeliveryQuote = effyQuote(),
        /** When set, the first intent is refused as "the delivery fee changed", with this quote. */
        private var feeChangedTo: DeliveryQuote? = null,
        /** When set, the first intent is refused over the delivery choice. */
        private var refusal: com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefused? = null,
        /** A quote per address: who delivers is decided from where the order is going. */
        private val quoteFor: Map<String, DeliveryQuote> = emptyMap(),
        /** When set, the first intent is refused as "a line went off sale while paying". */
        private var itemUnavailable: Boolean = false,
    ) : CheckoutRepository {
        var lastOrder: PlaceOrder? = null
        var intents = 0
        override suspend fun createIntent(order: PlaceOrder): CheckoutIntent {
            lastOrder = order
            intents += 1
            feeChangedTo?.let { feeChangedTo = null; throw com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeChanged(it) }
            refusal?.let { refusal = null; throw it }
            if (itemUnavailable) { itemUnavailable = false; throw com.effyshopping.customer.mobile.features.checkout.domain.ItemUnavailable() }
            return CheckoutIntent(
                orderId = "o1", orderNumber = "EFY-1", clientSecret = "cs",
                publishableKey = "pk", grandTotalAmount = "10.00", currency = "AUD",
            )
        }
        override suspend fun confirm(orderId: String) = true
        val quoted = mutableListOf<String>()
        override suspend fun quote(addressId: String): DeliveryQuote {
            quoted += addressId
            return quoteFor[addressId] ?: quote
        }
    }

    private fun vm(
        addresses: List<SavedAddress>,
        checkout: FakeCheckout = FakeCheckout(),
        handoff: PaymentHandoff = PaymentHandoff(),
        shown: () -> List<com.effyshopping.customer.mobile.features.checkout.domain.ShownLine> = { emptyList() },
        refreshCart: suspend () -> Unit = {},
    ): CheckoutViewModel {
        val repo = FakeAddresses(addresses)
        lastAddresses = repo
        return CheckoutViewModel(
            listAddresses = ListAddresses(repo),
            addAddress = AddAddress(repo),
            updateAddress = UpdateAddress(repo),
            createIntent = CreateIntent(checkout),
            handoff = handoff,
            quoteDelivery = QuoteDelivery(checkout),
            saveAddressInstructions = SaveAddressInstructions(repo),
            shownLines = shown,
            refreshCart = refreshCart,
        )
    }

    private fun ready(vm: CheckoutViewModel) = vm.state.value as? CheckoutUiState.Ready

    /** The address fake behind the most recent [vm] - for asserting what was (not) written back. */
    private var lastAddresses: FakeAddresses? = null

    // Address selection

    @Test
    fun `the default address is pre-selected`() = runTest {
        val vm = vm(listOf(addr("a"), addr("b", isDefault = true)))
        assertEquals("b", ready(vm)?.selectedId)
    }

    // Deterministic when nothing is marked default - a shopper must not get a different address
    // depending on read order.
    @Test
    fun `with no default it falls back to the first saved address`() = runTest {
        val vm = vm(listOf(addr("a"), addr("b")))
        assertEquals("a", ready(vm)?.selectedId)
    }

    @Test
    fun `selecting a different address is per-order only`() = runTest {
        val vm = vm(listOf(addr("a", isDefault = true), addr("b")))
        vm.select("b")

        assertEquals("b", ready(vm)?.selectedId)
        // The saved default is untouched: choosing where one order goes is not the same
        // as changing where every future order goes.
        assertTrue(ready(vm)!!.addresses.first { it.id == "a" }.isDefault)
    }

    // Billing

    @Test
    fun `billing defaults to same as shipping`() = runTest {
        val vm = vm(listOf(addr("a", isDefault = true)))
        assertTrue(ready(vm)!!.billingSameAsShipping)
        assertNull(ready(vm)!!.effectiveBillingId)
    }

    // Turning "same as shipping" back ON discards the divergent choice rather than remembering it.
    @Test
    fun `re-enabling same-as-shipping discards the divergent billing address`() = runTest {
        val vm = vm(listOf(addr("a", isDefault = true), addr("b")))
        vm.setBillingSameAsShipping(false)
        vm.selectBilling("b")
        assertEquals("b", ready(vm)?.effectiveBillingId)

        vm.setBillingSameAsShipping(true)

        assertNull(ready(vm)?.billingSelectedId)
        assertNull(ready(vm)?.effectiveBillingId)
    }

    // A billing address equal to shipping is sent as null, not as a duplicate snapshot - "same as
    // shipping" is the absence of a divergent billing address, not a copy of one.
    @Test
    fun `billing equal to shipping sends nothing`() = runTest {
        val vm = vm(listOf(addr("a", isDefault = true)))
        vm.setBillingSameAsShipping(false)
        vm.selectBilling("a")

        assertNull(ready(vm)?.effectiveBillingId)
    }

    // Paying

    // A diverged billing address must be chosen before paying.
    @Test
    fun `paying without a chosen billing address is refused`() = runTest {
        val vm = vm(listOf(addr("a", isDefault = true)))
        vm.setBillingSameAsShipping(false)

        vm.payNow()

        assertFalse(ready(vm)!!.paying)
        assertEquals("Choose a billing address.", ready(vm)?.error)
    }

    /** Creating the intent hands off to Effy's payment screen. */
    @Test
    fun `paying hands the created intent to the payment screen`() = runTest {
        val handoff = PaymentHandoff()
        val vm = vm(listOf(addr("a", isDefault = true)), handoff = handoff)

        vm.payNow()

        assertEquals("o1", handoff.pending?.orderId)
        assertEquals("cs", handoff.pending?.clientSecret)
        assertTrue(ready(vm)!!.handedOffToPayment)
        // The busy state is cleared on the way out. Leaving it set means a shopper who backs out of
        // payment returns to a checkout whose pay button is stuck spinning.
        assertFalse(ready(vm)!!.paying)
    }

    /**
     * The one-shot must disarm, or backing out of payment re-fires it and bounces the shopper straight
     * back in - with no way out but the app switcher.
     */
    @Test
    fun `the handoff signal is consumed once`() = runTest {
        val vm = vm(listOf(addr("a", isDefault = true)))
        vm.payNow()
        assertTrue(ready(vm)!!.handedOffToPayment)

        vm.handoffConsumed()

        assertFalse(ready(vm)!!.handedOffToPayment)
    }

    @Test
    fun `paying with no address at all is refused`() = runTest {
        val vm = vm(emptyList())

        vm.payNow()

        assertEquals("Add a delivery address to continue.", ready(vm)?.error)
    }

    // Delivery quote

    @Test
    fun `the selected address is quoted on entry`() = runTest {
        val vm = vm(listOf(addr("a", isDefault = true)))
        val s = ready(vm)!!
        assertTrue(s.serviced)
        assertEquals("6.00", s.deliveryFee?.totalAmount)
    }

    @Test
    fun `an unserviceable address blocks pay with one reason`() = runTest {
        val unserviced = FakeCheckout(quote = DeliveryQuote.Unserviced)
        val vm = vm(listOf(addr("a", isDefault = true)), checkout = unserviced)

        assertFalse(ready(vm)!!.serviced)
        vm.payNow()

        assertFalse(ready(vm)!!.paying)
        // The one refusal sentence, the same the address book and the website show.
        assertEquals(CoverageWords.REFUSAL, ready(vm)?.error)
        assertNull(unserviced.lastOrder) // never reached placement
    }

    // One delivery fee for the order


    @Test
    fun `077 - a delivery fee that changed is shown, nothing is paid, and paying again sends the new total`() = runTest {
        // $1.50 dearer: a new fee plan went live between the quote and the pay button.
        val checkout = FakeCheckout(quote = effyQuote(), feeChangedTo = effyQuote(total = "7.50"))
        val handoff = PaymentHandoff()
        val vm = vm(listOf(addr("a", isDefault = true)), checkout = checkout, handoff = handoff)
        vm.chooseDay("2026-12-19")
        assertEquals("6.00", ready(vm)?.deliveryFee?.totalAmount)

        vm.payNow()
        val s = ready(vm)!!
        assertEquals(DeliveryFeeWords.FEE_CHANGED, s.error)
        // The day is still the one chosen; the fee is the new one.
        assertEquals("2026-12-19", s.day?.date)
        assertEquals("7.50", s.deliveryFee?.totalAmount)
        assertFalse(s.handedOffToPayment)

        vm.payNow()
        assertEquals(2, checkout.intents)
        assertEquals("7.50", checkout.lastOrder?.shownDeliveryAmount)
        assertTrue(ready(vm)!!.handedOffToPayment)
    }

    @Test
    fun `133 - the lines on screen go with payment, and a line that went off sale is re-read, nothing paid, and paid again`() = runTest {
        var showing = listOf(
            com.effyshopping.customer.mobile.features.checkout.domain.ShownLine("v1", 4),
        )
        var cartReads = 0
        val checkout = FakeCheckout(itemUnavailable = true)
        val vm = vm(
            listOf(addr("a", isDefault = true)), checkout = checkout,
            shown = { showing },
            refreshCart = { cartReads += 1; showing = listOf(com.effyshopping.customer.mobile.features.checkout.domain.ShownLine("v1", 2)) },
        )

        vm.payNow()
        val s = ready(vm)!!
        assertEquals(com.effyshopping.customer.mobile.features.checkout.presentation.CheckoutWords.ITEM_UNAVAILABLE, s.error)
        assertFalse(s.handedOffToPayment)
        assertFalse(s.paying)
        assertEquals(1, cartReads)
        assertEquals(4, checkout.lastOrder?.shownLines?.single()?.quantity)

        vm.payNow()
        assertEquals(2, checkout.intents)
        assertEquals(2, checkout.lastOrder?.shownLines?.single()?.quantity)
        assertTrue(ready(vm)!!.handedOffToPayment)
    }

    // 133: the delivery day, and a courier to accept

    private fun courierQuote() = DeliveryQuote(
        serviced = true,
        courier = com.effyshopping.customer.mobile.features.checkout.domain.CourierDelivery(
            estimate = "usually 3-5 business days",
            fee = fee(com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeLineKind.Courier to "9.00", total = "9.00"),
        ),
    )
    private val effyType = com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType.EFFY
    private val courierType = com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType.COURIER
    private fun day(date: String, choice: com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoice) =
        com.effyshopping.customer.mobile.features.checkout.domain.ChosenDay(date, choice)
    private val NEXT = com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoice.NEXT
    private val CHOSEN = com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoice.CHOSEN

    @Test
    fun `an Effy order starts on the next day, kept, and says so on the intent with the total shown`() = runTest {
        val checkout = FakeCheckout(quote = effyQuote())
        val vm = vm(listOf(addr("a", isDefault = true)), checkout = checkout)
        val s = ready(vm)!!
        assertEquals(effyType, s.quote?.deliveryType)
        assertEquals(day("2026-12-18", NEXT), s.day)
        assertEquals(true, s.deliveryChosen)
        assertEquals("6.00", s.deliveryFee?.totalAmount)
        vm.payNow()
        val sent = checkout.lastOrder!!
        assertEquals(effyType, sent.deliveryType)
        assertEquals(day("2026-12-18", NEXT), sent.deliveryDay)
        assertEquals("6.00", sent.shownDeliveryAmount)
        assertFalse(sent.courierAccepted)
    }

    @Test
    fun `a later day is sent as chosen, for the same fee - and the day sheet closes`() = runTest {
        val checkout = FakeCheckout(quote = effyQuote())
        val vm = vm(listOf(addr("a", isDefault = true)), checkout = checkout)
        vm.setChoosingDay(true)
        assertTrue(ready(vm)!!.choosingDay)
        vm.chooseDay("2026-12-21")
        assertFalse(ready(vm)!!.choosingDay)
        assertEquals("6.00", ready(vm)?.deliveryFee?.totalAmount)
        vm.payNow()
        assertEquals(day("2026-12-21", CHOSEN), checkout.lastOrder?.deliveryDay)
    }

    @Test
    fun `the choice survives a refusal that is not about the day`() = runTest {
        val checkout = FakeCheckout(quote = effyQuote(), feeChangedTo = effyQuote())
        val vm = vm(listOf(addr("a", isDefault = true)), checkout = checkout)
        vm.chooseDay("2026-12-21")
        vm.payNow()
        assertEquals(day("2026-12-21", CHOSEN), ready(vm)?.day)
        vm.payNow()
        assertEquals(2, checkout.intents)
        assertEquals("2026-12-21", checkout.lastOrder?.deliveryDay?.date)
    }

    @Test
    fun `changing the address drops a chosen day - the new address starts on its own next day`() = runTest {
        val vm = vm(listOf(addr("home", isDefault = true), addr("work")), checkout = FakeCheckout(quote = effyQuote()))
        vm.chooseDay("2026-12-21")
        vm.select("work")
        assertEquals(day("2026-12-18", NEXT), ready(vm)?.day)
    }

    @Test
    fun `a courier order is accepted before it can be paid, and sends the acceptance and no day`() = runTest {
        val checkout = FakeCheckout(quote = courierQuote())
        val vm = vm(listOf(addr("far", isDefault = true)), checkout = checkout)
        val s = ready(vm)!!
        assertEquals(courierType, s.quote?.deliveryType)
        assertNull(s.effy)
        assertEquals(false, s.deliveryChosen)
        assertEquals("9.00", s.deliveryFee?.totalAmount)
        vm.payNow()
        assertEquals(0, checkout.intents)
        vm.setCourierAccepted(true)
        vm.payNow()
        val sent = checkout.lastOrder!!
        assertEquals(courierType, sent.deliveryType)
        assertTrue(sent.courierAccepted)
        assertNull(sent.deliveryDay)
        assertEquals("9.00", sent.shownDeliveryAmount)
        assertEquals(true, ready(vm)?.handedOffToPayment)
    }

    /**
     * A serviced quote with neither Effy days nor a courier cannot be paid for. It is a server fault (a serviced address
     * always answers one or the other); the app must not turn it into an order with no day and no delivery charge.
     */
    @Test
    fun `a serviced quote that offers nothing cannot be paid for`() = runTest {
        val broken = FakeCheckout(quote = DeliveryQuote(serviced = true))
        val vm = vm(listOf(addr("a", isDefault = true)), checkout = broken)
        assertNull(ready(vm)?.quote?.deliveryType)
        assertEquals(false, ready(vm)?.deliveryChosen)
        assertNull(ready(vm)?.deliveryFee)
        vm.payNow()
        assertEquals(0, broken.intents)
    }

    @Test
    fun `changing the address re-decides everything - the day is gone and the fee follows the address`() = runTest {
        val checkout = FakeCheckout(quoteFor = mapOf("home" to effyQuote(), "far" to courierQuote()))
        val vm = vm(listOf(addr("home", isDefault = true), addr("far")), checkout = checkout)
        vm.chooseDay("2026-12-21")
        assertEquals("6.00", ready(vm)?.deliveryFee?.totalAmount)

        vm.select("far")
        val far = ready(vm)!!
        assertNull(far.day)
        assertNotNull(far.courier)
        assertEquals("9.00", far.deliveryFee?.totalAmount)
        vm.setCourierAccepted(true)
        vm.payNow()
        assertEquals("far", checkout.lastOrder?.addressId)
        assertEquals(courierType, checkout.lastOrder?.deliveryType)
        assertNull(checkout.lastOrder?.deliveryDay)

        vm.select("home")
        assertEquals(listOf("home", "far", "home"), checkout.quoted)
        assertEquals(false, ready(vm)?.courierAccepted)
        assertEquals(day("2026-12-18", NEXT), ready(vm)?.day)
    }

    @Test
    fun `who delivers changed under the shopper - nothing is paid, they are told, and the new section is shown`() = runTest {
        val checkout = FakeCheckout(
            quote = effyQuote(),
            refusal = com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefused(
                com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefusal.DeliveryTypeChanged, courierQuote(),
            ),
        )
        val vm = vm(listOf(addr("a", isDefault = true)), checkout = checkout)
        vm.payNow()

        val s = ready(vm)!!
        assertEquals(com.effyshopping.customer.mobile.features.checkout.presentation.DeliveryTypeWords.TYPE_CHANGED, s.error)
        assertEquals(false, s.handedOffToPayment)
        assertEquals(false, s.paying)
        assertNull(s.day)
        assertNotNull(s.courier)
        // Accepting and pressing pay again buys what is now on the screen.
        vm.setCourierAccepted(true)
        vm.payNow()
        assertEquals(2, checkout.intents)
        assertEquals(courierType, checkout.lastOrder?.deliveryType)
        assertEquals("9.00", checkout.lastOrder?.shownDeliveryAmount)
    }

    // Delivery instructions

    private val sideGate = DeliveryInstructions(Handover.LeaveAtDoor, "Side gate")

    private fun home() = addr("a", isDefault = true).copy(defaultInstructions = sideGate)

    @Test
    fun `saying nothing sends no instructions`() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(addr("a", isDefault = true)), checkout)
        vm.payNow()
        assertNull(checkout.lastOrder!!.deliveryInstructions)
    }

    @Test
    fun `a choice and a note are sent with the order`() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(addr("a", isDefault = true)), checkout)
        vm.setInstructions(InstructionsDraft(Handover.MeetAtDoor, "  Ring twice  "))
        vm.payNow()
        assertEquals(DeliveryInstructions(Handover.MeetAtDoor, "Ring twice"), checkout.lastOrder!!.deliveryInstructions)
    }

    /** FR-013. */
    @Test
    fun `the selected address's saved instructions are prefilled`() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(home()), checkout)
        assertEquals(InstructionsDraft(Handover.LeaveAtDoor, "Side gate"), ready(vm)!!.instructions)
        assertFalse(ready(vm)!!.instructionsDiffer)
        vm.payNow()
        assertEquals(sideGate, checkout.lastOrder!!.deliveryInstructions)
        assertTrue(lastAddresses!!.savedInstructions.isEmpty())
    }

    /** ⚠ FR-014 - an override is for THIS order; the address keeps what it had. */
    @Test
    fun `editing for one order does not write to the address`() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(home()), checkout)
        vm.setInstructions(InstructionsDraft(Handover.LeaveAtDoor, "Front door today"))
        assertTrue(ready(vm)!!.instructionsDiffer)
        vm.payNow()
        assertEquals("Front door today", checkout.lastOrder!!.deliveryInstructions!!.note)
        assertTrue(lastAddresses!!.savedInstructions.isEmpty())
    }

    @Test
    fun `asking to save writes the address after the order accepted the instructions`() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(addr("a", isDefault = true)), checkout)
        vm.setInstructions(InstructionsDraft(note = "Reception"))
        vm.setSaveInstructions(true)
        vm.payNow()
        assertEquals(listOf("a" to InstructionsDraft(note = "Reception")), lastAddresses!!.savedInstructions)
        assertEquals("Reception", ready(vm)!!.addresses.first().defaultInstructions!!.note)
        assertFalse(ready(vm)!!.saveInstructions)
    }

    /** ⚠ FR-015 - a note is about a place. Typed text does not follow the shopper to another address. */
    @Test
    fun `switching address replaces the draft and resets the save choice`() = runTest {
        val vm = vm(listOf(home(), addr("b")))
        vm.setInstructions(InstructionsDraft(Handover.LeaveAtDoor, "typed for home"))
        vm.setSaveInstructions(true)

        vm.select("b")
        assertEquals(InstructionsDraft(), ready(vm)!!.instructions)
        assertFalse(ready(vm)!!.saveInstructions)

        vm.select("a")
        assertEquals(InstructionsDraft(Handover.LeaveAtDoor, "Side gate"), ready(vm)!!.instructions)
    }

    @Test
    fun `clearing a prefilled default sends nothing - not the saved default`() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(home()), checkout)
        vm.setInstructions(InstructionsDraft())
        vm.payNow()
        assertNull(checkout.lastOrder!!.deliveryInstructions)
        assertTrue(lastAddresses!!.savedInstructions.isEmpty())
    }

    // The driver calls the delivery address's phone

    @Test
    fun an_address_with_no_phone_blocks_pay_and_says_why() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(addr("a1", isDefault = true).copy(phone = null)), checkout)
        val s = ready(vm)!!
        assertTrue(s.phoneNeeded)

        vm.payNow()

        assertEquals(AddressPhone.NEEDED, ready(vm)!!.error)
        assertEquals(0, checkout.intents)
    }

    @Test
    fun adding_the_phone_edits_that_address_and_then_pays_to_it() = runTest {
        val checkout = FakeCheckout()
        val vm = vm(listOf(addr("a1", isDefault = true).copy(phone = null)), checkout)

        vm.openAddPhone()
        val sheet = ready(vm)!!.sheet!!
        assertEquals("a1", sheet.editingId)
        vm.onSheetFormChange(sheet.form.copy(phone = "0412 345 678"))
        vm.submitAddress()

        val s = ready(vm)!!
        assertEquals(null, s.sheet)
        assertFalse(s.phoneNeeded)
        assertEquals("0412 345 678", s.addresses.single().phone)

        vm.payNow()
        assertEquals(1, checkout.intents)
        assertEquals("a1", checkout.lastOrder?.addressId)
    }

    @Test
    fun the_add_phone_sheet_refuses_something_that_is_not_a_phone_number() = runTest {
        val vm = vm(listOf(addr("a1", isDefault = true).copy(phone = null)))
        vm.openAddPhone()
        vm.onSheetFormChange(ready(vm)!!.sheet!!.form.copy(phone = "12345"))
        vm.submitAddress()

        assertEquals(AddressPhone.INVALID, ready(vm)!!.sheet?.fieldErrors?.get("phone"))
    }
}
