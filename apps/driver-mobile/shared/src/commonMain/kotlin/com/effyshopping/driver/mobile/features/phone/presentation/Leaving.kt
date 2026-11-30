package com.effyshopping.driver.mobile.features.phone.presentation

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.effyshopping.driver.mobile.core.phones.HandOverReason
import com.effyshopping.driver.mobile.core.phones.HandOverResult
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.platform.FullScreenWindow
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverHero
import com.effyshopping.driver.mobile.core.presentation.DriverHeroTone
import com.effyshopping.driver.mobile.core.presentation.DriverPlainLine
import com.effyshopping.driver.mobile.core.presentation.DriverStop
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_package
import com.effyshopping.driver.mobile.resources.lucide_refresh_cw
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** One request to leave: why, whether it ends a shift, and what the driver has already been shown. */
data class LeaveAsk(
    val reason: HandOverReason,
    val endsShift: Boolean = false,
    val seenRefused: Boolean = false,
    val despiteHolding: Boolean = false,
)

/** A driver leaving - an Effy phone, or a shift on their own - and what stands in the way. */
class Leaving internal constructor(private val scope: CoroutineScope, private val run: suspend (LeaveAsk) -> HandOverResult, private val onDone: () -> Unit) {
    internal var ask by mutableStateOf<LeaveAsk?>(null)
        private set
    /** Null while it is being tried. */
    internal var stopped by mutableStateOf<HandOverResult?>(null)
        private set

    val inHand: Boolean get() = ask != null

    fun start(next: LeaveAsk) {
        if (ask != null && stopped == null) return
        ask = next
        stopped = null
        scope.launch {
            val answer = run(next)
            if (answer == HandOverResult.Done) {
                ask = null
                onDone()
            } else {
                stopped = answer
            }
        }
    }

    internal fun giveUp() {
        ask = null
        stopped = null
    }
}

@Composable
fun rememberLeaving(run: suspend (LeaveAsk) -> HandOverResult, onDone: () -> Unit = {}): Leaving {
    val scope = rememberCoroutineScope()
    val tried = rememberUpdatedState(run)
    val done = rememberUpdatedState(onDone)
    return remember { Leaving(scope, { tried.value(it) }, { done.value() }) }
}

/** Full screen, over any sheet, until it is answered. */
@Composable
fun LeavingWindows(leaving: Leaving) {
    val ask = leaving.ask ?: return
    val back = if (ask.reason.canWait) leaving::giveUp else null
    val again = { leaving.start(ask) }
    FullScreenWindow {
        when (val at = leaving.stopped) {
            null, HandOverResult.Done -> LeavingScreen(null, emptyList(), onRetry = {}, onBack = null)
            is HandOverResult.Waiting -> LeavingScreen(at.count, at.labels, onRetry = again, onBack = back)
            is HandOverResult.Refused -> RefusedWorkScreen(at.actions.map { it.label }, onContinue = { leaving.start(ask.copy(seenRefused = true)) })
            is HandOverResult.Holding -> HoldingScreen(at.items, onBack = leaving::giveUp, onAnyway = { leaving.start(ask.copy(despiteHolding = true)) })
            HandOverResult.NotEnded -> NotEndedScreen(onRetry = again, onBack = leaving::giveUp)
        }
    }
}

/** Packages are still theirs. Checked in first, or said out loud. */
@Composable
fun HoldingScreen(items: List<String>, onBack: () -> Unit, onAnyway: () -> Unit) {
    DriverStop(
        title = SharedPhoneWords.holding(items.size), text = SharedPhoneWords.of("endShift.holdingText"),
        hero = { DriverHero(Res.drawable.lucide_package, DriverHeroTone.Problem) },
        more = { items.forEachIndexed { i, l -> DriverPlainLine(l, Res.drawable.lucide_package, last = i == items.lastIndex) } },
    ) {
        DriverButton(SharedPhoneWords.of("handover.back"), onClick = onBack, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("endShift.anyway"), onClick = onAnyway, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
fun NotEndedScreen(onRetry: () -> Unit, onBack: () -> Unit) {
    DriverStop(
        title = SharedPhoneWords.of("endShift.failed"), text = SharedPhoneWords.of("endShift.failedText"),
        hero = { DriverHero(Res.drawable.lucide_circle_alert, DriverHeroTone.Problem) },
    ) {
        DriverButton(SharedPhoneWords.of("handover.retry"), onClick = onRetry, icon = Res.drawable.lucide_refresh_cw, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("handover.back"), onClick = onBack, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
    }
}
