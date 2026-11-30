package com.effyshopping.driver.mobile.features.inbox.presentation

import com.effyshopping.driver.mobile.core.theme.EffyRoles
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_bell

/** The bell on Today (110 R17): a 48 dp target, the unseen count on it when there is one. */
@Composable
fun InboxBell(count: Int, onClick: () -> Unit, modifier: Modifier = Modifier) {
    // On Today's block: white, on a veil of white.

    Box(
        modifier
            .size(48.dp)
            .semantics(mergeDescendants = true) { contentDescription = if (count > 0) "Notifications, $count new" else "Notifications" },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(48.dp).clip(CircleShape).background(EffyRoles.blockInk.copy(alpha = 0.18f)).clickable(role = Role.Button, onClick = onClick))
        DriverIcon(Res.drawable.lucide_bell, size = 21.dp, tint = EffyRoles.blockInk)
        if (count > 0) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 4.dp, y = (-2).dp)
                    .heightIn(min = 18.dp)
                    .widthIn(min = 18.dp)
                    .clip(CircleShape)
                    .background(EffyRoles.blockInk)
                    .padding(horizontal = 4.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(if (count > 9) "9+" else "$count", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = EffyRoles.blockOff)
            }
        }
    }
}
