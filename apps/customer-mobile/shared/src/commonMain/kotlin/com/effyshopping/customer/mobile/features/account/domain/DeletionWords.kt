package com.effyshopping.customer.mobile.features.account.domain

/**
 * 122: the timeline, dates and countdown of deleting an account - the Kotlin twin of `account-deletion.ts` in
 * @effy/shared-types, pinned to the same fixtures (`DeletionWordsTest`). What is erased and kept comes from the server.
 * Dates are `YYYY-MM-DD` on Effy's clock, worked out by the server; nothing here reads a clock.
 */
enum class DeletionStepState(val spoken: String) { DONE("Done"), NOW("Now"), LATER("Later") }

data class DeletionStep(val state: DeletionStepState, val whenWords: String, val title: String, val detail: String)

enum class DeletionStage { REVIEW, CLOSED }

/** How long a closed account can be restored; the countdown's full bar. */
const val DELETION_GRACE_DAYS = 30

private val MONTHS = listOf(
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)

private val ISO_DATE = Regex("""^(\d{4})-(\d{2})-(\d{2})$""")

/** "29 December", or "5 January 2027" when its year isn't the reference's. An unreadable date comes back as given. */
fun deletionDate(isoDate: String, reference: String): String {
    val (year, month, day) = ISO_DATE.find(isoDate)?.destructured ?: return isoDate
    val name = MONTHS.getOrNull(month.toInt() - 1) ?: return isoDate
    val words = "${day.toInt()} $name"
    return if (reference.startsWith(year)) words else "$words $year"
}

fun deletionTimeline(stage: DeletionStage, closesOn: String, eraseOn: String): List<DeletionStep> {
    val erase = deletionDate(eraseOn, closesOn)
    val close = deletionDate(closesOn, closesOn)
    val review = stage == DeletionStage.REVIEW
    return listOf(
        if (review) {
            DeletionStep(DeletionStepState.NOW, close, "Your account closes", "You're signed out everywhere. Notifications stop.")
        } else {
            DeletionStep(DeletionStepState.DONE, close, "Your account closed", "You're signed out everywhere.")
        },
        DeletionStep(
            if (review) DeletionStepState.LATER else DeletionStepState.NOW,
            "Until $erase", "You can change your mind", "Sign in to restore everything.",
        ),
        DeletionStep(DeletionStepState.LATER, erase, "Erased for good", "This can't be undone."),
    )
}

/** Under the big number. On the last day there is no number, only the sentence. */
fun daysLeftWords(days: Int): String = when {
    days <= 0 -> "Today is the last day to restore it"
    days == 1 -> "day left to restore it"
    else -> "days left to restore it"
}

/** The countdown as one spoken sentence. */
fun daysLeftSpoken(days: Int): String =
    if (days <= 0) "Today is the last day to restore it." else "$days ${daysLeftWords(days)}."
