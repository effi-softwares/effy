package com.effyshopping.customer.mobile.features.notifications.settings.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.platform.rememberOpenNotificationSettings
import com.effyshopping.customer.mobile.core.platform.rememberTurnOnNotifications
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyNavRow
import com.effyshopping.customer.mobile.core.presentation.EffyRowIcon
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.push.CategoryPolicy
import com.effyshopping.customer.mobile.core.push.NotificationCategoryPolicy
import com.effyshopping.customer.mobile.features.legal.generated.MarketingConsent
import com.effyshopping.customer.mobile.features.legal.generated.MarketingEmailConsent
import com.effyshopping.customer.mobile.features.notifications.domain.InboxCategories
import com.effyshopping.customer.mobile.features.notifications.settings.domain.CategoryChoice
import com.effyshopping.customer.mobile.features.notifications.settings.domain.NotificationPreferences
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceAnswer
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_bell_off
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_lock
import com.effyshopping.customer.mobile.resources.lucide_volume_2
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.painterResource

/** What the sheet says under the answers of a kind that always stays in the inbox. */
private const val OFF_NOTE = "If you choose Off, they still appear in Notifications."

/**
 * Notification settings (123 US2): one row per kind, saying in words how Effy reaches the shopper, and a sheet of four
 * answers when it is tapped - no switches. Offers and News: the answer is their yes or no, with Effy's words under it.
 * Important and Support are one fixed row. When the phone has Effy's notifications off, the top says so. The words are
 * the shared policy (`NotificationCategoryPolicy`) and Effy's consent wording.
 */
@Composable
fun NotificationSettingsScreen(container: AppContainer, snackbar: SnackbarHostState, email: String? = null) {
    val vm = viewModel { NotificationSettingsViewModel(repo = container.notificationPreferences, track = container.analyticsDriver::capture) }
    val state by vm.state.collectAsStateWithLifecycle()
    val turnOn = rememberTurnOnNotifications()
    val phoneSettings = rememberOpenNotificationSettings()
    var open by rememberSaveable { mutableStateOf<String?>(null) }

    LaunchedEffect(state.message) {
        val message = state.message ?: return@LaunchedEffect
        snackbar.showSnackbar(message)
        vm.messageShown()
    }

    Column(Modifier.fillMaxSize()) {
        EffyAppBar(title = "Notification settings")
        val prefs = state.prefs
        when {
            prefs == null && state.loadFailed -> EffyErrorState(title = "We couldn't load your settings", onRetry = vm::load)
            prefs == null -> SettingsSkeleton()
            else -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = EffySpacing.xl)) {
                if (turnOn != null) PhoneOffNotice(turnOn)
                for (policy in NotificationCategoryPolicy.CUSTOMER) {
                    if (policy.required) continue
                    val choice = prefs.categories.firstOrNull { it.category == policy.category } ?: continue
                    EffyNavRow(
                        policy.label,
                        onClick = { open = policy.category },
                        leading = { EffyRowIcon(InboxCategories.icon(policy.category)) },
                        trailingText = answerOf(prefs, choice).words,
                    )
                }
                FixedRow()
                // How they arrive - sound, banners, the lock screen - is the phone's. Off says so at the top instead.
                if (turnOn == null) {
                    EffyNavRow(
                        "Sound and banners",
                        onClick = phoneSettings,
                        leading = { EffyRowIcon(Res.drawable.lucide_volume_2) },
                        supporting = "In your phone's settings",
                    )
                }
                if (email != null) {
                    Text(
                        "Email goes to $email.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
                    )
                }
            }
        }
    }

    val policy = NotificationCategoryPolicy.CUSTOMER.firstOrNull { it.category == open }
    val choice = state.prefs?.categories?.firstOrNull { it.category == open }
    if (policy != null && choice != null) {
        AnswerSheet(
            policy = policy,
            current = answerOf(state.prefs!!, choice),
            onAnswer = {
                open = null
                vm.choose(policy.category, it)
            },
            onDismiss = { open = null },
        )
    }

    // 115: email for Offers or News is a yes in Effy's own words, asked before anything is saved. Both answers look the
    // same, and closing the sheet is neither.
    if (state.emailAsk != null) {
        EffySheet(
            title = MarketingEmailConsent.heading,
            onDismiss = vm::dismissMarketingEmail,
            cancelLabel = null,
            footer = {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                    EffySecondaryButton(label = MarketingEmailConsent.no, onClick = vm::declineMarketingEmail, modifier = Modifier.weight(1f))
                    EffySecondaryButton(label = MarketingEmailConsent.yes, onClick = vm::confirmMarketingEmail, modifier = Modifier.weight(1f))
                }
            },
        ) {
            Text(MarketingEmailConsent.body, style = MaterialTheme.typography.bodyLarge)
        }
    }
}

private fun answerOf(prefs: NotificationPreferences, choice: CategoryChoice) =
    PreferenceAnswer.of(choice, prefs.consent(choice.category)?.granted == true)

@Composable
private fun PhoneOffNotice(turnOn: () -> Unit) {
    Column(
        Modifier
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s)
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.medium)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .padding(EffySpacing.lg),
        verticalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
            Icon(painterResource(Res.drawable.lucide_bell_off), contentDescription = null, modifier = Modifier.padding(top = 2.dp).size(20.dp))
            Column {
                Text("Notifications are off on this phone", style = MaterialTheme.typography.titleSmall)
                Text(
                    "Your choices are saved, but nothing will show here until you turn them on.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        EffySecondaryButton(label = "Open settings", onClick = turnOn, modifier = Modifier.fillMaxWidth())
    }
}

/** Important and Support: always on, one row. */
@Composable
private fun FixedRow() {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffySize.row).padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Icon(painterResource(Res.drawable.lucide_lock), contentDescription = null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            NotificationCategoryPolicy.CUSTOMER.filter { it.required }.joinToString(", ") { it.label },
            style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium),
            modifier = Modifier.weight(1f),
        )
        Text("Always on", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    HorizontalDivider(Modifier.padding(start = EffySpacing.lg), color = MaterialTheme.colorScheme.outlineVariant)
}

/** Four answers, one of them marked; under them what the answer means. Choosing one is the whole action. */
@Composable
private fun AnswerSheet(policy: CategoryPolicy, current: PreferenceAnswer, onAnswer: (PreferenceAnswer) -> Unit, onDismiss: () -> Unit) {
    EffySheet(title = policy.label, onDismiss = onDismiss, cancelLabel = null) {
        Text(policy.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Column(Modifier.fillMaxWidth().selectableGroup()) {
            for (answer in PreferenceAnswer.entries) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 52.dp)
                        .selectable(selected = answer == current, role = Role.RadioButton, onClick = { onAnswer(answer) }),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        answer.words,
                        style = MaterialTheme.typography.bodyLarge.copy(fontWeight = if (answer == current) FontWeight.SemiBold else FontWeight.Normal),
                        modifier = Modifier.weight(1f),
                    )
                    Box(Modifier.size(20.dp)) {
                        if (answer == current) {
                            Icon(painterResource(Res.drawable.lucide_check), contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                        }
                    }
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        Text(
            if (policy.marketing) MarketingConsent.footnote else OFF_NOTE,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** The page's own shape: each row's label is known, its answer is a bone. */
@Composable
private fun SettingsSkeleton() {
    EffyLoading(label = "Loading your notification settings") {
        Column(Modifier.fillMaxSize()) {
            for (policy in NotificationCategoryPolicy.CUSTOMER.filterNot { it.required }) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = EffySize.row).padding(horizontal = EffySpacing.lg),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                ) {
                    Icon(painterResource(InboxCategories.icon(policy.category)), contentDescription = null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(policy.label, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), modifier = Modifier.weight(1f))
                    Box(Modifier.size(width = 96.dp, height = 20.dp)) { EffySkeletonText(MaterialTheme.typography.bodyMedium, widthFraction = 1f) }
                }
                HorizontalDivider(Modifier.padding(start = EffySpacing.lg), color = MaterialTheme.colorScheme.outlineVariant)
            }
            FixedRow()
        }
    }
}
