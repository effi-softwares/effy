package com.effyshopping.driver.mobile.features.avatar.presentation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import com.effyshopping.mobile.kit.avatar.rememberAvatarChoice
import com.effyshopping.driver.mobile.app.AppContainer
import com.effyshopping.driver.mobile.core.presentation.DriverSteps
import com.effyshopping.driver.mobile.core.presentation.StatusBarOn
import com.effyshopping.driver.mobile.core.session.SessionState
import com.effyshopping.driver.mobile.core.theme.LocalEffyDark
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus

/** A driver with no avatar is asked for one as they come in: never with no signal, and never in the middle of a shift. */
internal fun asksForAvatar(driver: Driver, offline: Boolean): Boolean = driver.avatar == null && !offline && driver.dutyStatus == DutyStatus.OFF_DUTY

/** Stands between a driver who has just come in and their work, until they have chosen an avatar (125). Decided once, on the way in. */
@Composable
fun AvatarGate(container: AppContainer, session: SessionState.SignedIn, content: @Composable () -> Unit) {
    val asked = remember { asksForAvatar(session.driver, session.offline) }
    if (!asked) {
        content()
        return
    }
    var later by rememberSaveable { mutableStateOf(false) }
    DriverSteps(session.driver.avatar == null && !later, depth = { if (it) 0 else 1 }) { asking ->
        if (!asking) {
            content()
            return@DriverSteps
        }
        StatusBarOn(LocalEffyDark.current)
        val vm = rememberAvatarChoice("avatar-first", save = { container.session.onRecord(container.chooseAvatar(it)) }, problemOf = ::avatarProblemOf)
        val st by vm.state.collectAsState()
        ChooseAvatarScreen(current = null, state = st, onChoose = vm::choose, onMoved = vm::clearProblem, onLater = { later = true })
    }
}
