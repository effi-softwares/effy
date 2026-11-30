package com.effyshopping.driver.mobile.core.presentation

import com.effyshopping.driver.mobile.core.theme.EffyRoles
import androidx.compose.foundation.layout.size
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.nav.DriverTab
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_history
import com.effyshopping.driver.mobile.resources.lucide_truck
import com.effyshopping.driver.mobile.resources.lucide_user_round

/**
 * The tab bar (redesign `04 Tab bar`): three equal tabs, a Lucide icon over a 12 sp label; the
 * selected one is blue, its icon on a blue tint. Shown on tab roots only.
 */
@Composable
fun DriverTabBar(selected: DriverTab, onSelect: (DriverTab) -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(modifier.fillMaxWidth().background(scheme.background)) {
        Row(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 4.dp).padding(top = 6.dp, bottom = 4.dp).selectableGroup(),
            horizontalArrangement = Arrangement.SpaceEvenly,
        ) {
            DriverTab.entries.forEach { tab ->
                val on = tab == selected
                val ground by animateColorAsState(if (on) EffyRoles.primaryMuted else EffyRoles.primaryMuted.copy(alpha = 0f), tween(180), label = "tab")
                val ink = if (on) EffyRoles.link else scheme.onSurfaceVariant
                Column(
                    Modifier
                        .weight(1f)
                        .heightIn(min = 58.dp)
                        .selectable(
                            selected = on,
                            role = Role.Tab,
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = { onSelect(tab) },
                        ),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                ) {
                    Box(Modifier.size(width = 60.dp, height = 32.dp).clip(CircleShape).background(ground), contentAlignment = Alignment.Center) {
                        DriverIcon(
                            when (tab) {
                                DriverTab.TODAY -> Res.drawable.lucide_truck
                                DriverTab.HISTORY -> Res.drawable.lucide_history
                                DriverTab.ACCOUNT -> Res.drawable.lucide_user_round
                            },
                            size = 23.dp, tint = ink,
                        )
                    }
                    Text(tab.label, fontSize = 12.sp, lineHeight = 14.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = ink)
                }
            }
        }
    }
}
