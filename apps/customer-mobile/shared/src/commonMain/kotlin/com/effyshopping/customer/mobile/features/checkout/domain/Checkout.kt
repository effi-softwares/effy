package com.effyshopping.customer.mobile.features.checkout.domain

import com.effyshopping.customer.mobile.features.deliveryinstructions.domain.DeliveryInstructions
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException

/**
 * Checkout domain (019 US3, reshaped by 051). The server owns the amount + the PaymentIntent; checkout
 * creates the intent and stops. Paying is the payment screen's job, and the receipt is
 * webhook-authoritative.
 */

data class CheckoutIntent(
    val orderId: String,
    val orderNumber: String,
    val clientSecret: String,
    // The backend's publishable-key echo (config.go marks it a convenience). Retained to mirror the wire,
    // but the pay flow uses the client's own key (AppConfig.stripePublishableKey) - see `PaymentViewModel`.
    val publishableKey: String,
    val grandTotalAmount: String,
    val currency: String,
    /**
     * Authorizes the provider-owned saved-card list for this shopper. Null for a shopper who has
     * never paid (they have no provider record yet), which is not an error.
     */
    val customerSessionSecret: String? = null,
    /**
     * The provider customer the session belongs to. Required beside the secret: both mobile
     * SDKs take them together, and a session without its id cannot be attached.
     */
    val customerId: String? = null,
    /**
     * The billing details the client attaches at confirmation (the payment screen asks for no country,
     * postcode or name), derived by the server from the confirmed address.
     */
    val billingDetails: CheckoutBillingDetails? = null,
    /** The points this order uses, and what is left for the card. */
    val pointsUsed: Long = 0,
    val pointsAmount: String? = null,
    val cardAmount: String? = null,
    /**
     * True when points covered everything: the order is already paid, there is no card step and
     * [clientSecret] is empty. The app goes straight to the receipt.
     */
    val paidWithPoints: Boolean = false,
) {
    /** What the card is charged: the total less any points. */
    val amountForCard: String get() = cardAmount ?: grandTotalAmount
}

/** The billing details Effy attaches on the shopper's behalf. */
data class CheckoutBillingDetails(
    val name: String?,
    val email: String?,
    val line1: String,
    val line2: String?,
    val city: String,
    val state: String,
    val postalCode: String,
    val country: String,
)

data class ReceiptItem(
    /**
     * This line's own id. Not interchangeable with [productId]: an order can carry one product on two
     * lines, and naming a product where a line is expected silently matches nothing.
     */
    val orderItemId: String,
    /**
     * The product, so a shopper can save it from a past order. It may since be archived or deleted (the
     * line renders from its snapshot), so saving can answer 404, and the control says so.
     */
    val productId: String,
    val productName: String,
    /** The size as it was sold ("1 kg"); null for a product sold one way. */
    val variantLabel: String? = null,
    /** Sold to adults only: the line says 18+ (101). */
    val ageRestricted: Boolean = false,
    val quantity: Int,
    val unitPriceAmount: String,
    val lineSubtotalAmount: String,
    /**
     * The product's primary image, or null.
     *
     * Decoration only, and never a carrier of meaning. A line renders complete without it and
     * nothing on the receipt may be gated on its presence. Every other field here is the order's own
     * snapshot; this one resolves against the live catalogue, which is why it can go missing.
     */
    val imageUrl: String? = null,
)

/** Pilot fix 24: one door photo; `url` is signed and short-lived, so it is read only when shown. */
data class DeliveryPhoto(val url: String, val takenAt: String)

/**
 * The customer-facing progress stage, derived by the server from every portion and never recomputed here.
 * [Unknown] lets a stage added later degrade to "we cannot say" rather than crash a receipt.
 */
enum class OrderStage { Confirmed, Packing, Scheduled, OnTheWay, Delivered, AttemptFailed, CouldNotDeliver, SentByCourier, Unknown }

/**
 * How the order was paid.
 *
 * No card data beyond [last4], ever. There is no field here for a card number, an expiry or a
 * cardholder name, and none may be added.
 */
data class PaymentMethodSummary(
    val type: String,
    val brand: String?,
    val last4: String?,
)

/**
 * The receipt. [recipientName] + [addressLine] are the shipping snapshot (always shown in full);
 * [billingRecipientName] + [billingAddressLine] the billing snapshot: both null means "same as shipping"
 * (said in words, not a repeated address).
 */
data class Receipt(
    val id: String,
    val orderNumber: String,
    val paid: Boolean,
    val items: List<ReceiptItem>,
    val recipientName: String,
    val addressLine: String,
    val billingRecipientName: String?,
    val billingAddressLine: String?,
    val itemSubtotalAmount: String,
    /** The delivery fee, so the receipt's lines add up. Null/"0.00" when there is none. */
    val deliveryFeeAmount: String? = null,
    /**
     * The same charge as the lines the shopper was sold (delivery or courier, small-order fee,
     * free delivery). Stored with the order and never re-priced. Null on an order placed before
     * 077, which shows the single [deliveryFeeAmount] row instead.
     */
    val deliveryFee: DeliveryFee? = null,
    /**
     * What a promotional code took off, as computed at payment, and the code itself. Read from the
     * order rather than re-derived, so a receipt explains itself years later even if the code has since
     * changed or been disabled. Null/"0.00" when none was used.
     */
    val discountAmount: String? = null,
    val promoCode: String? = null,
    /** Each promotion as sold: its headline, code and what it took off goods. */
    val promotions: List<ReceiptPromotion> = emptyList(),
    val deliveryDiscountAmount: String? = null,
    /**
     * What the shopper told the driver when the order was placed. Null when they said nothing,
     * which includes every order placed before 066 - and the receipt then shows nothing: no heading,
     * no placeholder.
     */
    val deliveryInstructions: DeliveryInstructions? = null,
    val grandTotalAmount: String,
    val currency: String,
    /** Who delivers the order, and its day (Effy) or the estimate it was sold (courier). Say it through `deliverySummary`. */
    val delivery: OrderDelivery,
    /** When the order was placed, pre-formatted by the mapper. Empty when unknown. */
    val placedAt: String = "",
    /** Server-derived progress. */
    val stage: OrderStage = OrderStage.Confirmed,
    /** 134: a sent courier order's tracking links (links only); empty until every courier part is sent, or none given. */
    val courierTracking: List<String> = emptyList(),
    /** Pilot fix 24: where the driver left it - a short-lived signed photo per drop, oldest first. Empty until then. */
    val deliveryPhotos: List<DeliveryPhoto> = emptyList(),
    /** Null when never captured: a pre-052 order, or a failed post-commit capture. */
    val paymentMethod: PaymentMethodSummary? = null,
    /**
     * May the shopper still cancel this themselves?
     *
     * Server-derived, like [stage] beside it, and for the same reason: a second implementation of
     * one rule diverges silently because both sides still render something. This screen never works
     * it out from [stage] or the portions.
     *
     * `false` does not mean "never cancellable" - staff can, right up until the order leaves the
     * shop. Any wording built on this must leave that door open.
     */
    val cancellable: Boolean = false,
    /** Every refund on this order, newest first; empty renders nothing (the server omits the fields). */
    val refunds: List<CustomerRefund> = emptyList(),
    /** What has actually been returned or is on its way. "0.00" when none. */
    val refundedTotal: String = "0.00",
    /**
     * What the shopper is out of pocket after refunds.
     *
     * Not a correction to [grandTotalAmount] - that is what was charged, a historical
     * record. A receipt that rewrote itself after a refund could not be reconciled against a bank
     * statement, which is the one thing a receipt is for.
     */
    val amountPaidAfterRefunds: String = "",
    /** Derived by the server from the totals, never a stored flag. */
    val fullyRefunded: Boolean = false,
    /** How the order was paid when points were part of it. Null when none were used. */
    val paymentSplit: PaymentSplit? = null,
) {
    /** True when billing == shipping (the common case) → "Billing: same as shipping". */
    val billingSameAsShipping: Boolean get() = billingAddressLine == null
}

/**
 * One refund, as the shopper sees it.
 *
 * Three states and no failure text. Five internal states collapse to three because a shopper
 * cannot act on the difference between "we have not heard from the provider" and "the provider has
 * it", and whether a refund was *refused* rather than *failed* is a fact about our integration. The
 * provider's own reason is not on the wire at all - the server never selects the column.
 */
data class CustomerRefund(
    val amount: String,
    val state: CustomerRefundState,
    /** When the money actually landed. Null until it has - never a promise of when it will. */
    val refundedAt: String? = null,
)

enum class CustomerRefundState { OnItsWay, Completed, ThereWasAProblem }

/**
 * What placement needs: where it goes, what the shopper chose, and what this screen is showing.
 *
 * The client never sends a fee - the server prices the order - and never anything
 * about how the order splits across suppliers.
 */
data class PlaceOrder(
    val addressId: String,
    /** Set only when the shopper diverged from shipping. Null means "same as shipping". */
    val billingAddressId: String? = null,
    /**
     * What the shopper tells the driver for this order, or null when they said nothing.
     *
     * The server stores exactly this. It never reads the address's saved default - prefilling from
     * that is this app's job - which is why editing an address later cannot change a placed order.
     */
    val deliveryInstructions: DeliveryInstructions? = null,
    /**
     * Who delivers the order, as this screen is showing it ([DeliveryQuote.deliveryType]); a mismatch with what applies
     * now is [DeliveryChoiceRefusal.DeliveryTypeChanged].
     */
    val deliveryType: DeliveryType,
    /**
     * 133, Effy: the day shown and whether it was kept or chosen. A kept day that is no longer the next one, or a chosen
     * day no longer offered, is [DeliveryChoiceRefusal.DeliveryDayChanged]; a day that filled is [DeliveryChoiceRefusal.DayFull].
     */
    val deliveryDay: ChosenDay? = null,
    /** 133, courier: the shopper accepted courier delivery ([DeliveryChoiceRefusal.CourierNotAccepted] without it). */
    val courierAccepted: Boolean = false,
    /** Whole points to pay with; 0 for none. The server re-decides the split and refuses rather than changes it. */
    val pointsToUse: Long = 0,
    /**
     * The delivery total this screen is showing. If the server would now charge another, it
     * refuses ([DeliveryFeeChanged]) and nothing is written or charged. Null sends no check.
     */
    val shownDeliveryAmount: String? = null,
    /**
     * The payable lines this screen shows ([shownLinesOf]). A size marked unavailable since, or its shop not selling
     * today, is [ItemUnavailable]: nothing is charged (133: never the shelf count).
     */
    val shownLines: List<ShownLine>,
)

/** One payable line as checkout shows it (114). */
data class ShownLine(val variantId: String, val quantity: Int)

/** 114: what the cart shows as payable - available lines, at the quantity the platform said can be sold. */
fun shownLinesOf(lines: List<com.effyshopping.customer.mobile.features.cart.domain.GuestCartLine>): List<ShownLine> =
    lines.filter { it.available && it.quantity > 0 }.map { ShownLine(it.variantId, it.quantity) }

/** One line of what delivery costs. Only [DeliveryFeeLineKind.FreeDelivery] is negative. */
enum class DeliveryFeeLineKind { Delivery, Courier, SmallOrder, FreeDelivery }

data class DeliveryFeeLine(val kind: DeliveryFeeLineKind, val amount: String)

/**
 * What the shopper pays for delivery, in lines that sum to [totalAmount]. Nothing else: no
 * distance, weight or plan ever reaches the app.
 */
data class DeliveryFee(
    val lines: List<DeliveryFeeLine>,
    val totalAmount: String,
    /** What this shopper's delivery promotions take off this fee; null when none. */
    val promotionAmount: String? = null,
) {
    val free: Boolean get() = lines.any { it.kind == DeliveryFeeLineKind.FreeDelivery }
}

/**
 * The delivery total changed between the quote and the pay button (a new fee plan went live,
 * or the basket crossed a threshold). Nothing was charged. [quote] is what is on offer now.
 */
class DeliveryFeeChanged(val quote: DeliveryQuote?) : Exception("delivery fee changed")

/** An offer changed, or its last use went, between the cart and the pay button. Nothing was charged. */
class PromotionsChanged : Exception("promotions changed")

/**
 * 133: a line went off sale between the screen and the pay button (a size marked unavailable, or its shop paused or
 * closed today). Nothing was charged; the cart is re-read and says which line changed.
 */
class ItemUnavailable : Exception("item unavailable")

/** The delivery address has no phone a driver can call (`phone_required`). Nothing was written or charged. */
class PhoneRequired : Exception("phone required")

/** Points as a way of paying, on a receipt: never a discount line. */
data class PaymentSplit(val pointsUsed: Long, val pointsAmount: String, val cardAmount: String)

/** What the shopper can spend at checkout. Absent from the quote when they have none. */
data class CheckoutPoints(val usable: Long, val centsPerPoint: Long) {
    /** "$12.50" worth, as a 2-dp string. */
    val valueAmount: String get() {
        val c = usable * centsPerPoint
        return "${c / 100}.${(c % 100).toString().padStart(2, '0')}"
    }
}

/** Why the server refused the points asked for. Nothing was charged. */
enum class PointsRefusal { BalanceChanged, ExceedTotal, CardRemainderTooSmall, PaymentInProgress }

/** A points refusal, with the most points the server would accept when it said. */
class PointsRefused(val reason: PointsRefusal, val maxPoints: Long?) : Exception("points refused: $reason")

/** Who delivers an order. One per order, whatever number of suppliers fill it. */
enum class DeliveryType { EFFY, COURIER }

/** 133: how the shopper came to the day - kept the next delivery day, or chose a later one. */
enum class DeliveryChoice { NEXT, CHOSEN }

/** The order's delivery day (yyyy-mm-dd, Effy's clock) and how it was chosen. */
data class ChosenDay(val date: String, val choice: DeliveryChoice)

/**
 * 133: Effy delivers. [nextDay] is the day the rule gives (before the cut-off today, else the next open day);
 * [cutoffAt] is set only while that is today, for the countdown; [choosableDays] are the open, not-full days the
 * shopper may choose instead, ascending, always containing [nextDay]; [fee] is the same whichever day.
 */
data class EffyDays(
    val nextDay: String,
    val cutoffAt: String?,
    val choosableDays: List<String>,
    val fee: DeliveryFee,
) {
    /** The next day, kept. */
    val next: ChosenDay get() = ChosenDay(nextDay, DeliveryChoice.NEXT)

    /** Choosing a day: the next day reads as kept, any other as chosen - the rule customer-web's `chooseDay` writes. */
    fun choose(date: String): ChosenDay = ChosenDay(date, if (date == nextDay) DeliveryChoice.NEXT else DeliveryChoice.CHOSEN)

    /**
     * Carry the shopper's day across a new quote: a later day they chose stays while it is still choosable; otherwise
     * the order is for the next day. The same rule as customer-web's `carryDay`.
     */
    fun carry(prev: ChosenDay?): ChosenDay =
        if (prev?.choice == DeliveryChoice.CHOSEN && prev.date != nextDay && prev.date in choosableDays) prev else next

    /** Days after the next day (0 = kept), for analytics; -1 when not offered. */
    fun daysAfterNext(date: String): Int {
        val i = choosableDays.indexOf(date)
        return if (i < 0) -1 else i - choosableDays.indexOf(nextDay)
    }
}

/** What a courier order is told and charged: the business's estimate (said only through `courierSentence`) and one fee. */
data class CourierDelivery(val estimate: String, val fee: DeliveryFee)

/** Who delivers a placed order: its day (Effy) or the estimate it was sold (courier). */
data class OrderDelivery(
    val type: DeliveryType,
    /** Effy: the delivery day (yyyy-mm-dd); null for a courier order. */
    val date: String?,
    val courierEstimate: String?,
)

/** Why nobody can deliver: the address is not covered, or no delivery day is open (133). */
enum class DeliveryRefusal { AddressNotCovered, NoDeliveryDay }

/**
 * The delivery quote for a chosen address, shown before payment. When [serviced] is false nobody
 * delivers there ([refusal] says why). A serviced address answers exactly one of two things: [effy] - the next day and
 * the days to choose from - or [courier].
 *
 * One fee for the order, and nothing here says how the order splits across suppliers.
 */
data class DeliveryQuote(
    val serviced: Boolean,
    /** The shopper's spendable points; null when they have none. */
    val points: CheckoutPoints? = null,
    /** How much more the basket needs for free delivery; null when unset or reached. */
    val freeDeliveryRemainingAmount: String? = null,
    /** Set exactly when Effy delivers. */
    val effy: EffyDays? = null,
    /** Set exactly when a courier delivers the order; the shopper accepts it. */
    val courier: CourierDelivery? = null,
    /** Set when nobody can deliver. */
    val refusal: DeliveryRefusal? = null,
) {
    /**
     * Who delivers the order this quote is for. The quote says, and the same value is sent
     * back on the intent - the same rule as customer-web's `deliveryTypeOf`.
     */
    val deliveryType: DeliveryType?
        get() = when {
            !serviced -> null
            courier != null -> DeliveryType.COURIER
            effy != null -> DeliveryType.EFFY
            else -> null
        }

    /** The order's one delivery charge: Effy's (the same whichever day) or the courier's. */
    val fee: DeliveryFee?
        get() = if (!serviced) null else courier?.fee ?: effy?.fee

    companion object {
        val Unserviced = DeliveryQuote(serviced = false, refusal = DeliveryRefusal.AddressNotCovered)
    }
}

/** Why the server refused a checkout over delivery (133). Nothing was written or charged. */
enum class DeliveryChoiceRefusal {
    /** A kept day is no longer the next day, or a chosen day is no longer offered. */
    DeliveryDayChanged,

    /** The day reached its order limit. */
    DayFull,

    /** Who delivers is not what the screen showed. */
    DeliveryTypeChanged,

    /** A courier order was not accepted. */
    CourierNotAccepted,

    /** No delivery day is open. */
    NoDeliveryDay,
}

/**
 * The checkout was refused over delivery. Nothing has been charged and no payment exists. [quote] is what is on offer
 * now, when the server sent it; the shopper confirms again.
 */
class DeliveryChoiceRefused(
    val reason: DeliveryChoiceRefusal,
    val quote: DeliveryQuote?,
) : Exception("delivery choice refused: $reason")

interface CheckoutRepository {
    /** Create/locate the pending order + PaymentIntent for the chosen address. */
    suspend fun createIntent(order: PlaceOrder): CheckoutIntent
    suspend fun confirm(orderId: String): Boolean
    /** Quote delivery (who delivers, the delivery day or estimate, the fee) for a chosen address. */
    suspend fun quote(addressId: String): DeliveryQuote
}

/**
 * Create the pending order and its PaymentIntent, and stop: the in-app element draws inside Effy's
 * payment screen, so the intent must exist first, and confirmation follows on Effy's pay button.
 */
class CreateIntent(private val checkout: CheckoutRepository) {
    suspend operator fun invoke(order: PlaceOrder): CheckoutIntent = checkout.createIntent(order)
}

/**
 * ConfirmOrder - the idempotent fallback finaliser, called the moment the element reports a
 * completed payment.
 *
 * The webhook is authoritative; this covers its lag, and a failure here is deliberately
 * swallowed by the caller. A shopper who has paid must never be shown a failure because a best-effort
 * confirmation call did not land.
 */
class ConfirmOrder(private val checkout: CheckoutRepository) {
    suspend operator fun invoke(orderId: String): Boolean = checkout.confirm(orderId)
}

/** QuoteDelivery - the use case the ViewModel calls when the shipping address is chosen/changed. */
class QuoteDelivery(private val checkout: CheckoutRepository) {
    suspend operator fun invoke(addressId: String): DeliveryQuote = checkout.quote(addressId)
}

data class OrderSummary(
    val id: String,
    val orderNumber: String,
    val status: String,
    val itemCount: Int,
    val grandTotalAmount: String,
    val currency: String,
    /** Who delivers it. */
    val delivery: OrderDelivery,
    // 087 (Orders board) - read from fields the orders list has carried since 084/086. Every one is
    // optional: an order from before them degrades to the row it always had, never to an invented value.
    /** When it was placed (ISO). */
    val placedAt: String? = null,
    /** Where it is, server-derived (never recomputed here); null when the list did not say. */
    val stage: OrderStage? = null,
    /** When the whole order had arrived (ISO); only once delivered. */
    val deliveredAt: String? = null,
    /** Up to a handful of item pictures; a null entry is an item with no picture. */
    val thumbnails: List<String?> = emptyList(),
    val fullyRefunded: Boolean = false,
)

interface OrdersRepository {
    suspend fun get(orderId: String): Receipt
    suspend fun list(): List<OrderSummary>
}

class GetReceipt(private val orders: OrdersRepository) {
    suspend operator fun invoke(orderId: String): Receipt = orders.get(orderId)
}

class ListOrders(private val orders: OrdersRepository) {
    suspend operator fun invoke(): List<OrderSummary> = orders.list()
}

/**
 * Ask the platform to send a paid order's receipt again.
 *
 * A use case, not a repository call from the ViewModel - the domain layer depends on nothing and the
 * data layer implements it (Principle VI).
 */
fun interface ResendReceipt {
    suspend operator fun invoke(orderId: String): ResendReceiptResult
}

/**
 * What came of a resend request. [Unavailable] merges "not yours", "no such order" and "not paid": the
 * server refuses the first two identically so order ids cannot be probed.
 */
enum class ResendReceiptResult { Queued, RateLimited, Unavailable, Failed }

/**
 * Cancelling an order.
 *
 * Cancelling *IS* refunding on this platform. The money was captured when the order
 * was paid, so there is no "cancel before we charge you" - there is only returning what was taken.
 * The wording on the screen has to say that, because a shopper who thinks nothing was charged will
 * not look for a refund that has not arrived.
 */
fun interface CancelOrder {
    suspend operator fun invoke(orderId: String): CancelOrderResult
}

sealed interface CancelOrderResult {
    /** Cancelled, and the money is on its way back. Not "refunded" - the bank has not moved it yet. */
    data class Cancelled(val amount: String) : CancelOrderResult

    /**
     * Somebody has already started preparing it.
     *
     * This is a fact about the order, not a failure of the request, and the difference is the whole
     * of the wording: staff can still cancel it, so the screen must point at a human rather than say
     * the order can never be cancelled.
     */
    data object AlreadyBeingPrepared : CancelOrderResult

    /** The session expired, or this is not the caller's order. */
    data object NotAllowed : CancelOrderResult

    data object Failed : CancelOrderResult
}

/**
 * Asking for a refund, attached to the order. It moves no money and must not read as a decision: it
 * records an ask, and a person decides.
 */
fun interface RequestRefund {
    suspend operator fun invoke(orderId: String, input: RefundRequestInput): RefundRequestResult
}

data class RefundRequestInput(
    val message: String,
    /**
     * Optional, and they are line ids rather than product ids. An order can carry the same product
     * on two lines, so a product id cannot identify one - and passing one where the other is expected
     * does not error: the server's join matches nothing and every named item is silently dropped.
     */
    val items: List<RefundRequestItem> = emptyList(),
)

data class RefundRequestItem(val orderItemId: String, val quantity: Int)

sealed interface RefundRequestResult {
    /** Received, not granted. Nothing here may be rendered as a promise of money. */
    data object Received : RefundRequestResult

    /** They have already asked about this order and nobody has answered yet. */
    data object AlreadyOpen : RefundRequestResult

    data object NotAllowed : RefundRequestResult
    data object Failed : RefundRequestResult
}

/** One promotion on a receipt, as sold. */
data class ReceiptPromotion(val headline: String, val code: String?, val goodsAmount: String)
