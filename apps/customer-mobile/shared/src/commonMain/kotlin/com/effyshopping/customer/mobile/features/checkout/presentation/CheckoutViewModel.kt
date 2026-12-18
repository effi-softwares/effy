package com.effyshopping.customer.mobile.features.checkout.presentation

import com.effyshopping.customer.mobile.core.delivery.CoverageWords
import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.InstructionsDraft
import com.effyshopping.customer.mobile.features.addresses.domain.SaveAddressInstructions
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.effyshopping.customer.mobile.features.addresses.domain.AddAddress
import com.effyshopping.customer.mobile.features.addresses.domain.ListAddresses
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.features.addresses.domain.AddressPhone
import com.effyshopping.customer.mobile.features.addresses.domain.UpdateAddress
import com.effyshopping.customer.mobile.features.addresses.presentation.toForm
import com.effyshopping.customer.mobile.features.addresses.presentation.AddressForm
import com.effyshopping.customer.mobile.features.addresses.presentation.toDraft
import com.effyshopping.customer.mobile.features.addresses.presentation.validate
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefusal
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryChoiceRefused
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryFeeChanged
import com.effyshopping.customer.mobile.features.checkout.domain.PromotionsChanged
import com.effyshopping.customer.mobile.features.checkout.domain.ShownLine
import com.effyshopping.customer.mobile.features.checkout.domain.ItemUnavailable
import com.effyshopping.customer.mobile.features.checkout.domain.PhoneRequired
import com.effyshopping.customer.mobile.features.checkout.domain.ChosenDay
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryRefusal
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryType
import com.effyshopping.customer.mobile.features.checkout.domain.EffyDays
import com.effyshopping.customer.mobile.features.checkout.domain.DeliveryQuote
import com.effyshopping.customer.mobile.features.checkout.domain.CreateIntent
import com.effyshopping.customer.mobile.features.checkout.domain.PlaceOrder
import com.effyshopping.customer.mobile.features.checkout.domain.PointsRefusal
import com.effyshopping.customer.mobile.features.checkout.domain.PointsRefused
import com.effyshopping.customer.mobile.features.payment.domain.PaymentHandoff
import com.effyshopping.customer.mobile.features.checkout.domain.QuoteDelivery
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** Which selection an open add-address sheet fills once saved. */
enum class AddressTarget { SHIPPING, BILLING }

/**
 * The open address sheet at checkout - reuses the 022 [AddressForm] + shared validation. [editingId] null adds an
 * address; set, it edits that saved address (adding the phone the driver needs).
 */
data class CheckoutAddressSheet(
    val target: AddressTarget,
    val form: AddressForm = AddressForm(),
    val editingId: String? = null,
    val fieldErrors: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
)

sealed interface CheckoutUiState {
    data object Loading : CheckoutUiState

    /**
     * The checkout state: the shipping address is [selectedId] over the saved addresses, and [quote] is
     * its delivery quote. Billing defaults to the shipping address ([billingSameAsShipping]); turned off,
     * the customer picks [billingSelectedId] from the same list, and turning it back on discards that.
     * [sheet] is the add-address form when open.
     */
    data class Ready(
        val addresses: List<SavedAddress>,
        val selectedId: String?,
        val billingSameAsShipping: Boolean = true,
        val billingSelectedId: String? = null,
        val sheet: CheckoutAddressSheet? = null,
        val paying: Boolean = false,
        val error: String? = null,
        /**
         * A one-shot signal that the intent exists and the payment screen should open. Consumed
         * by the screen via [CheckoutViewModel.handoffConsumed].
         *
         * A one-shot, and not a terminal `Placed`-style state, because payment is now a screen the
         * shopper can come back from. A sticky flag would re-fire the moment they returned and bounce
         * them into payment again, with no way out but the app switcher.
         */
        val handedOffToPayment: Boolean = false,
        // The delivery quote for the selected address (null while none/loading) and whether it is being
        // fetched. serviced=false ⇒ nobody delivers there.
        val quote: DeliveryQuote? = null,
        val quoting: Boolean = false,
        /**
         * 133: the order's day - the quote's next delivery day unless the shopper chose a later one. Lives here so it
         * survives the hand-off to payment and a failed payment; reset when the address changes.
         */
        val day: ChosenDay? = null,
        /** 133: the shopper accepted courier delivery. Reset when the address or who delivers changes. */
        val courierAccepted: Boolean = false,
        /** The day sheet is open ("Choose another day"); opened again by a refused day. */
        val choosingDay: Boolean = false,
        /**
         * What the shopper tells the driver. Starts from the selected address's saved default and
         * lives here, not in the control, so it survives the hand-off to payment and a failed payment.
         */
        val instructions: InstructionsDraft = InstructionsDraft(),
        /**
         * "save to this address". Off by default and reset whenever the address changes:
         * editing instructions for one order must never rewrite the saved default unasked.
         */
        val saveInstructions: Boolean = false,
        /** Pay with points? OFF until the shopper turns it on (operator, 2026-12-03); on, the most they can (FR-012). */
        val usePoints: Boolean = false,
        /**
         * A one-shot: points paid for the whole order, which is already placed. The screen opens
         * its receipt and disarms this via [CheckoutViewModel.placedConsumed].
         */
        val placedWithPoints: String? = null,
    ) : CheckoutUiState {
        /** The points control is shown only when the quote says the shopper has points. */
        val points get() = quote?.points?.takeIf { serviced }

        /** What the selected address has saved - to tell "using my default" from "changed for this order". */
        val savedInstructions: InstructionsDraft
            get() = InstructionsDraft.from(addresses.firstOrNull { it.id == selectedId }?.defaultInstructions)

        /** The save choice is offered only when there is something the address does not already hold. */
        val instructionsDiffer: Boolean get() = !instructions.sameAs(savedInstructions)

        /** The billing id to send: only when diverged and different from shipping; else null. */
        val effectiveBillingId: String?
            get() = billingSelectedId?.takeIf { !billingSameAsShipping && it != selectedId }

        /** The chosen delivery address has no phone a driver can call. Pay is blocked until it is added. */
        val phoneNeeded: Boolean
            get() = addresses.firstOrNull { it.id == selectedId }?.let { !AddressPhone.callable(it.phone) } == true

        /** Serviced ⇔ a quote came back for a served address. Pay is blocked otherwise. */
        val serviced: Boolean get() = quote?.serviced == true

        /** Effy's days for this order; null when a courier delivers or nobody does. */
        val effy: EffyDays? get() = quote?.effy?.takeIf { serviced }

        /** Set when a courier delivers this order; the shopper accepts it. */
        val courier get() = quote?.courier?.takeIf { serviced }

        /** Delivery is settled: an Effy order has its day, a courier order has been accepted. */
        val deliveryChosen: Boolean
            get() = if (courier != null) courierAccepted else effy != null && day != null

        /** The order's one delivery charge, as the server priced it - the same whichever day. */
        val deliveryFee get() = quote?.fee
    }

}

/**
 * The checkout ViewModel. The platform's cart is authoritative (the sign-in merge happens once, in
 * `SessionManager`), so entry loads the saved addresses, pre-selects the default and fetches its quote. The
 * client never sends a fee, and billing never affects the amount. Immutable [CheckoutUiState] over a
 * `MutableStateFlow`.
 */
class CheckoutViewModel(
    private val listAddresses: ListAddresses,
    private val addAddress: AddAddress,
    /** Adds the phone to a saved address from checkout. */
    private val updateAddress: UpdateAddress,
    private val createIntent: CreateIntent,
    private val handoff: PaymentHandoff,
    private val quoteDelivery: QuoteDelivery,
    private val saveAddressInstructions: SaveAddressInstructions,
    /** The payable lines the screen shows now (`shownLinesOf` over the cart the screen draws). */
    private val shownLines: () -> List<ShownLine> = { emptyList() },
    /** Re-reads the cart after the server said a line went off sale. */
    private val refreshCart: suspend () -> Unit = {},
) : ViewModel() {

    private val _state = MutableStateFlow<CheckoutUiState>(CheckoutUiState.Loading)
    val state: StateFlow<CheckoutUiState> = _state.asStateFlow()

    init {
        start()
    }

    private fun start() {
        viewModelScope.launch {
            // The checkout-entry cart snapshot is gone. Under 019's Option B the device cart was
            // the source of truth, so checkout had to push it to the server before quoting. The platform
            // is authoritative now, which means checkout reads the same cart every other
            // surface reads - and keeping a snapshot here would give checkout a second source of truth,
            // which is precisely the 2026-07-23 bug family under a new name.
            val addresses = runCatching { listAddresses() }.getOrDefault(emptyList())
            // Pre-select the default; deterministic to the first saved address when none is default.
            val selectedId = addresses.firstOrNull { it.isDefault }?.id ?: addresses.firstOrNull()?.id
            _state.value = CheckoutUiState.Ready(
                addresses = addresses,
                selectedId = selectedId,
                // Prefilled from the pre-selected address's saved default.
                instructions = InstructionsDraft.from(addresses.firstOrNull { it.id == selectedId }?.defaultInstructions),
            )
            if (selectedId != null) refreshQuote(selectedId)
        }
    }

    /** Switch the shipping address. Per-order only - never changes the saved default. */
    fun select(id: String) {
        val s = ready() ?: return
        if (s.selectedId == id) return
        // A new address re-prices delivery, and a day belongs to the address it was quoted
        // for - nothing chosen for one address is carried to another.
        _state.value = s.copy(
            selectedId = id,
            quote = null,
            day = null,
            courierAccepted = false,
            choosingDay = false,
            error = null,
            // Replaced by the new address's saved instructions, even over something the
            // shopper typed. A note is about a place - "use the side gate" carried to another building
            // is worse than an empty field.
            instructions = InstructionsDraft.from(s.addresses.firstOrNull { it.id == id }?.defaultInstructions),
            saveInstructions = false,
        )
        refreshQuote(id)
    }

    // Delivery instructions

    fun setInstructions(draft: InstructionsDraft) {
        val s = ready() ?: return
        _state.value = s.copy(instructions = draft, error = null)
    }

    /** Switch "Use my points" on or off. */
    fun setUsePoints(on: Boolean) {
        val s = ready() ?: return
        _state.value = s.copy(usePoints = on, error = null)
    }

    /** The screen has opened the receipt for a points-paid order. */
    fun placedConsumed() {
        val s = ready() ?: return
        if (s.placedWithPoints == null) return
        _state.value = s.copy(placedWithPoints = null)
    }

    fun setSaveInstructions(save: Boolean) {
        val s = ready() ?: return
        _state.value = s.copy(saveInstructions = save)
    }

    /** Open or close "Choose another day". */
    fun setChoosingDay(open: Boolean) {
        val s = ready() ?: return
        _state.value = s.copy(choosingDay = open)
    }

    /** Choose the order's day. Ignored unless the quote offers it. */
    fun chooseDay(date: String) {
        val s = ready() ?: return
        val effy = s.effy ?: return
        if (date !in effy.choosableDays) return
        _state.value = s.copy(day = effy.choose(date), choosingDay = false, error = null)
    }

    /** Accept (or un-accept) courier delivery. */
    fun setCourierAccepted(accepted: Boolean) {
        val s = ready() ?: return
        if (s.courier == null) return
        _state.value = s.copy(courierAccepted = accepted, error = null)
    }

    /** Today's cut-off passed while the screen was open: the next day has moved, so ask again. */
    fun cutoffPassed() {
        val s = ready() ?: return
        s.selectedId?.let(::refreshQuote)
    }

    /**
     * Fold a new quote into state: a later day the shopper chose stays while it is still choosable; otherwise the order
     * is for the quote's next day. Courier acceptance is kept only while a courier still delivers.
     */
    private fun CheckoutUiState.Ready.withQuote(q: DeliveryQuote?): CheckoutUiState.Ready = copy(
        quote = q,
        quoting = false,
        day = q?.effy?.carry(day),
        courierAccepted = courierAccepted && q?.courier != null,
    )

    /**
     * Fetch the delivery quote for [addressId] and fold it into state. A stale response for an
     * address the shopper has since moved past is discarded (the selected id no longer matches).
     */
    private fun refreshQuote(addressId: String) {
        _state.value = (ready() ?: return).copy(quoting = true)
        viewModelScope.launch {
            val q = runCatching { quoteDelivery(addressId) }.getOrNull()
            val cur = ready() ?: return@launch
            if (cur.selectedId != addressId) return@launch // moved on - ignore this answer
            _state.value = cur.withQuote(q)
        }
    }

    // Billing

    /** Toggle "Billing same as shipping". Turning it back ON discards the divergent choice. */
    fun setBillingSameAsShipping(same: Boolean) {
        val s = ready() ?: return
        _state.value = s.copy(
            billingSameAsShipping = same,
            billingSelectedId = if (same) null else s.billingSelectedId,
            error = null,
        )
    }

    /** Choose a saved address as the divergent billing address. */
    fun selectBilling(id: String) {
        val s = ready() ?: return
        _state.value = s.copy(billingSelectedId = id, error = null)
    }

    // Add a new address inline - reuses the 022 form + edge create

    fun openAddAddress(target: AddressTarget) {
        val s = ready() ?: return
        _state.value = s.copy(sheet = CheckoutAddressSheet(target = target))
    }

    /** The chosen delivery address has no phone: open it to add one. */
    fun openAddPhone() {
        val s = ready() ?: return
        val address = s.addresses.firstOrNull { it.id == s.selectedId } ?: return
        _state.value = s.copy(sheet = CheckoutAddressSheet(target = AddressTarget.SHIPPING, form = address.toForm(), editingId = address.id), error = null)
    }

    fun onSheetFormChange(form: AddressForm) {
        val s = ready() ?: return
        val sheet = s.sheet ?: return
        _state.value = s.copy(sheet = sheet.copy(form = form, fieldErrors = emptyMap()))
    }

    /** Dismissing the sheet mid-entry saves nothing. */
    fun dismissSheet() {
        val s = ready() ?: return
        _state.value = s.copy(sheet = null)
    }

    /** Validate → create via the edge address book → select the new address for its target. */
    fun submitAddress() {
        val s = ready() ?: return
        val sheet = s.sheet ?: return
        val errors = sheet.form.validate()
        if (errors.isNotEmpty()) {
            _state.value = s.copy(sheet = sheet.copy(fieldErrors = errors))
            return
        }
        _state.value = s.copy(sheet = sheet.copy(saving = true))
        viewModelScope.launch {
            try {
                sheet.editingId?.let { id ->
                    val before = s.addresses.firstOrNull { it.id == id }
                    val saved = updateAddress(id, sheet.form.toDraft())
                    val cur = ready() ?: return@launch
                    _state.value = cur.copy(addresses = cur.addresses.map { if (it.id == saved.id) saved else it }, sheet = null, error = null)
                    // A different postcode is a different destination: delivery is priced again.
                    if (before?.postalCode != saved.postalCode && cur.selectedId == saved.id) {
                        _state.value = (ready() ?: return@launch).copy(quote = null, day = null, courierAccepted = false)
                        refreshQuote(saved.id)
                    }
                    return@launch
                }
                val created = addAddress(sheet.form.toDraft())
                val cur = ready() ?: return@launch
                _state.value = cur.copy(addresses = cur.addresses + created, sheet = null, error = null)
                when (sheet.target) {
                    AddressTarget.SHIPPING -> select(created.id)
                    AddressTarget.BILLING -> selectBilling(created.id)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                val cur = ready() ?: return@launch
                _state.value = cur.copy(
                    sheet = cur.sheet?.copy(saving = false),
                    error = "Couldn’t save the address. Please check and try again.",
                )
            }
        }
    }

    fun payNow() {
        val s = ready() ?: return
        val addressId = s.selectedId ?: run {
            _state.value = s.copy(error = "Add a delivery address to continue."); return
        }
        // A divergent billing address must be chosen before paying.
        if (!s.billingSameAsShipping && s.billingSelectedId == null) {
            _state.value = s.copy(error = "Choose a billing address."); return
        }
        // The driver calls this number. The server refuses without one (`phone_required`).
        if (s.phoneNeeded) {
            _state.value = s.copy(error = AddressPhone.NEEDED); return
        }
        // Never let a shopper pay for an address we can't deliver to.
        if (!s.serviced) {
            _state.value = s.copy(
                error = if (s.quote?.refusal == DeliveryRefusal.NoDeliveryDay) DeliveryDayWords.NO_DELIVERY_DAY else CoverageWords.REFUSAL,
            )
            return
        }
        // A courier order is accepted first. The server refuses it regardless (`courier_not_accepted`).
        if (!s.deliveryChosen) {
            _state.value = s.copy(error = "${DeliveryDayWords.ACCEPT_COURIER} to continue.")
            return
        }
        val deliveryType = s.quote?.deliveryType ?: return
        val order = PlaceOrder(
            addressId = addressId,
            billingAddressId = s.effectiveBillingId,
            deliveryInstructions = s.instructions.toInstructions(),
            // Who delivers, as this screen shows it. The server refuses a mismatch, unpaid.
            deliveryType = deliveryType,
            // 133: the day shown (kept or chosen) for an Effy order; the acceptance for a courier one.
            deliveryDay = s.day.takeIf { deliveryType == DeliveryType.EFFY },
            courierAccepted = deliveryType == DeliveryType.COURIER && s.courierAccepted,
            // "the most I can": the balance. If that is more than the order needs, the server says
            // so with the most it will take, and that is sent instead (below).
            pointsToUse = if (s.usePoints) s.points?.usable ?: 0 else 0,
            // The delivery total on screen. A different one at the server is refused unpaid.
            shownDeliveryAmount = s.deliveryFee?.totalAmount,
            // The lines on screen. A line that went off sale is refused unpaid (`item_unavailable`).
            shownLines = shownLines(),
        )
        _state.value = s.copy(paying = true, error = null)
        viewModelScope.launch {
            // This creates the intent and stops. It used to create it and present the provider's modal
            // sheet and confirm the order, because the sheet was something the app asked for rather than
            // something it drew. The in-app element is drawn by Effy's own payment screen, so the intent
            // has to exist before that screen does - and the confirmation belongs to the pay button on it.
            val intent = try {
                try {
                    createIntent(order)
                } catch (tooMany: PointsRefused) {
                    // The balance is more than this order needs (or would leave the card less than
                    // it can be charged). The shopper asked for "the most they can", and the server has
                    // just said what that is: ask once more with exactly that. Anything else is refused.
                    val max = tooMany.maxPoints
                    if (max == null || tooMany.reason == PointsRefusal.BalanceChanged || tooMany.reason == PointsRefusal.PaymentInProgress) throw tooMany
                    createIntent(order.copy(pointsToUse = max))
                }
            } catch (e: CancellationException) {
                throw e
            } catch (refused: PointsRefused) {
                val cur = ready() ?: return@launch
                _state.value = cur.copy(
                    paying = false,
                    error = when (refused.reason) {
                        PointsRefusal.BalanceChanged -> "Your points balance has changed. We’ve updated it - check and pay again."
                        PointsRefusal.PaymentInProgress -> "A payment for this order is already in progress. Check your orders before trying again."
                        else -> "We couldn’t apply your points to this order. Try again, or switch points off."
                    },
                )
                if (refused.reason == PointsRefusal.BalanceChanged) refreshQuote(addressId)
                return@launch
            } catch (changed: ItemUnavailable) {
                // A line went off sale while paying. Nothing was charged; the cart is re-read - its lines say what
                // changed - and the shopper pays again.
                val cur = ready() ?: return@launch
                _state.value = cur.copy(paying = false, error = CheckoutWords.ITEM_UNAVAILABLE)
                runCatching { refreshCart() }
                refreshQuote(addressId)
                return@launch
            } catch (changed: PromotionsChanged) {
                // An offer changed or its last use went. Nothing was charged; the shopper checks
                // the new total and pays again.
                val cur = ready() ?: return@launch
                _state.value = cur.copy(paying = false, error = "One of your offers changed or is no longer available. Check your new total before you pay.")
                refreshQuote(addressId)
                return@launch
            } catch (changed: DeliveryFeeChanged) {
                // The delivery total moved between the quote and the pay button. Nothing was
                // charged. The new total is shown and the shopper presses pay again.
                val cur = ready() ?: return@launch
                _state.value = cur.withQuote(changed.quote ?: cur.quote).copy(paying = false, error = DeliveryFeeWords.FEE_CHANGED)
                if (changed.quote == null) refreshQuote(addressId)
                return@launch
            } catch (_: PhoneRequired) {
                // The saved address lost its phone since this screen read it. Nothing was charged.
                _state.value = (ready() ?: return@launch).copy(paying = false, error = AddressPhone.NEEDED)
                return@launch
            } catch (refused: DeliveryChoiceRefused) {
                // Delivery changed under the shopper (the day, who delivers, or no day is open). Nothing has been
                // charged and no payment exists: the shopper is told, shown what is on offer now, and confirms again.
                val cur = ready() ?: return@launch
                val dayRefused = refused.reason == DeliveryChoiceRefusal.DayFull || refused.reason == DeliveryChoiceRefusal.DeliveryDayChanged
                val cleared = if (refused.reason == DeliveryChoiceRefusal.DeliveryTypeChanged) cur.copy(courierAccepted = false) else cur
                _state.value = cleared.withQuote(refused.quote ?: cur.quote).copy(
                    paying = false,
                    // A refused day opens the day sheet on the fresh days (US2/US3).
                    choosingDay = dayRefused,
                    error = when (refused.reason) {
                        DeliveryChoiceRefusal.DeliveryDayChanged -> DeliveryDayWords.DAY_CHANGED
                        DeliveryChoiceRefusal.DayFull -> DeliveryDayWords.DAY_FULL
                        DeliveryChoiceRefusal.NoDeliveryDay -> DeliveryDayWords.NO_DELIVERY_DAY
                        DeliveryChoiceRefusal.CourierNotAccepted -> "${DeliveryDayWords.ACCEPT_COURIER} to continue."
                        DeliveryChoiceRefusal.DeliveryTypeChanged -> DeliveryTypeWords.TYPE_CHANGED
                    },
                )
                // The server sends the fresh options with the refusal; without them, ask.
                if (refused.quote == null) refreshQuote(addressId)
                return@launch
            } catch (_: Throwable) {
                _state.value = (ready() ?: return@launch).copy(
                    paying = false,
                    error = "We couldn’t start payment. Please try again.",
                )
                return@launch
            }
            // Only when asked, and only after the order accepted the instructions: a refused
            // note must not become an address's default. Best-effort: the order already has them, so a
            // failure here costs some retyping next time and must not stand between a shopper and paying.
            if (s.saveInstructions && s.instructionsDiffer) {
                runCatching { saveAddressInstructions(addressId, s.instructions) }.getOrNull()?.let { saved ->
                    val cur = ready() ?: return@launch
                    _state.value = cur.copy(
                        addresses = cur.addresses.map { if (it.id == saved.id) saved else it },
                        saveInstructions = false,
                    )
                }
            }
            // Points paid for everything: the order is placed. Straight to its receipt; no payment screen.
            if (intent.paidWithPoints) {
                _state.value = (ready() ?: return@launch).copy(paying = false, placedWithPoints = intent.orderId)
                return@launch
            }
            // In memory only, never in the route - the intent carries a payment client secret.
            handoff.offer(intent)
            _state.value = (ready() ?: return@launch).copy(paying = false, handedOffToPayment = true)
        }
    }

    /** The screen has opened the payment destination; disarm the one-shot so returning is stable. */
    fun handoffConsumed() {
        val s = ready() ?: return
        if (!s.handedOffToPayment) return
        _state.value = s.copy(handedOffToPayment = false)
    }

    private fun ready(): CheckoutUiState.Ready? = _state.value as? CheckoutUiState.Ready

}
