// GENERATED FROM packages/shared-types/src/customer.ts (+ problem.ts) - DO NOT EDIT.
// Regenerate: pnpm --filter @effy/shared-types contract:gen
// The wire contract lives in TypeScript ONCE (Principle II); this file is derived and diff-guarded.
// NOTE: PasswordWriteDTO is flattened by design (research D15) - the sealed domain type lives in the app.

package com.effyshopping.customer.mobile.contract

import kotlinx.serialization.*
import kotlinx.serialization.json.*
import kotlinx.serialization.descriptors.*
import kotlinx.serialization.encoding.*

/**
 * A closure already asked for. All dates are YYYY-MM-DD on Effy's clock.
 */
@Serializable
data class ActiveClosureDTO (
    /**
     * False once past, or for a barred account.
     */
    val canRestore: Boolean,

    val closedOn: String,

    /**
     * Calendar days from today to `eraseOn`; 0 on the last day.
     */
    val daysLeft: Long,

    val eraseOn: String,

    /**
     * The date the customer was told has passed: erased, or about to be.
     */
    val past: Boolean
)

/**
 * Changing an existing password; Cognito verifies `currentPassword`.
 */
@Serializable
data class ChangePasswordDTO (
    val currentPassword: String,
    val mode: ChangePasswordMode,
    val newPassword: String
)

@Serializable
enum class ChangePasswordMode(val value: String) {
    @SerialName("change") Change("change");
}

@Serializable
data class ClosureBlockerDTO (
    /**
     * The latest day it can still block (YYYY-MM-DD, Effy's clock). Never null.
     */
    val clearsOn: String,

    /**
     * Where the customer goes to act on it (web).
     */
    val href: String,

    val kind: ClosureBlockerKind,

    /**
     * Shopper-facing reference, e.g. `EFY-HVX2AE`.
     */
    val reference: String,

    /**
     * The same destination as a closed vocabulary (mobile has no URL router).
     */
    val target: Target
)

/**
 * Why a customer cannot be deleted yet. Every blocker must say when it clears (`clearsAt`
 * is non-nullable): earlier rules left frequent shoppers permanently undeletable.
 */
@Serializable
enum class ClosureBlockerKind(val value: String) {
    @SerialName("order_in_transit") OrderInTransit("order_in_transit");
}

/**
 * The same destination as a closed vocabulary (mobile has no URL router).
 */
@Serializable
data class Target (
    val id: String,
    val kind: Kind
)

@Serializable
enum class Kind(val value: String) {
    @SerialName("order") Order("order");
}

/**
 * The step-up challenge for closure (the password flow's masked-destination shape).
 */
@Serializable
data class ClosureChallengeResultDTO (
    val maskedDestination: String
)

/**
 * Everything the customer sees before any irreversible step, and (122) what a refused
 * sign-in reads to learn why: it answers open, closing and barred customers. Side-effect
 * free.
 */
@Serializable
data class ClosurePreviewDTO (
    /**
     * Present only when a request is already live.
     */
    val activeRequest: ActiveClosureDTO? = null,

    /**
     * Empty: closure may proceed.
     */
    val blockers: List<ClosureBlockerDTO>,

    /**
     * Today, and the date it would be erased on if asked for now (YYYY-MM-DD).
     */
    val closesOn: String,

    val erased: List<ErasedItemDTO>,
    val eraseOn: String,

    /**
     * For "Welcome back, …".
     */
    val givenName: String? = null,

    /**
     * The points lost when closure becomes final, and their value, told before confirming.
     */
    val pointsHeld: Long? = null,

    val pointsValueAmount: String? = null,
    val retained: List<RetainedItemDTO>
)

/**
 * Something erased (`ERASED_ITEMS`), and something kept with the reason (`KEPT_ITEMS`):
 * account-deletion.ts.
 */
@Serializable
data class ErasedItemDTO (
    val key: String,
    val label: String
)

@Serializable
data class RetainedItemDTO (
    val key: String,
    val reason: String,
    val title: String
)

/**
 * Confirming closure: the code pays for it; a session alone may not.
 */
@Serializable
data class ClosureRequestDTO (
    val code: String
)

/**
 * Cancels a live closure during the grace window. An explicit call, never inferred from a
 * read: the gate would refuse it, and any holder of the token would un-delete the account
 * by opening the app.
 */
@Serializable
data class ClosureRestoreResultDTO (
    val restoredAt: String
)

@Serializable
data class ClosureResultDTO (
    val closedOn: String,

    /**
     * The date the customer is now owed (YYYY-MM-DD).
     */
    val eraseOn: String,

    val maskedDestination: String
)

/**
 * Where a customer is in closure. `"closing"`: the grace window is running and every
 * request is refused except restore.
 *
 * Has this customer asked to be deleted? Not a value of `status`, which is a platform
 * sanction the customer cannot influence (a customer can be barred and closing). An erased
 * account (113) is never served: its row stays, emptied, only so orders and points keep
 * their owner (`erased`, refused by every customer route).
 */
@Serializable
enum class ClosureState(val value: String) {
    @SerialName("closing") Closing("closing"),
    @SerialName("open") Open("open");
}

/**
 * How a customer proved who they are. Telemetry and UI only, never an authorization input.
 */
@Serializable
enum class CredentialRoute(val value: String) {
    @SerialName("google") Google("google"),
    @SerialName("otp") Otp("otp"),
    @SerialName("password") Password("password");
}

/**
 * The platform's own record of a customer, authoritative for access: a `barred` customer is
 * refused whatever their credential. No `role`: the customer pool has no groups (which also
 * keeps the session cookies under the browser's size limit).
 */
@Serializable
data class CustomerDTO (
    /**
     * The picture the customer chose to be shown as - an id from `AVATARS`, the one list both
     * apps offer. `null` until they choose; the app then shows `CUSTOMER_DEFAULT_AVATAR`, the
     * shopping bag, which is on the list too.
     */
    val avatar: String? = null,

    /**
     * Has this customer asked to be deleted? Not a value of `status`, which is a platform
     * sanction the customer cannot influence (a customer can be barred and closing). An erased
     * account (113) is never served: its row stays, emptied, only so orders and points keep
     * their owner (`erased`, refused by every customer route).
     */
    val closureState: ClosureState,

    val createdAt: String,

    /**
     * The verified email: the identity key across every credential route.
     */
    val email: String,

    /**
     * How reliably the platform can reach this email. Authenticated surfaces only: on a sign-in
     * screen it would reveal whether an address has an account. `"reachable"` when nothing is
     * known. No reason or diagnostic (those stay in back-office).
     */
    val emailDelivery: EmailDeliveryState,

    val familyName: String? = null,

    /**
     * First and last name, captured at registration and mapped onto Cognito's `given_name` /
     * `family_name`. Nullable: a federated provider may assert neither, and no name is invented.
     */
    val givenName: String? = null,

    /**
     * Does this account have a password? The platform holds it because Cognito cannot be asked.
     * The account page branches on this only, never on how the customer signed in.
     */
    val hasPassword: Boolean,

    val id: String,

    /**
     * When the password last changed; `null` means never, a complete state for an email-code
     * customer.
     */
    val passwordUpdatedAt: String? = null,

    /**
     * A self-asserted contact phone, never verified: never shown with a verified mark and never
     * accepted by any identity or recovery path (so there is no `phoneVerified`). Distinct from
     * `AddressDTO.phone`, the per-address delivery contact; neither overrides the other.
     */
    val phone: String? = null,

    val status: CustomerStatus
)

/**
 * How reliably the platform can reach this email. Authenticated surfaces only: on a sign-in
 * screen it would reveal whether an address has an account. `"reachable"` when nothing is
 * known. No reason or diagnostic (those stay in back-office).
 *
 * The platform's conclusion about reaching an address, from per-message outcomes (a
 * successful `SendEmail` proves nothing):
 * - `reachable` the last outcome was a delivery, or nothing is known.
 * - `soft_failing` a transient failure; informational, gates nothing.
 * - `undeliverable` a permanent failure; a lockout for the passwordless audiences.
 * - `complained` marked as spam; surfaced, but never bars sign-in (it usually means someone
 * typed  a stranger's address).
 */
@Serializable
enum class EmailDeliveryState(val value: String) {
    @SerialName("complained") Complained("complained"),
    @SerialName("reachable") Reachable("reachable"),
    @SerialName("soft_failing") SoftFailing("soft_failing"),
    @SerialName("undeliverable") Undeliverable("undeliverable");
}

/**
 * A customer's standing with Effy: platform-owned, never derived from a token claim.
 */
@Serializable
enum class CustomerStatus(val value: String) {
    @SerialName("active") Active("active"),
    @SerialName("barred") Barred("barred");
}

/**
 * PUT /customer/v1/avatar: one of the offered avatars (`isOfferedAvatar`); answered with
 * the fresh `CustomerDTO`.
 */
@Serializable
data class CustomerAvatarRequestDTO (
    val avatar: String
)

/**
 * GET /customer/v1/points: the balance and a page of history in one answer (every points
 * screen shows both). `?cursor=` pages it.
 */
@Serializable
data class CustomerPointsDTO (
    val centsPerPoint: Long,
    val history: PointsHistoryPageDTO,

    /**
     * The soonest lot to expire; null when nothing is due.
     */
    val nextExpiry: CustomerPointsNextExpiry? = null,

    val points: Long,
    val valueAmount: String
)

@Serializable
data class PointsHistoryPageDTO (
    val entries: List<PointsHistoryEntryDTO>,

    /**
     * Absent on the last page.
     */
    val nextCursor: String? = null
)

/**
 * One history line as the customer sees it.
 */
@Serializable
data class PointsHistoryEntryDTO (
    val at: String,

    /**
     * Credits only: the last date these points can be used (yyyy-mm-dd, Melbourne).
     */
    val expiresOn: String? = null,

    val id: String,
    val kind: PointsEntryKind,
    val orderNumber: String? = null,

    /**
     * Signed.
     */
    val points: Long,

    val valueAmount: String,

    /**
     * The sentence to show, decided by the server from the reason.
     */
    val words: String
)

/**
 * Every kind of change to a balance. Credits are positive, debits negative.
 */
@Serializable
enum class PointsEntryKind(val value: String) {
    @SerialName("auto_credit") AutoCredit("auto_credit"),
    @SerialName("expired") Expired("expired"),
    @SerialName("forfeited") Forfeited("forfeited"),
    @SerialName("returned") Returned("returned"),
    @SerialName("spent") Spent("spent"),
    @SerialName("staff_credit") StaffCredit("staff_credit"),
    @SerialName("staff_debit") StaffDebit("staff_debit");
}

@Serializable
data class CustomerPointsNextExpiry (
    val date: String,
    val points: Long
)

@Serializable
data class InboxArchiveDTO (
    val archived: Boolean,
    val id: String
)

/**
 * `PATCH …/{id}`.
 */
@Serializable
data class InboxArchiveRequest (
    val archived: Boolean
)

/**
 * `GET …/unseen-count` and `POST …/seen`.
 */
@Serializable
data class InboxCountDTO (
    val unseenCount: Double
)

/**
 * `POST …/seen` and `POST …/read-all`: the createdAt of the newest item the person was
 * shown.
 */
@Serializable
data class InboxCutoffRequest (
    val before: String
)

/**
 * `GET /{audience}/v1/notifications`.
 */
@Serializable
data class InboxPageDTO (
    /**
     * First page only: the categories that have listed items. null on later pages.
     */
    val categories: List<String>? = null,

    /**
     * Newest first.
     */
    val items: List<InboxItemDTO>,

    /**
     * null at the end.
     */
    val nextCursor: String? = null,

    /**
     * Important unread items still pinned; first page only, otherwise empty. Never repeated in
     * `items`.
     */
    val pinned: List<InboxItemDTO>,

    val unseenCount: Double
)

/**
 * One notification in a list.
 */
@Serializable
data class InboxItemDTO (
    val body: String,
    val category: String,

    /**
     * ISO 8601.
     */
    val createdAt: String,

    /**
     * As stored (109's vocabulary); parse it with the same lenient parser as a push.
     */
    val destination: Map<String, String>,

    /**
     * "Ends Sun", only for offers, news, announcements and important items with an end;
     * otherwise null.
     */
    val endsLabel: String? = null,

    val id: String,

    /**
     * A message's picture (112), at Effy's public picture address; null for everything else.
     */
    @SerialName("imageUrl")
    val imageURL: String? = null,

    val importance: Importance,

    /**
     * The order it is about, as the customer knows it ("EFY-7K2M9P"); null when it is not about
     * an order.
     */
    val orderNumber: String? = null,

    val pinnedUntil: String? = null,
    val readAt: String? = null,

    /**
     * What it belongs to (123): the one order or the one run it is about, so everything about
     * it is one row (`foldInbox`). Worked out when the inbox is read; null for an item that
     * stands alone.
     */
    val thread: String? = null,

    val title: String,
    val type: String
)

@Serializable
enum class Importance(val value: String) {
    @SerialName("important") Important("important"),
    @SerialName("normal") Normal("normal");
}

/**
 * `POST …/read-all`.
 */
@Serializable
data class InboxReadAllDTO (
    val unseenCount: Double,
    val updated: Double
)

/**
 * `GET` / `PATCH /customer/v1/notification-preferences`.
 */
@Serializable
data class NotificationPreferencesDTO (
    /**
     * Show the one-time offers ask: they have never answered and have at least one paid order.
     */
    val askForOffers: Boolean,

    val categories: List<PreferenceCategoryDTO>,
    val consent: MarketingConsentDTO,

    /**
     * 115: the marketing-EMAIL wording version current now; sent back as `emailWordingVersion`
     * when turning email on.
     */
    val emailWordingVersion: String,

    /**
     * The consent wording version the server holds as current.
     */
    val wordingVersion: String
)

/**
 * One category as the customer sees it: the effective choice per channel (theirs, else the
 * default).
 */
@Serializable
data class PreferenceCategoryDTO (
    val category: String,

    /**
     * The channels the customer may change; empty when required.
     */
    val changeable: List<PreferenceChannel>,

    val email: Boolean,
    val marketing: Boolean,

    /**
     * For a marketing category, the push choice; it takes effect only while consent is granted.
     */
    val push: Boolean,

    val required: Boolean
)

@Serializable
enum class PreferenceChannel(val value: String) {
    @SerialName("email") Email("email"),
    @SerialName("push") Push("push");
}

@Serializable
data class MarketingConsentDTO (
    val news: ConsentStateDTO,
    val offers: ConsentStateDTO
)

@Serializable
data class ConsentStateDTO (
    /**
     * ISO 8601; null when they have never answered.
     */
    val answeredAt: String? = null,

    val granted: Boolean
)

/**
 * `PATCH /customer/v1/notification-preferences`: all or nothing.
 */
@Serializable
data class NotificationPreferencesChange (
    val changes: List<PreferenceChoiceChange>? = null,
    val consent: ConsentChange? = null,

    /**
     * 115: the marketing-email wording shown; required when a change turns email ON for offers
     * or news, and must be the current one (else 409 `consent_wording_changed`). Email for a
     * category also needs that category's yes (else 400 `consent_required`).
     */
    val emailWordingVersion: String? = null,

    val surface: ConsentSurface,

    /**
     * Where a consent answer was given; required with `consent`.
     */
    val via: ConsentVia? = null,

    /**
     * The wording version shown; required with `consent`, and must be the current one (else
     * 409).
     */
    val wordingVersion: String? = null
)

@Serializable
data class PreferenceChoiceChange (
    val category: String,
    val channel: PreferenceChannel,
    val enabled: Boolean
)

@Serializable
data class ConsentChange (
    val news: Boolean? = null,
    val offers: Boolean? = null
)

@Serializable
enum class ConsentSurface(val value: String) {
    @SerialName("app") App("app"),
    @SerialName("web") Web("web");
}

/**
 * Where a consent answer was given; required with `consent`.
 */
@Serializable
enum class ConsentVia(val value: String) {
    @SerialName("inbox") Inbox("inbox"),
    @SerialName("prompt") Prompt("prompt"),
    @SerialName("settings") Settings("settings");
}

/**
 * `POST /{audience}/v1/notifications/{id}/read` (109): the caller's own notification, now
 * read. `destination` is the stored one, as a plain object, so an app parses it with the
 * same lenient parser it uses for a push.
 */
@Serializable
data class NotificationReadResponseDTO (
    val destination: Map<String, String>,

    @SerialName("notificationId")
    val notificationID: String,

    /**
     * ISO 8601. The first read time; a repeat keeps it.
     */
    val readAt: String
)

/**
 * The step-up result: a masked destination only, never the address or the code.
 */
@Serializable
data class PasswordChallengeResultDTO (
    /**
     * e.g. `j•••@example.com`
     */
    val maskedDestination: String
)

/**
 * Setting a first password: the code pays for it; a session alone may not.
 *
 * Changing an existing password; Cognito verifies `currentPassword`.
 */
@Serializable
data class PasswordWriteDTO (
    /**
     * The step-up code, emailed to the account's verified address.
     */
    val code: String? = null,

    val mode: PasswordWriteDTOMode,
    val newPassword: String,
    val currentPassword: String? = null
)

@Serializable
enum class PasswordWriteDTOMode(val value: String) {
    @SerialName("change") Change("change"),
    @SerialName("set") Set("set");
}

/**
 * After a password write every session is revoked (Cognito's revocation is all-or-nothing),
 * this one included.
 */
@Serializable
data class PasswordWriteResultDTO (
    val allSessionsRevoked: Boolean,
    val customer: CustomerDTO
)

/**
 * GET /customer/v1/points
 */
@Serializable
data class PointsBalanceDTO (
    val centsPerPoint: Long,

    /**
     * The soonest lot to expire; null when nothing is due.
     */
    val nextExpiry: PointsBalanceNextExpiry? = null,

    val points: Long,
    val valueAmount: String
)

@Serializable
data class PointsBalanceNextExpiry (
    val date: String,
    val points: Long
)

@Serializable
data class ProblemJSON (
    /**
     * A stable refusal code where the route defines one (e.g. `delivery_day_changed`), mapped
     * by the client to its own copy; `detail` is prose.
     */
    val code: String? = null,

    val detail: String? = null,

    /**
     * Field issues (the wire key is `errors`).
     */
    val errors: List<ProblemFieldIssue>? = null,

    val instance: String? = null,
    val status: Double,
    val title: String,
    val type: String
)

/**
 * RFC 9457 problem+json: the platform's one machine-readable error shape.
 */
@Serializable
data class ProblemFieldIssue (
    /**
     * The offending field path, or for a whole-request refusal a stable machine-readable code
     * (e.g. `cap_below_floor`, `bands_required`), so the client can say which rule was broken.
     */
    val field: String,

    val message: String
)

/**
 * Completes "forgot password" through the backend.
 */
@Serializable
data class ResetConfirmDTO (
    val code: String,
    val email: String,
    val newPassword: String
)

/**
 * Setting a first password: the code pays for it; a session alone may not.
 */
@Serializable
data class SetPasswordDTO (
    /**
     * The step-up code, emailed to the account's verified address.
     */
    val code: String,

    val mode: SetPasswordMode,
    val newPassword: String
)

@Serializable
enum class SetPasswordMode(val value: String) {
    @SerialName("set") Set("set");
}

/**
 * What a customer may change about themselves. No `email` (an identity operation), `status`
 * (platform-owned), `hasPassword` (a consequence of the password routes) or `closureState`
 * (only the closure routes write it, after a fresh code).
 */
@Serializable
data class UpdateCustomerDTO (
    val familyName: String? = null,
    val givenName: String? = null,

    /**
     * Send `""` to clear, never `null`: the mobile client drops nulls, so `null` reads as "not
     * sent".
     */
    val phone: String? = null
)
