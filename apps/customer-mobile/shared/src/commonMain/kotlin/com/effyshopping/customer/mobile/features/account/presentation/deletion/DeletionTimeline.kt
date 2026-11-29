package com.effyshopping.customer.mobile.features.account.presentation.deletion

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import com.effyshopping.customer.mobile.features.account.domain.DeletionStep
import com.effyshopping.customer.mobile.features.account.domain.DeletionStepState
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.painterResource

/**
 * What happens, and when: closed, restore until, erased (boards 1 and 4). The dots say it by colour and shape only, so a
 * screen reader gets each step as one sentence that starts with Done, Now or Later.
 */
@Composable
fun DeletionTimeline(steps: List<DeletionStep>, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth()) {
        steps.forEachIndexed { i, step ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Min)
                    .clearAndSetSemantics {
                        contentDescription = "${step.state.spoken}: ${step.whenWords}. ${step.title}. ${step.detail}"
                    },
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxHeight()) {
                    Dot(step.state)
                    if (i < steps.lastIndex) {
                        Box(
                            Modifier
                                .padding(vertical = 3.dp)
                                .width(2.dp)
                                .weight(1f)
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.outline),
                        )
                    }
                }
                Column(
                    Modifier
                        .weight(1f)
                        .padding(start = EffySpacing.md, bottom = if (i < steps.lastIndex) EffySpacing.lg else 0.dp),
                ) {
                    Text(step.whenWords, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(step.title, style = MaterialTheme.typography.titleSmall)
                    Text(step.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
private fun Dot(state: DeletionStepState) {
    val ink = MaterialTheme.colorScheme.onSurface
    val ring = if (state == DeletionStepState.NOW) MaterialTheme.colorScheme.primary else ink
    Box(
        Modifier
            .size(20.dp)
            .clip(CircleShape)
            .background(if (state == DeletionStepState.DONE) ink else MaterialTheme.colorScheme.background)
            .border(2.dp, ring, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        when (state) {
            DeletionStepState.DONE -> Icon(
                painterResource(Res.drawable.lucide_check),
                contentDescription = null,
                tint = MaterialTheme.colorScheme.background,
                modifier = Modifier.size(12.dp),
            )
            DeletionStepState.NOW -> Box(Modifier.size(8.dp).clip(CircleShape).background(ring))
            DeletionStepState.LATER -> Unit
        }
    }
}
