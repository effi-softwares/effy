package com.effyshopping.mobile.kit.live

/**
 * Every kind of thing a live update may name: a closed list mirroring `LIVE_KINDS` in
 * `packages/shared-types/src/live.ts` (its test fails if the two differ). An update carries only its
 * kind, so a duplicate or late one is harmless.
 */
enum class LiveKind(val wire: String) {
    ORDERS("orders"),
    STOCK("stock"),
    ATTENTION("attention"),
    WORK("work"),
    DISPATCH("dispatch"),
    SLOTS("slots"),
    REVIEW("review"),

    /** The customer's points balance changed. */
    POINTS("points"),

    /** Where Effy delivers changed. Back-office only. */
    COVERAGE("coverage"),

    /** A delivery fee plan changed. Back-office only. */
    PRICING("pricing"),

    /** A promotion or display group changed. Back-office only. */
    PROMOTIONS("promotions"),

    /** The category tree, the attribute library or an attachment changed (101). Back-office and every shop. */
    TAXONOMY("taxonomy"),

    /** A product's sale state or Effy's handling of it changed (102). Back-office and the product's shop. */
    PRODUCTS("products"),

    /** A person's notification inbox changed (110): re-read the bell count, and the inbox if it is open. */
    INBOX("inbox"),

    /** A back-office message changed (112). Back-office only; the apps never receive it. */
    MESSAGES("messages"),

    /** A clean-up ran or the abandon time changed (113). Back-office only; the apps never receive it. */
    HOUSEKEEPING("housekeeping"),

    /** A back-office team member changed (119). Back-office only; the apps never receive it. */
    TEAM("team"),

    /** An Effy phone, a sign-in on one, or a driver's PIN changed (124). Back-office only; the apps never receive it. */
    PHONES("phones"),

    /** This driver's sign-in was ended by the office, or their phone removed (124). The driver's own channel. */
    PHONE("phone"),

    /** Store review access changed (129). Back-office only; the apps never receive it. */
    REVIEWERS("reviewers"),

    /** A card dispute was recorded or moved on (130). Back-office only; the apps never receive it. */
    DISPUTES("disputes");

    companion object {
        /** `null` for a kind this build has never heard of (a newer backend). */
        fun fromWire(wire: String?): LiveKind? = entries.firstOrNull { it.wire == wire }
    }
}

/** What the app shows about the channel itself. */
enum class LiveState {
    /** Subscribed: updates arrive. Nothing is shown. */
    LIVE,

    /** Connecting, or lost and trying again. Shown only if it lasts. */
    RECONNECTING,

    /** No channel for this person, signed out, or in the background. */
    OFF,
}
