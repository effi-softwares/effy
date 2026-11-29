package com.effyshopping.driver.mobile.features.inbox.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.platform.rememberOpenNotificationSettings
import com.effyshopping.driver.mobile.core.platform.rememberTurnOnNotifications
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverRow
import com.effyshopping.driver.mobile.core.presentation.DriverSectionLabel
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.push.NotificationCategoryPolicy
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.features.inbox.domain.InboxCategories
import com.effyshopping.driver.mobile.features.inbox.domain.TestResult
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_bell
import com.effyshopping.driver.mobile.resources.lucide_bell_off
import com.effyshopping.driver.mobile.resources.lucide_chevron_right
import com.effyshopping.driver.mobile.resources.lucide_send
import com.effyshopping.driver.mobile.resources.lucide_volume_2

/** What the test button says after a try (123 US4). */
fun testWords(result: TestResult?): String? = when (result) {
    null -> null
    TestResult.SENT -> "Sent. It should arrive in a few seconds."
    TestResult.NO_PHONE -> "This phone isn't registered for notifications yet. Close the app, open it again, then try."
    TestResult.TOO_SOON -> "A test was sent less than a minute ago. Wait a moment and try again."
    TestResult.FAILED -> "We couldn't send it. Check your signal and try again."
}

/**
 * The driver's notification settings (123 US4): whether this phone will hear about work, the phone's own sound and
 * vibration, a test that proves it, and what they are told about - every kind always on, with why. Reached from the
 * inbox's settings icon and from Account.
 */
@Composable
fun NotificationSettingsScreen(
    onBack: () -> Unit,
    backLabel: String,
    sending: Boolean,
    result: TestResult?,
    onSendTest: () -> Unit,
) {
    val turnOn = rememberTurnOnNotifications()
    val soundSettings = rememberOpenNotificationSettings(NotificationCategoryPolicy.DEFAULT_CHANNEL)
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar(title = "Notifications", backLabel = backLabel, onBack = onBack)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            if (turnOn != null) {
                DriverAlert(
                    DriverAlertKind.Problem, Res.drawable.lucide_bell_off,
                    title = "You won't hear about new work",
                    description = "Notifications are off for Effy Driver on this phone.",
                ) { DriverButton("Turn on", onClick = turnOn, modifier = Modifier.fillMaxWidth()) }
            } else {
                Column {
                    DriverRow(
                        title = "You'll hear about new work",
                        leading = { DriverIcon(Res.drawable.lucide_bell, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                        trailing = { Text("On", fontWeight = FontWeight.Medium, color = EffyRoles.brand) },
                    )
                    DriverRow(
                        title = "Sound and vibration",
                        meta = "In your phone's settings",
                        onClick = soundSettings,
                        last = true,
                        leading = { DriverIcon(Res.drawable.lucide_volume_2, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                        trailing = { DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                    )
                }
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    DriverButton(
                        if (result == TestResult.SENT) "Send another test" else "Send a test notification",
                        onClick = onSendTest,
                        style = DriverButtonStyle.Outline,
                        icon = Res.drawable.lucide_send,
                        loading = sending,
                        enabled = !sending,
                        tall = false,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    testWords(result)?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }

            Column {
                DriverSectionLabel("What you're told about")
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                for (policy in NotificationCategoryPolicy.DRIVER) {
                    Row(Modifier.fillMaxWidth().padding(vertical = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                        DriverIcon(InboxCategories.icon(policy.category), tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp))
                        Column(Modifier.weight(1f)) {
                            Text(policy.label, fontSize = 17.sp, fontWeight = FontWeight.Medium)
                            Text("${policy.description} ${policy.reason}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }
                Text(
                    "If a test doesn't arrive, check your signal and Do Not Disturb, then call dispatch.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 12.dp),
                )
            }
        }
    }
}
