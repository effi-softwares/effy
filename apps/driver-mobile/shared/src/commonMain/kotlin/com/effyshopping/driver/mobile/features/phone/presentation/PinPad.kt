package com.effyshopping.driver.mobile.features.phone.presentation

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.phones.PIN_LENGTH
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.LocalReducedMotion
import com.effyshopping.driver.mobile.core.presentation.driverStep
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_check
import com.effyshopping.driver.mobile.resources.lucide_chevron_left
import com.effyshopping.driver.mobile.resources.lucide_delete
import com.effyshopping.driver.mobile.resources.lucide_smartphone
import org.jetbrains.compose.resources.DrawableResource
import kotlin.math.PI
import kotlin.math.sin

/** The circle that stands for a driver: their initials. [badge] is a small glyph on its edge (a lock). */
@Composable
internal fun Initials(text: String, size: Dp, quiet: Boolean = false, badge: DrawableResource? = null) {
    val scheme = MaterialTheme.colorScheme
    Box(Modifier.size(size).clearAndSetSemantics {}) {
        Box(
            Modifier.fillMaxSize().clip(CircleShape).background(if (quiet) scheme.surfaceVariant else EffyRoles.primaryMuted),
            contentAlignment = Alignment.Center,
        ) {
            Text(text, fontSize = (size.value * 0.36f).sp, fontWeight = FontWeight.SemiBold, color = if (quiet) scheme.onSurfaceVariant else EffyRoles.link)
        }
        badge?.let {
            Box(
                Modifier.align(Alignment.BottomEnd).offset(size * 0.06f, size * 0.06f).size(size * 0.36f).clip(CircleShape).background(scheme.background).padding(size * 0.035f)
                    .clip(CircleShape).background(EffyRoles.problemFill),
                contentAlignment = Alignment.Center,
            ) { DriverIcon(it, size = size * 0.17f, tint = EffyRoles.onProblemFill) }
        }
    }
}

/** Their initials while the platform answers: an arc goes round as it checks, and they turn into a green tick when it says yes. */
@Composable
private fun CheckedInitials(text: String, size: Dp, checking: Boolean, good: Boolean) {
    val still = LocalReducedMotion.current
    val link = EffyRoles.link
    val brand = EffyRoles.brandFill
    val ring by animateFloatAsState(if (checking || good) 1f else 0f, tween(200), label = "ring")
    val turn = if (checking && !still) {
        rememberInfiniteTransition(label = "checking").animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing), RepeatMode.Restart), label = "turn").value
    } else {
        0f
    }
    val ground by animateColorAsState(if (good) brand else EffyRoles.primaryMuted, tween(220), label = "ground")
    Box(Modifier.size(size + 14.dp).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val w = 3.dp.toPx()
            if (ring > 0f) {
                drawArc(
                    if (good) brand else link, turn - 90f, if (good || still) 360f else 100f, false,
                    Offset(w / 2, w / 2), Size(this.size.width - w, this.size.height - w), alpha = ring, style = Stroke(w, cap = StrokeCap.Round),
                )
            }
        }
        Box(Modifier.size(size).clip(CircleShape).background(ground), contentAlignment = Alignment.Center) {
            AnimatedContent(good, transitionSpec = { driverStep(forward = true, still = true) }, label = "tick") { done ->
                if (done) DriverIcon(Res.drawable.lucide_check, size = size * 0.46f, tint = EffyRoles.brandForeground)
                else Text(text, fontSize = (size.value * 0.36f).sp, fontWeight = FontWeight.SemiBold, color = link)
            }
        }
    }
}

/** Which phone this is, quietly, at the top of every screen before work. */
@Composable
internal fun PhoneName(name: String, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        DriverIcon(Res.drawable.lucide_smartphone, size = 15.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            name, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 150.dp),
        )
    }
}

/** Back, at the top left of a screen before work. */
@Composable
internal fun BackChevron(label: String, enabled: Boolean = true, onBack: () -> Unit) {
    Box(
        Modifier.size(DriverSize.target).clip(CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onBack).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { DriverIcon(Res.drawable.lucide_chevron_left, size = 26.dp, tint = EffyRoles.link) }
}

/** How far through choosing a PIN: a short bar per step, filling as it is reached. */
@Composable
private fun StepBars(step: Int, modifier: Modifier = Modifier) {
    val words = SharedPhoneWords.of("choose.step", "n" to step)
    val still = LocalReducedMotion.current
    Row(modifier.clearAndSetSemantics { contentDescription = words }, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        repeat(2) { i ->
            val full by animateFloatAsState(if (i < step) 1f else 0f, if (still) snap() else tween(320), label = "step")
            Box(Modifier.width(28.dp).height(4.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant)) {
                Box(Modifier.fillMaxWidth(full).height(4.dp).clip(CircleShape).background(EffyRoles.link))
            }
        }
    }
}

/**
 * Six dots. Each fills with a small pop; they ride a wave while the PIN is checked, turn green when it is right, and
 * shake once and go rose when it is not. With reduced motion they only fill, and the words alone say the rest.
 */
@Composable
private fun PinDots(filled: Int, wrongTimes: Int, checking: Boolean, good: Boolean, wrong: Boolean) {
    val shift = remember { Animatable(0f) }
    val still = LocalReducedMotion.current
    val haptics = LocalHapticFeedback.current
    LaunchedEffect(wrongTimes) {
        if (wrongTimes == 0) return@LaunchedEffect
        haptics.performHapticFeedback(HapticFeedbackType.Reject)
        if (!still) for (x in listOf(12f, -10f, 8f, -6f, 3f, 0f)) shift.animateTo(x, tween(50))
    }
    LaunchedEffect(good) { if (good) haptics.performHapticFeedback(HapticFeedbackType.Confirm) }
    val wave = if (checking && !still) {
        rememberInfiniteTransition(label = "wave").animateFloat(0f, 1f, infiniteRepeatable(tween(1100, easing = LinearEasing), RepeatMode.Restart), label = "wave")
    } else {
        null
    }
    val scheme = MaterialTheme.colorScheme
    val on = if (good) EffyRoles.brand else EffyRoles.link
    Row(
        Modifier.offset(x = shift.value.dp).clearAndSetSemantics { contentDescription = "$filled of $PIN_LENGTH digits entered" },
        horizontalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        repeat(PIN_LENGTH) { i ->
            val full = i < filled
            val pop by animateFloatAsState(if (full) 1f else 0f, if (still) snap() else spring(dampingRatio = 0.45f, stiffness = 700f), label = "dot")
            val ink by animateColorAsState(if (full) on else if (wrong) EffyRoles.problem else scheme.onSurfaceVariant, tween(180, delayMillis = if (good) i * 40 else 0), label = "ink")
            Box(
                Modifier.size(16.dp).graphicsLayer {
                    wave?.let { translationY = -6.dp.toPx() * sin(2 * PI * (it.value - i * 0.11)).coerceAtLeast(0.0).toFloat() }
                },
                contentAlignment = Alignment.Center,
            ) {
                Box(Modifier.size(14.dp).border(1.5.dp, ink, CircleShape))
                Box(Modifier.size(16.dp).graphicsLayer { scaleX = pop; scaleY = pop; alpha = pop.coerceIn(0f, 1f) }.clip(CircleShape).background(ink))
            }
        }
    }
}

@Composable
private fun Key(label: String, size: Dp, enabled: Boolean, modifier: Modifier = Modifier, filled: Boolean = true, onPress: () -> Unit, content: @Composable () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    val still = LocalReducedMotion.current
    val scale by animateFloatAsState(if (pressed && !still) 0.92f else 1f, tween(if (pressed) 60 else 160), label = "key")
    val ground by animateColorAsState(
        if (pressed) EffyRoles.primaryMuted else scheme.surfaceVariant.copy(alpha = if (filled) 0.75f else 0f), tween(if (pressed) 0 else 220), label = "ground",
    )
    val haptics = LocalHapticFeedback.current
    Box(
        modifier.size(size).graphicsLayer { scaleX = scale; scaleY = scale }.clip(CircleShape).background(ground)
            .clickable(interactionSource = press, indication = null, enabled = enabled, role = Role.Button) {
                haptics.performHapticFeedback(HapticFeedbackType.VirtualKey)
                onPress()
            }
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** The PIN keypad. Digits only, never a system keyboard: nothing suggests, learns or stores what is typed. */
@Composable
private fun PinKeypad(key: Dp, enabled: Boolean, canDelete: Boolean, onDigit: (Char) -> Unit, onDelete: () -> Unit) {
    val delete by animateFloatAsState(if (canDelete) 1f else 0f, tween(140), label = "delete")
    Column(verticalArrangement = Arrangement.spacedBy(key * 0.17f)) {
        for (row in listOf("123", "456", "789", " 0<")) {
            Row(horizontalArrangement = Arrangement.spacedBy(key * 0.38f)) {
                for (c in row) when (c) {
                    ' ' -> Spacer(Modifier.size(key))
                    '<' -> Key("Delete", key, enabled && canDelete, Modifier.graphicsLayer { alpha = delete }, filled = false, onPress = onDelete) {
                        DriverIcon(Res.drawable.lucide_delete, size = 26.dp)
                    }
                    else -> Key(c.toString(), key, enabled, onPress = { onDigit(c) }) {
                        Text(c.toString(), fontSize = (key.value * 0.4f).sp, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onBackground)
                    }
                }
            }
        }
    }
}

/**
 * A PIN screen: who or what, the dots, what went wrong in words, the keypad. [onComplete] is called with the sixth digit;
 * the caller clears [pin] when it was not right. [step] is which of the two steps of choosing a PIN.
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
    said: DriverSaid? = null,
    wrongTimes: Int = 0,
    busy: Boolean = false,
    /** It was right: green, until the screen is taken away. */
    good: Boolean = false,
    step: Int? = null,
    topStart: (@Composable () -> Unit)? = null,
    footer: @Composable ColumnScope.() -> Unit = {},
) {
    val still = LocalReducedMotion.current
    // What has been typed, ahead of what is drawn: two digits can land between two frames, and neither may be lost.
    val typed = remember { Typed(pin) }
    SideEffect { typed.value = pin }
    BoxWithConstraints(modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        // The keypad never leaves the screen: on a short phone the keys give way first, then the words scroll.
        val key = when {
            maxHeight < 600.dp -> 56.dp
            maxHeight < 720.dp -> 66.dp
            else -> 78.dp
        }
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.fillMaxWidth().padding(start = 4.dp, end = 20.dp).height(56.dp)) {
                Box(Modifier.align(Alignment.CenterStart)) {
                    if (onBack != null) BackChevron(backLabel ?: "Back", !busy, onBack) else Box(Modifier.padding(start = 16.dp)) { topStart?.invoke() }
                }
                step?.let { StepBars(it, Modifier.align(Alignment.Center)) }
                phoneName?.let { PhoneName(it, Modifier.align(Alignment.CenterEnd)) }
            }
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                val words = rememberScrollState()
                // What went wrong is never below the fold.
                LaunchedEffect(said, words.maxValue) { if (said != null) words.animateScrollTo(words.maxValue) }
                Column(
                    Modifier.fillMaxWidth().verticalScroll(words).heightIn(min = maxHeight).padding(horizontal = 28.dp, vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
                ) {
                    initials?.let { CheckedInitials(it, if (key > 70.dp) 80.dp else 56.dp, checking = busy && !good, good = good) }
                    AnimatedContent(
                        Triple(step ?: 0, title, prompt), contentKey = { it.first },
                        transitionSpec = { driverStep(forward = targetState.first > initialState.first, still = still) }, label = "step",
                    ) { (_, t, p) ->
                        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            t?.let {
                                Text(
                                    it, fontSize = 26.sp, lineHeight = 32.sp, letterSpacing = (-0.4).sp, fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() },
                                )
                            }
                            Text(
                                p, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 340.dp),
                            )
                        }
                    }
                    Box(Modifier.padding(top = 18.dp, bottom = 12.dp)) { PinDots(pin.length, wrongTimes, busy, good, wrong = said?.problem == true) }
                    // Room kept for a line, so the dots do not jump when one is said.
                    Box(Modifier.fillMaxWidth().heightIn(min = 30.dp)) { DriverMessage(said) }
                }
            }
            PinKeypad(
                key, enabled = !busy && !good, canDelete = pin.isNotEmpty() && !busy && !good,
                onDigit = { d ->
                    if (typed.value.length < PIN_LENGTH) {
                        val next = typed.value + d
                        typed.value = next
                        onPinChange(next)
                        if (next.length == PIN_LENGTH) onComplete(next)
                    }
                },
                onDelete = {
                    typed.value = typed.value.dropLast(1)
                    onPinChange(typed.value)
                },
            )
            Column(
                Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(top = 10.dp, bottom = 8.dp).heightIn(min = DriverSize.target),
                horizontalAlignment = Alignment.CenterHorizontally, content = footer,
            )
        }
    }
}

private class Typed(var value: String)

/** A quiet action under a keypad. */
@Composable
fun PinLink(label: String, onClick: () -> Unit, enabled: Boolean = true) {
    Box(
        Modifier.height(DriverSize.target).clip(CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), color = EffyRoles.link) }
}

/** "14:32" until [untilMillis]. A clock on the screen: nothing is read by it. */
internal fun countdown(untilMillis: Long, nowMillis: Long): String {
    val s = ((untilMillis - nowMillis).coerceAtLeast(0) + 999) / 1000
    return "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
}
