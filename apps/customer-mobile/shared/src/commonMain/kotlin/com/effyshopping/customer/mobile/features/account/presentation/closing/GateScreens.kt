package com.effyshopping.customer.mobile.features.account.presentation.closing

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.presentation.EffyCard
import com.effyshopping.customer.mobile.core.presentation.EffyGhostButton
import com.effyshopping.customer.mobile.core.presentation.EffyIconChip
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySuccessTick
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.session.SessionState
import com.effyshopping.customer.mobile.features.account.domain.DELETION_GRACE_DAYS
import com.effyshopping.customer.mobile.features.account.domain.DeletionStage
import com.effyshopping.customer.mobile.features.account.domain.daysLeftSpoken
import com.effyshopping.customer.mobile.features.account.domain.daysLeftWords
import com.effyshopping.customer.mobile.features.account.domain.deletionDate
import com.effyshopping.customer.mobile.features.account.domain.deletionTimeline
import com.effyshopping.customer.mobile.features.account.presentation.deletion.DeletionFlow
import com.effyshopping.customer.mobile.features.account.presentation.deletion.DeletionTimeline
import com.effyshopping.customer.mobile.features.help.presentation.SUPPORT_EMAIL
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_lock
import com.effyshopping.customer.mobile.resources.lucide_rotate_ccw
import com.effyshopping.customer.mobile.resources.lucide_trash_2
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.painterResource

/**
 * The screens in front of the app for an account that can't be used, or has just been closed or restored (122, boards
 * 4-6, 8, 9). They sit at the root because they outlive the tab that led to them.
 */

/** Leave for the store as a guest: both tabs cleared, Home on top (the order sign-out uses). */
internal fun goHomeAsGuest(container: AppContainer) {
    container.navigator.resetToRoot()
    container.navigator.selectTab(CustomerNavKey.Home)
    container.navigator.resetToRoot()
}

/** A centred message with its actions at the bottom; it scrolls, so large text never cuts an action off. */
@Composable
private fun GateScreen(actions: @Composable ColumnScope.() -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Column(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = EffySpacing.xl, vertical = EffySpacing.xl),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
            content = content,
        )
        Column(
            Modifier.fillMaxWidth().padding(horizontal = EffySpacing.xl).padding(top = EffySpacing.md, bottom = EffySpacing.lg),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.s),
            horizontalAlignment = Alignment.CenterHorizontally,
            content = actions,
        )
    }
}

@Composable
private fun Title(text: String) = Text(
    text,
    style = MaterialTheme.typography.headlineSmall,
    fontWeight = FontWeight.SemiBold,
    textAlign = TextAlign.Center,
    modifier = Modifier.padding(top = EffySpacing.lg).widthIn(max = 340.dp).semantics { heading() },
)

@Composable
private fun Body(text: String) = Text(
    text,
    style = MaterialTheme.typography.bodyLarge,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    textAlign = TextAlign.Center,
    modifier = Modifier.padding(top = EffySpacing.s).widthIn(max = 320.dp),
)

/** Signing in during the 30 days (boards 5, 10), or just after them (8). */
@Composable
fun ClosingScreen(container: AppContainer, closing: SessionState.Closing) {
    val vm = viewModel { ClosingViewModel(container.session, container.analyticsDriver) }
    val state by vm.state.collectAsState()
    // Never broken between the day and the month.
    val erase = deletionDate(closing.eraseOn, closing.closesOn).replace(' ', '\u00A0')

    if (closing.past) {
        GateScreen(
            actions = {
                EffyPrimaryButton(
                    "Shop as a guest",
                    onClick = { vm.signOut { goHomeAsGuest(container) } },
                    enabled = !state.working,
                    loading = state.working,
                )
            },
        ) {
            EffyIconChip(Res.drawable.lucide_trash_2, size = 64.dp)
            Title("This account was deleted")
            Body(
                "The restore date was $erase, so it can't be brought back. You can create a new account with the same " +
                    "email from tomorrow.",
            )
        }
        return
    }

    LaunchedEffect(Unit) { vm.shown() }
    GateScreen(
        actions = {
            state.error?.let { EffyInlineError(it) }
            if (closing.canRestore) {
                EffyPrimaryButton("Restore my account", onClick = { vm.restore() }, enabled = !state.working, loading = state.restoring)
            }
            EffyGhostButton(
                "Sign out and keep deleting",
                onClick = { vm.signOut { goHomeAsGuest(container) } },
                enabled = !state.working,
                modifier = Modifier.fillMaxWidth(),
            )
        },
    ) {
        Text(
            "Welcome back" + (closing.givenName?.let { ", $it" } ?: ""),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            "Your account will be erased on $erase",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = EffySpacing.xs).widthIn(max = 320.dp).semantics { heading() },
        )
        Countdown(closing.daysLeft)
        if (closing.canRestore) {
            EffyCard(modifier = Modifier.padding(top = EffySpacing.xl)) {
                Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                    Icon(
                        painterResource(Res.drawable.lucide_rotate_ccw),
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 2.dp).size(18.dp),
                    )
                    Column(Modifier.weight(1f)) {
                        Text("Restoring brings back", style = MaterialTheme.typography.titleSmall)
                        Text(
                            "Your points, saved items, addresses, cards and orders.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
        }
    }
}

/** The days, drawn big and read as one sentence. */
@Composable
private fun Countdown(days: Int) {
    Column(
        Modifier.padding(top = EffySpacing.xl).clearAndSetSemantics { contentDescription = daysLeftSpoken(days) },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (days > 0) {
            Text(
                days.toString(),
                style = MaterialTheme.typography.displayLarge.copy(fontSize = 60.sp, lineHeight = 64.sp, letterSpacing = (-0.04).em),
                fontWeight = FontWeight.SemiBold,
            )
        }
        Text(daysLeftWords(days), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (days <= 0) return@Column
        Spacer(Modifier.height(EffySpacing.lg))
        Box(Modifier.widthIn(max = 180.dp).fillMaxWidth().height(6.dp).clip(CircleShape).background(EffySurface.tint)) {
            Box(
                Modifier
                    .fillMaxWidth((days.toFloat() / DELETION_GRACE_DAYS).coerceIn(0f, 1f))
                    .fillMaxHeight()
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primary),
            )
        }
    }
}

/** The end of deleting an account (board 4). */
@Composable
fun ClosedScreen(container: AppContainer, closed: SessionState.Closed) {
    GateScreen(
        actions = {
            EffyPrimaryButton("Back to shopping", onClick = {
                container.session.finishClosed()
                goHomeAsGuest(container)
            })
        },
    ) {
        EffyIconChip(Res.drawable.lucide_check, size = 64.dp)
        Title("Your account is closed")
        Body("We've emailed the details to ${closed.account.maskedEmail}.")
        EffyCard(modifier = Modifier.padding(top = EffySpacing.xl)) {
            DeletionTimeline(deletionTimeline(DeletionStage.CLOSED, closed.account.closedOn, closed.account.eraseOn))
        }
    }
}

/** The way back (board 6). */
@Composable
fun RestoredScreen(container: AppContainer) {
    val vm = viewModel { ClosingViewModel(container.session, container.analyticsDriver) }
    val state by vm.state.collectAsState()
    GateScreen(
        actions = {
            EffyPrimaryButton(
                "Start shopping",
                onClick = { vm.finishRestored { container.navigator.selectTab(CustomerNavKey.Home) } },
                enabled = !state.working,
                loading = state.working,
            )
        },
    ) {
        EffySuccessTick(size = 64.dp)
        Title("Your account is back")
        Body("Everything is as you left it. Nothing will be erased.")
    }
}

/** A barred customer (board 9): contact us, or delete the account - the stores require that they can. */
@OptIn(ExperimentalComposeUiApi::class) // BackHandler
@Composable
fun BarredScreen(container: AppContainer) {
    val vm = viewModel { ClosingViewModel(container.session, container.analyticsDriver) }
    val state by vm.state.collectAsState()
    val uri = LocalUriHandler.current
    // Which visit to the delete flow this is; 0 when it isn't open. Each visit starts afresh: at the root a ViewModel
    // outlives the screen.
    var visits by rememberSaveable { mutableIntStateOf(0) }
    var deleting by rememberSaveable { mutableStateOf(false) }

    if (deleting) {
        // Back leaves the flow, not the app; the code step's own handler, inside, comes first.
        BackHandler { deleting = false }
        DeletionFlow(container, onExit = { deleting = false }, onViewOrder = null, visit = "barred-$visits")
        return
    }
    GateScreen(
        actions = {
            EffyPrimaryButton("Contact us", onClick = { uri.openUri("mailto:$SUPPORT_EMAIL") }, enabled = !state.working)
            EffySecondaryButton("Delete my account", onClick = { visits++; deleting = true }, enabled = !state.working)
            EffyGhostButton(
                "Sign out",
                onClick = { vm.signOut { goHomeAsGuest(container) } },
                enabled = !state.working,
                modifier = Modifier.fillMaxWidth(),
            )
        },
    ) {
        EffyIconChip(Res.drawable.lucide_lock, size = 64.dp)
        Title("This account can't be used")
        Body("If you think this is a mistake, contact us and we'll look into it.")
    }
}
