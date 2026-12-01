package com.effyshopping.driver.mobile.features.avatar.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.error.AppError
import com.effyshopping.driver.mobile.core.error.AppException
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.LocalReducedMotion
import com.effyshopping.driver.mobile.core.presentation.largeAvatar
import com.effyshopping.driver.mobile.core.presentation.smallAvatar
import com.effyshopping.driver.mobile.features.phone.presentation.BackChevron
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_wifi_off
import com.effyshopping.mobile.kit.avatar.AvatarChoiceState
import com.effyshopping.mobile.kit.avatar.AvatarCrowd
import com.effyshopping.mobile.kit.avatar.AvatarProblem
import com.effyshopping.mobile.kit.avatar.OFFERED_AVATARS
import com.effyshopping.mobile.kit.avatar.rememberChosenAvatar

/** What a failed save means to a driver: no signal (said with its glyph), or anything else. */
internal fun avatarProblemOf(e: Exception): AvatarProblem =
    if (e is AppException && e.error == AppError.Network) AvatarProblem.OFFLINE else AvatarProblem.FAILED

/**
 * The driver chooses the avatar they are shown as (125): the whole crowd (mobile-kit's [AvatarCrowd]) is dragged about, and
 * whoever is in the middle is it. Opens on [current], or on anyone. [onLater] is offered only once saving has failed: it
 * never holds up their work.
 */
@Composable
fun ChooseAvatarScreen(
    current: String?,
    state: AvatarChoiceState,
    onChoose: (String) -> Unit,
    onMoved: () -> Unit,
    onBack: (() -> Unit)? = null,
    onLater: (() -> Unit)? = null,
) {
    val chosen = rememberChosenAvatar(opensOn = current)
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Box(Modifier.fillMaxWidth().height(if (onBack != null) 48.dp else 24.dp).padding(start = 4.dp)) { onBack?.let { BackChevron("Back to Account", !state.saving, it) } }
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp), verticalArrangement = Arrangement.spacedBy(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                "Choose your avatar", fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.5).sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            Text("You can change it any time.", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        }
        AvatarCrowd(
            chosen = chosen.intValue, enabled = !state.saving && !state.saved, still = LocalReducedMotion.current,
            small = { smallAvatar(it) }, large = { largeAvatar(it) },
            // Room of its own under the words and over the button: the crowd never runs up to either.
            modifier = Modifier.weight(1f).fillMaxWidth().padding(top = 28.dp, bottom = 28.dp),
            onChosen = { if (it != chosen.intValue) { chosen.intValue = it; onMoved() } },
        )
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            DriverMessage(
                when (state.problem) {
                    null -> null
                    AvatarProblem.OFFLINE -> DriverSaid("No signal, so it wasn't saved.", icon = Res.drawable.lucide_wifi_off)
                    AvatarProblem.FAILED -> DriverSaid("That didn't save. Try again.")
                },
                Modifier.padding(bottom = if (state.problem != null) 6.dp else 0.dp),
            )
            DriverButton("Use this one", onClick = { onChoose(OFFERED_AVATARS[chosen.intValue].id) }, loading = state.saving || state.saved, modifier = Modifier.fillMaxWidth())
            if (state.problem != null && onLater != null) DriverButton("Not now", onClick = onLater, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
        }
    }
}
