package com.effyshopping.customer.mobile.features.checkout.presentation

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_truck
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.painterResource

/** The ring's size and the width of its line. */
private val RingSize = 44.dp
private val RingLine = 4.dp

/**
 * How close the basket is to free delivery (2026-12-04, the operator's "C"): a ring round a truck, filled in Effy green as far as
 * the basket has come, and two lines beside it - the goal ("Free delivery over $150") and what is still needed ("Add $64.56
 * more"). Once there, the ring is whole, the truck becomes a tick and the words say so. It has room above and below: it is the
 * one thing in the summary the shopper can still change. One sentence for a screen reader.
 *
 * [haveCents] the basket, [needCents] what is still needed (0 once free); the goal is their sum.
 */
@Composable
internal fun FreeDeliveryProgress(haveCents: Long, needCents: Long, goal: String, remaining: String, modifier: Modifier = Modifier) {
    val reached = needCents <= 0L
    val fraction = if (reached) 1f else if (haveCents + needCents == 0L) 0f else haveCents.toFloat() / (haveCents + needCents)
    val shown by animateFloatAsState(fraction.coerceIn(0f, 1f), tween(effyDuration(EffyStorefrontMotion.StandardMillis * 2)), label = "freeDelivery")
    val track = MaterialTheme.colorScheme.surfaceVariant
    val fill = EffyRoles.brandFill
    val title = if (reached) DeliveryFeeWords.FREE_REACHED else DeliveryFeeWords.freeOver(goal)
    val sub = if (reached) null else DeliveryFeeWords.addMore(remaining)
    Row(
        modifier.fillMaxWidth().padding(vertical = EffySpacing.lg)
            .clearAndSetSemantics { contentDescription = listOfNotNull(title, sub).joinToString(". ") },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Box(Modifier.size(RingSize), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(RingSize)) {
                val line = RingLine.toPx()
                val inset = line / 2
                val arcSize = androidx.compose.ui.geometry.Size(size.width - line, size.height - line)
                val topLeft = androidx.compose.ui.geometry.Offset(inset, inset)
                drawArc(track, startAngle = 0f, sweepAngle = 360f, useCenter = false, topLeft = topLeft, size = arcSize, style = Stroke(line))
                if (shown > 0f) {
                    drawArc(fill, startAngle = -90f, sweepAngle = 360f * shown, useCenter = false, topLeft = topLeft, size = arcSize, style = Stroke(line, cap = StrokeCap.Round))
                }
            }
            Icon(
                painterResource(if (reached) Res.drawable.lucide_check else Res.drawable.lucide_truck),
                contentDescription = null,
                tint = EffyRoles.brand,
                modifier = Modifier.size(20.dp),
            )
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = if (reached) EffyRoles.brand else MaterialTheme.colorScheme.onSurface)
            sub?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}
