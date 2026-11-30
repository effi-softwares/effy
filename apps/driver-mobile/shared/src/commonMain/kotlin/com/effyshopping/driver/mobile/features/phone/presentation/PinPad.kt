package com.effyshopping.driver.mobile.features.phone.presentation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.phones.PIN_LENGTH
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.LocalReducedMotion
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_chevron_left
import com.effyshopping.driver.mobile.resources.lucide_circle_alert
import com.effyshopping.driver.mobile.resources.lucide_delete
import com.effyshopping.driver.mobile.resources.lucide_smartphone

/** The circle that stands for a driver: their initials. */
@Composable
internal fun Initials(text: String, size: androidx.compose.ui.unit.Dp, quiet: Boolean = false) {
    val scheme = MaterialTheme.colorScheme
    Box(
        Modifier.size(size).clip(CircleShape).background(if (quiet) scheme.surfaceVariant else EffyRoles.primaryMuted).clearAndSetSemantics {},
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text, fontSize = (size.value * 0.36f).sp, fontWeight = FontWeight.SemiBold,
            color = if (quiet) scheme.onSurfaceVariant else scheme.primary,
        )
    }
}

/** Which phone this is, at the top of every screen before work. */
@Composable
internal fun PhoneName(name: String, modifier: Modifier = Modifier) {
    Row(
        modifier.clip(com.effyshopping.driver.mobile.design.EffyStorefrontShape.small).background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        DriverIcon(Res.drawable.lucide_smartphone, size = 14.dp)
        Text(name, style = MaterialTheme.typography.labelMedium)
    }
}

/** Six dots. A wrong PIN shakes them once; with reduced motion the words alone say it. */
@Composable
private fun PinDots(filled: Int, wrongTimes: Int) {
    val shift = remember { Animatable(0f) }
    val still = LocalReducedMotion.current
    LaunchedEffect(wrongTimes) {
        if (wrongTimes == 0 || still) return@LaunchedEffect
        for (x in listOf(10f, -10f, 7f, -7f, 4f, 0f)) shift.animateTo(x, tween(45))
    }
    Row(
        Modifier.offset(x = shift.value.dp).semantics { contentDescription = "$filled of $PIN_LENGTH digits entered" },
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        repeat(PIN_LENGTH) { i ->
            val on = i < filled
            Box(
                Modifier.size(16.dp).clip(CircleShape)
                    .background(if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.background)
                    .border(2.dp, if (on) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant, CircleShape),
            )
        }
    }
}

@Composable
private fun Key(label: String, enabled: Boolean, modifier: Modifier, onPress: () -> Unit, content: @Composable () -> Unit) {
    Box(
        modifier.height(64.dp).clip(com.effyshopping.driver.mobile.design.EffyStorefrontShape.card)
            .clickable(enabled = enabled, role = Role.Button, onClick = onPress).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** The PIN keypad. Digits only, never a system keyboard: nothing suggests, learns or stores what is typed. */
@Composable
internal fun PinKeypad(enabled: Boolean, onDigit: (Char) -> Unit, onDelete: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().widthIn(max = 420.dp).padding(horizontal = 32.dp).alpha(if (enabled) 1f else 0.38f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (row in listOf("123", "456", "789", " 0<")) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                for (c in row) when (c) {
                    ' ' -> Spacer(Modifier.weight(1f))
                    '<' -> Key("Delete", enabled, Modifier.weight(1f), onDelete) { DriverIcon(Res.drawable.lucide_delete, size = 26.dp) }
                    else -> Key(c.toString(), enabled, Modifier.weight(1f), { onDigit(c) }) { Text(c.toString(), fontSize = 28.sp, fontWeight = FontWeight.Medium) }
                }
            }
        }
    }
}

/**
 * A PIN screen: who or what, the dots, what went wrong in words, the keypad. [onComplete] is called with the sixth digit;
 * the caller clears [pin] when it was not right.
 */
@Composable
fun PinScreen(
    pin: String,
    onPinChange: (String) -> Unit,
    onComplete: (String) -> Unit,
    prompt: String,
    modifier: Modifier = Modifier,
    title: String? = null,
    initials: String? = null,
    phoneName: String? = null,
    backLabel: String? = null,
    onBack: (() -> Unit)? = null,
    problem: String? = null,
    wrongTimes: Int = 0,
    busy: Boolean = false,
    enabled: Boolean = true,
    topStart: (@Composable () -> Unit)? = null,
    notice: (@Composable () -> Unit)? = null,
    footer: @Composable ColumnScope.() -> Unit = {},
) {
    Column(modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(
            Modifier.fillMaxWidth().padding(start = 4.dp, end = 20.dp, top = 8.dp).height(56.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            if (onBack != null) {
                Box(
                    Modifier.size(DriverSize.target).clip(CircleShape).clickable(enabled = !busy, role = Role.Button, onClick = onBack)
                        .semantics { contentDescription = backLabel ?: "Back" },
                    contentAlignment = Alignment.Center,
                ) { DriverIcon(Res.drawable.lucide_chevron_left, size = 26.dp, tint = MaterialTheme.colorScheme.primary) }
            } else {
                Box(Modifier.padding(start = 16.dp)) { topStart?.invoke() }
            }
            phoneName?.let { PhoneName(it) }
        }
        // The words scroll on a short phone or with large text; the keypad never leaves the screen.
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            initials?.let { Initials(it, 72.dp) }
            title?.let { Text(it, fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() }) }
            Text(
                if (busy) SharedPhoneWords.of("pin.signingIn") else prompt,
                style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center,
            )
            Box(Modifier.padding(top = 14.dp, bottom = 6.dp)) { PinDots(pin.length, wrongTimes) }
            if (problem != null) {
                Row(
                    Modifier.semantics { liveRegion = LiveRegionMode.Assertive },
                    horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically,
                ) {
                    DriverIcon(Res.drawable.lucide_circle_alert, size = 18.dp)
                    Text(problem, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium))
                }
            }
            notice?.invoke()
        }
        PinKeypad(
            enabled = enabled && !busy,
            onDigit = { d ->
                if (pin.length < PIN_LENGTH) {
                    val next = pin + d
                    onPinChange(next)
                    if (next.length == PIN_LENGTH) onComplete(next)
                }
            },
            onDelete = { onPinChange(pin.dropLast(1)) },
        )
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, content = footer)
    }
}

/** A quiet action under a keypad. */
@Composable
fun PinLink(label: String, onClick: () -> Unit, enabled: Boolean = true) {
    Box(
        Modifier.height(DriverSize.target).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), color = MaterialTheme.colorScheme.primary) }
}

/** "14:32" until [untilMillis]. A clock on the screen: nothing is read by it. */
internal fun countdown(untilMillis: Long, nowMillis: Long): String {
    val s = ((untilMillis - nowMillis).coerceAtLeast(0) + 999) / 1000
    return "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
}
