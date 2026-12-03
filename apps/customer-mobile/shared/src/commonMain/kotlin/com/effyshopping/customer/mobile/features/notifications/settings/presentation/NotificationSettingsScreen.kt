package com.effyshopping.customer.mobile.features.notifications.settings.presentation

import com.effyshopping.customer.mobile.resources.lucide_shield
import com.effyshopping.customer.mobile.features.notifications.presentation.KindIcon
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.presentation.EffyRowText
import com.effyshopping.customer.mobile.core.presentation.EffyRadioRow
import com.effyshopping.customer.mobile.core.presentation.EffyGroup
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPageContent
import com.effyshopping.customer.mobile.resources.lucide_mail
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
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
import com.effyshopping.customer.mobile.features.notifications.settings.domain.CategoryChoice
import com.effyshopping.customer.mobile.features.notifications.settings.domain.NotificationPreferences
import com.effyshopping.customer.mobile.features.notifications.settings.domain.PreferenceAnswer
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_bell_off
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
            // The Account pages' style (2026-12-01): what Effy sends, then this phone, in captioned groups on the ground.
            else -> EffyPageContent(Modifier.fillMaxSize()) {
                if (turnOn != null) PhoneOff(turnOn)
                Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                    // Each kind: its icon, and how it reaches the shopper under its name; what it covers is said in its sheet.
                    EffyGroup(caption = "What Effy sends you") {
                        for (policy in NotificationCategoryPolicy.CUSTOMER) {
                            if (policy.required) continue
                            val choice = prefs.categories.firstOrNull { it.category == policy.category } ?: continue
                            EffyNavRow(
                                policy.label,
                                onClick = { open = policy.category },
                                leading = { KindIcon(policy.category) },
                                supporting = answerOf(prefs, choice).words,
                            )
                        }
                        FixedRow()
                    }
                    EffyNote(
                        listOfNotNull("Anything you turn off still appears in Notifications.", email?.let { "Email goes to $it." }).joinToString(" "),
                        icon = Res.drawable.lucide_mail,
                    )
                }
                // How they arrive - sound, banners, the lock screen - is the phone's. Off says so at the top instead.
                if (turnOn == null) {
                    EffyGroup(caption = "On this phone") {
                        EffyNavRow(
                            "Sound and banners",
                            onClick = phoneSettings,
                            leading = { EffyRowIcon(Res.drawable.lucide_volume_2) },
                            supporting = "In your phone's settings",
                        )
                    }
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

/** Off on this phone: said first, in one ruled line, with the one thing to do about it - no tinted panel. */
@Composable
private fun PhoneOff(turnOn: () -> Unit) {
    Column {
        EffyHairline(inset = false)
        Row(Modifier.fillMaxWidth().padding(vertical = EffySpacing.s), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            Icon(painterResource(Res.drawable.lucide_bell_off), contentDescription = null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            EffyRowText("Notifications are off on this phone", Modifier.weight(1f), detail = "Your choices are saved, but nothing shows until you turn them on.")
            EffyTextLink("Turn on", onClick = turnOn)
        }
        EffyHairline(inset = false)
    }
}

/** Important and Support: always on, one row. */
@Composable
private fun FixedRow() {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffySize.row).padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        KindIcon("important", Res.drawable.lucide_shield)
        EffyRowText(
            NotificationCategoryPolicy.CUSTOMER.filter { it.required }.joinToString(" and ") { it.label },
            Modifier.weight(1f),
            detail = "Always on",
        )
        Icon(painterResource(Res.drawable.lucide_lock), contentDescription = "Can't be turned off", modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** Four answers, one chosen, each saying what it means; Save applies it. Under them, what Off still leaves (or Effy's words). */
@Composable
private fun AnswerSheet(policy: CategoryPolicy, current: PreferenceAnswer, onAnswer: (PreferenceAnswer) -> Unit, onDismiss: () -> Unit) {
    var chosen by rememberSaveable(policy.category) { mutableStateOf(current) }
    EffySheet(title = policy.label, onDismiss = onDismiss, cancelLabel = null, primaryLabel = "Save", onPrimary = { onAnswer(chosen) }) {
        Text(policy.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Column(Modifier.selectableGroup()) {
            for (answer in PreferenceAnswer.entries) {
                EffyRadioRow(answer.words, selected = answer == chosen, onClick = { chosen = answer }, supporting = meaning(answer, policy))
            }
        }
        Text(
            if (policy.marketing) MarketingConsent.footnote else OFF_NOTE,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** What an answer means, in the shopper's terms. */
private fun meaning(answer: PreferenceAnswer, policy: CategoryPolicy): String? = when (answer) {
    PreferenceAnswer.BOTH -> "A notification and an email"
    PreferenceAnswer.PUSH -> "Just the notification"
    PreferenceAnswer.EMAIL -> "Just the email"
    PreferenceAnswer.OFF -> if (policy.marketing) null else "Only here, in Notifications"
}

/** The page's own shape: each row's label is known, its answer is a bone. */
@Composable
private fun SettingsSkeleton() {
    EffyLoading(label = "Loading your notification settings") {
        EffyPageContent {
            EffyGroup(caption = "What Effy sends you") {
                for (policy in NotificationCategoryPolicy.CUSTOMER.filterNot { it.required }) {
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = EffySize.rowWithSubtitle).padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                    ) {
                        KindIcon(policy.category)
                        Column(Modifier.weight(1f)) {
                            Text(policy.label, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium))
                            EffySkeletonText(MaterialTheme.typography.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.35f)
                        }
                    }
                }
                FixedRow()
            }
        }
    }
}
