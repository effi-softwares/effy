package com.effyshopping.customer.mobile.features.checkout.presentation

import androidx.compose.runtime.Composable
import com.effyshopping.customer.mobile.core.presentation.EffyRadioRow
import com.effyshopping.customer.mobile.core.presentation.EffyRows
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.features.checkout.domain.ChosenDay
import com.effyshopping.customer.mobile.features.checkout.domain.EffyDays

/**
 * 133 US2 - "Choose another day": the days this order can be delivered, as a sheet (never a dialog or a drop-down;
 * `mobile-guard.sh`). Only the days the quote offers - never a closed or full one - each in the day words
 * (`DeliveryDayWords`, pinned to the website's). Choosing one closes the sheet; the fee is the same whichever day.
 */
@Composable
internal fun DeliveryDaySheet(
    effy: EffyDays,
    chosen: ChosenDay?,
    nowEpochMillis: Long,
    enabled: Boolean,
    onChoose: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    EffySheet(title = DeliveryDayWords.CHOOSE_ANOTHER, onDismiss = onDismiss, cancelLabel = null) {
        EffyRows {
            effy.choosableDays.forEach { day ->
                EffyRadioRow(
                    label = DeliveryDayWords.arrivesLine(day, nowEpochMillis),
                    supporting = DeliveryDayWords.formatDeliveryDay(day),
                    selected = chosen?.date == day,
                    enabled = enabled,
                    onClick = { onChoose(day) },
                )
            }
        }
    }
}
