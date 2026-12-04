package com.effyshopping.customer.mobile.features.avatar.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import com.effyshopping.customer.mobile.features.account.domain.Customer
import com.effyshopping.customer.mobile.features.avatar.domain.shownAvatar
import com.effyshopping.mobile.kit.avatar.AvatarChoiceState
import com.effyshopping.mobile.kit.avatar.AvatarCrowd
import com.effyshopping.mobile.kit.avatar.AvatarProblem
import com.effyshopping.mobile.kit.avatar.OFFERED_AVATARS
import com.effyshopping.mobile.kit.avatar.rememberAvatarChoice
import com.effyshopping.mobile.kit.avatar.rememberChosenAvatar

/**
 * Account › the avatar: the chooser, saved through the customer service. The fresh record goes to the session; a refused
 * account is checked again, as on every other page; saved, it goes back to Account. Leaving resets it (rememberAvatarChoice).
 */
@Composable
fun ChooseAvatarRoute(container: AppContainer, customer: Customer) {
    val vm = rememberAvatarChoice(
        key = "avatar",
        save = { id ->
            try {
                container.session.setAuthenticated(container.chooseAvatar(id))
            } catch (e: AppException) {
                if (e.error == AppError.Forbidden) container.session.recheck()
                throw e
            }
        },
        problemOf = { e -> if (e is AppException && e.error == AppError.Network) AvatarProblem.OFFLINE else AvatarProblem.FAILED },
    )
    val state by vm.state.collectAsState()
    LaunchedEffect(state.saved) { if (state.saved) container.navigator.pop() }
    ChooseAvatarScreen(current = customer.avatar, state = state, onChoose = vm::choose, onMoved = vm::clearProblem)
}

/**
 * The customer chooses the avatar they are shown as - the driver app's crowd (mobile-kit's [AvatarCrowd]): the whole crowd is
 * dragged about, and whoever is in the middle is it. Opens on the one they are shown as now: [current], or the shopping bag.
 * Account's page by default; a new account's second step passes its own [top] (the step bar), [title] and [subtitle].
 */
@Composable
fun ChooseAvatarScreen(
    current: String?,
    state: AvatarChoiceState,
    onChoose: (String) -> Unit,
    onMoved: () -> Unit,
    title: String = "Choose your avatar",
    subtitle: String = "You can change it any time.",
    top: @Composable () -> Unit = { EffyAppBar(title = "") },
) {
    val chosen = rememberChosenAvatar(opensOn = shownAvatar(current).id)
    Column(Modifier.fillMaxSize()) {
        top()
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp), verticalArrangement = Arrangement.spacedBy(4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                title, style = MaterialTheme.typography.headlineLarge, textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            Text(subtitle, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        }
        AvatarCrowd(
            chosen = chosen.intValue, enabled = !state.saving && !state.saved, still = !effyMotionFull(),
            small = { smallAvatar(it) }, large = { largeAvatar(it) },
            // Room of its own under the words and over the button: the crowd never runs up to either.
            modifier = Modifier.weight(1f).fillMaxWidth().padding(top = 28.dp, bottom = 28.dp),
            onChosen = { if (it != chosen.intValue) { chosen.intValue = it; onMoved() } },
        )
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when (state.problem) {
                null -> Unit
                AvatarProblem.OFFLINE -> EffyInlineError("No connection, so it wasn't saved. Try again.")
                AvatarProblem.FAILED -> EffyInlineError("That didn't save. Try again.")
            }
            EffyPrimaryButton("Use this one", onClick = { onChoose(OFFERED_AVATARS[chosen.intValue].id) }, loading = state.saving || state.saved, modifier = Modifier.fillMaxWidth())
        }
    }
}
