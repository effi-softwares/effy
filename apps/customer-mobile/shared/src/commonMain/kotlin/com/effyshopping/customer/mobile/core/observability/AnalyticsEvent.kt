package com.effyshopping.customer.mobile.core.observability

/**
 * The typed product-analytics taxonomy for customer-mobile. Mirrors the web
 * `StorefrontEvent` union and docs/telemetry/{commerce,platform}-events.md - the same names, so a
 * funnel spans customer-web + customer-mobile. A `commonTest` drift check asserts every name
 * here is in the documented set.
 *
 * Add an event here first - never a free string at a call site. No PII: props are ids +
 * bounded enums only; never an email, name, address, postcode, order total, or search text.
 */
sealed class AnalyticsEvent(val name: String, val props: Map<String, String> = emptyMap()) {
    // Cross-surface (platform-events.md)
    class ScreenViewed(screen: String) : AnalyticsEvent("screen_viewed", mapOf("name" to screen))

    // 121 - app updates (platform-events.md, "App updates"). Bounded values and build numbers only.
    /** The update screen or sheet was shown. `level` = mandatory | optional | notice; `platform` = ios | android. */
    class AppUpdatePromptShown(level: String, platform: String, build: Int) :
        AnalyticsEvent("app_update_prompt_shown", mapOf("level" to level, "platform" to platform, "build" to build.toString()))
    /** A choice on it. `action` = update | later | restart | website | call_dispatch. */
    class AppUpdateAction(level: String, action: String) :
        AnalyticsEvent("app_update_action", mapOf("level" to level, "action" to action))
    /** 128: a published documents file the app could not use. `reason` = unreadable | unknown_format | wrong_audience | too_old. */
    class LegalDocumentsRejected(reason: String) : AnalyticsEvent("legal_documents_rejected", mapOf("reason" to reason))
    /** The first launch on a newer build after a prompt. */
    class AppUpdateCompleted(fromBuild: Int, toBuild: Int) :
        AnalyticsEvent("app_update_completed", mapOf("fromBuild" to fromBuild.toString(), "toBuild" to toBuild.toString()))

    // Commerce funnel (commerce-events.md) - product ids + counts only.
    data object StorefrontViewed : AnalyticsEvent("storefront_viewed")
    // 126 Home hero: which slide was shown, and which was opened - its id only (a platform id, not about a person).
    class HomeHeroViewed(slideId: String) : AnalyticsEvent("home_hero_viewed", mapOf("slideId" to slideId))
    class HomeHeroOpened(slideId: String) : AnalyticsEvent("home_hero_opened", mapOf("slideId" to slideId))
    class ProductViewed(productId: String) : AnalyticsEvent("product_viewed", mapOf("productId" to productId))
    class ProductAddedToCart(productId: String, quantity: Int) :
        AnalyticsEvent("product_added_to_cart", mapOf("productId" to productId, "quantity" to quantity.toString()))
    data object CartViewed : AnalyticsEvent("cart_viewed")
    data object CheckoutStarted : AnalyticsEvent("checkout_started")
    class OrderPlaced(orderId: String) : AnalyticsEvent("order_placed", mapOf("orderId" to orderId))
    /** A size chosen on the product page (ids only). */
    class VariantSelected(productId: String, variantId: String) :
        AnalyticsEvent("variant_selected", mapOf("productId" to productId, "variantId" to variantId))
    data object SearchPerformed : AnalyticsEvent("search_performed")
    /** A listing filter applied (101): which facet, and a choice or a number range. No values. */
    class FilterApplied(facet: String, kind: String) :
        AnalyticsEvent("filter_applied", mapOf("facet" to facet, "kind" to kind))

    /**
     * An order was placed with (or without) delivery instructions. `handover` is
     * `leave_at_door` | `meet_at_door` | `none`.
     *
     * Never the note, its length or the address. The note is customer-authored and may hold a gate
     * code; the constructor takes a closed value and two booleans so a call site cannot pass text.
     * Declared, not emitted - like the rest of this app's commerce taxonomy, nothing fires it yet.
     */
    class CheckoutDeliveryInstructionsSet(handover: String, hasNote: Boolean, fromSavedDefault: Boolean) :
        AnalyticsEvent(
            "checkout_delivery_instructions_set",
            mapOf("handover" to handover, "hasNote" to hasNote.toString(), "fromSavedDefault" to fromSavedDefault.toString()),
        )

    /**
     * A same-day slot or a standard day was chosen, or the choice was refused at the payment
     * step. The same three names and props as customer-web's.
     *
     * Counts and offsets, never a time or an address. "The third of four slots, six hours ahead"
     * says which slots people want; a slot's clock time joined to a session would say when a
     * household is home. `position` is 1-based among the options shown.
     * Declared, not emitted - like the rest of this app's commerce taxonomy, nothing fires them yet.
     */
    class CheckoutDeliverySlotSelected(slotsOffered: Int, position: Int, hoursAhead: Int) :
        AnalyticsEvent(
            "checkout_delivery_slot_selected",
            mapOf("slotsOffered" to slotsOffered.toString(), "position" to position.toString(), "hoursAhead" to hoursAhead.toString()),
        )

    class CheckoutDeliveryDateSelected(daysAhead: Int, wasDefault: Boolean) :
        AnalyticsEvent(
            "checkout_delivery_date_selected",
            mapOf("daysAhead" to daysAhead.toString(), "wasDefault" to wasDefault.toString()),
        )

    /** `reason`: `slot_unavailable` | `date_unavailable` | `slot_required` | `no_windows_available`. */
    class CheckoutDeliveryChoiceRefused(reason: String) :
        AnalyticsEvent("checkout_delivery_choice_refused", mapOf("reason" to reason))

    // Delivery windows (the new delivery model). Which section and how many days ahead - never
    // the window's id or its clock time, for the same reason as the slot event above. The same names
    // and props as customer-web's. Declared, not emitted, like the rest of this app's commerce taxonomy.
    /** `section`: `same_day` | `standard`. `dayOffset`: 0 for today. */
    class CheckoutWindowSelected(section: String, dayOffset: Int) :
        AnalyticsEvent("checkout_window_selected", mapOf("section" to section, "day_offset" to dayOffset.toString()))

    /** `reason`: `no_windows` | `none_defined`. */
    class CheckoutWindowsUnavailable(reason: String) :
        AnalyticsEvent("checkout_windows_unavailable", mapOf("reason" to reason))

    // Who delivers. The type and why, and nothing else - never a postcode, an address or the
    // estimate. The same names and props as customer-web's. Declared, not emitted, like the rest of
    // this app's commerce taxonomy.
    /** `type`: `effy` | `courier`. `reason`: `in_coverage` | `out_of_coverage` | `no_window`. */
    class CheckoutDeliveryTypeShown(type: String, reason: String) :
        AnalyticsEvent("checkout_delivery_type_shown", mapOf("type" to type, "reason" to reason))

    /** The server refused a payment because who delivers was not what the screen showed. */
    data object CheckoutDeliveryTypeChanged : AnalyticsEvent("checkout_delivery_type_changed", emptyMap())

    // The delivery fee. Three booleans, never an amount: a fee joined to a session says how
    // far from the hub someone lives. The same names and props as customer-web's. Declared, not
    // emitted, like the rest of this app's commerce taxonomy.
    class DeliveryFeeViewed(free: Boolean, smallOrder: Boolean, surcharge: Boolean) :
        AnalyticsEvent("delivery_fee_viewed", mapOf("free" to free.toString(), "small_order" to smallOrder.toString(), "surcharge" to surcharge.toString()))
    data object CheckoutDeliveryFeeChanged : AnalyticsEvent("checkout_delivery_fee_changed")
    // 114: the cart changed while paying (stock another shopper took); nothing was charged. As customer-web's.
    data object CheckoutStockChanged : AnalyticsEvent("checkout_stock_changed")

    // Points. No amounts, no balance: a balance is account data, not behaviour. The same names
    // and props as customer-web's.
    data object PointsViewed : AnalyticsEvent("points_viewed")

    /** The order's documents. Which document, never its contents or number. */
    data object DeliveryNoteViewed : AnalyticsEvent("delivery_note_viewed")
    data class TaxInvoiceDownloaded(val kind: String) : AnalyticsEvent("tax_invoice_downloaded", mapOf("kind" to kind))
    class CheckoutPointsToggled(on: Boolean) : AnalyticsEvent("checkout_points_toggled", mapOf("on" to on.toString()))
    /** `share`: `part` | `all`. */
    class CheckoutPaidWithPoints(share: String) : AnalyticsEvent("checkout_paid_with_points", mapOf("share" to share))

    // Push (platform-events.md) - the type only, never order/customer data.
    data object PushPermissionPrompted : AnalyticsEvent("push_permission_prompted")
    data object PushPermissionGranted : AnalyticsEvent("push_permission_granted")
    data object PushPermissionDenied : AnalyticsEvent("push_permission_denied")
    /** After the screen it leads to (or its fallback, [fallback] = true) has shown (109 FR-018). */
    class NotificationOpened(type: String, fallback: Boolean = false) :
        AnalyticsEvent("notification_opened", mapOf("type" to type, "fallback" to fallback.toString()))

    // 110 - the inbox. Kind and category only, never the words or what an item is about.
    data object InboxOpened : AnalyticsEvent("inbox_opened", mapOf("surface" to "app"))
    class InboxItemOpened(type: String, category: String, fallback: Boolean = false) :
        AnalyticsEvent("inbox_item_opened", mapOf("type" to type, "category" to category, "fallback" to fallback.toString()))
    class InboxItemArchived(type: String, category: String) :
        AnalyticsEvent("inbox_item_archived", mapOf("type" to type, "category" to category))
    class InboxArchiveUndone(type: String, category: String) :
        AnalyticsEvent("inbox_archive_undone", mapOf("type" to type, "category" to category))
    data object InboxMarkedAllRead : AnalyticsEvent("inbox_marked_all_read")

    // 111 - notification choices and the offers ask. Categories and answers only.
    /** 123: the answer chosen for a kind - both, push, email or off. */
    class NotificationAnswerChosen(category: String, answer: String) :
        AnalyticsEvent("notification_answer_chosen", mapOf("category" to category, "answer" to answer, "surface" to "app"))
    data object OffersAskShown : AnalyticsEvent("offers_ask_shown", mapOf("surface" to "app"))
    class OffersAskAnswered(answer: String) : AnalyticsEvent("offers_ask_answered", mapOf("answer" to answer, "surface" to "app"))
    class OffersStoppedFromInbox(category: String) : AnalyticsEvent("offers_stopped_from_inbox", mapOf("category" to category, "surface" to "app"))

    // 116 - an Effy link opened the app. The page kind only (FR-006).
    class AppLinkOpened(kind: String) : AnalyticsEvent("app_link_opened", mapOf("kind" to kind, "surface" to "app"))

    // 122 - deleting an account and coming back. No ids, no address. The same names as customer-web's.
    data object AccountDeletionStarted : AnalyticsEvent("account_deletion_started", mapOf("surface" to "app"))
    class AccountDeletionCodeSent(resend: Boolean) :
        AnalyticsEvent("account_deletion_code_sent", mapOf("surface" to "app", "trigger" to if (resend) "resend" else "first"))
    data object AccountDeleted : AnalyticsEvent("account_deleted", mapOf("surface" to "app"))
    data object AccountRestoreShown : AnalyticsEvent("account_restore_shown", mapOf("surface" to "app"))
    data object AccountRestored : AnalyticsEvent("account_restored", mapOf("surface" to "app"))
}
