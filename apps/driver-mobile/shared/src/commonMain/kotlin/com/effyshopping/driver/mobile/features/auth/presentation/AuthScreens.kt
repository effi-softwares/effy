package com.effyshopping.driver.mobile.features.auth.presentation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.driver.mobile.app.AppContainer

/**
 * Composition wiring only: the ViewModel receives explicit use cases and the session authority. [onSetUp] (a personal
 * phone) sets this phone up as an Effy phone; [onBackToRoster] (an Effy phone) goes back to who's driving (124).
 */
@Composable
fun SignInFlow(container: AppContainer, reducedMotion: Boolean = false, onSetUp: (() -> Unit)? = null, onBackToRoster: (() -> Unit)? = null) {
    val viewModel = viewModel {
        AuthViewModel(
            requestSignInCode = container.requestSignInCode,
            confirmSignIn = container.confirmSignIn,
            session = container.session,
        )
    }
    val state by viewModel.state.collectAsState()
    SignInScreen(
        state = state,
        onEmailChange = viewModel::onEmailChange,
        onCodeChange = viewModel::onCodeChange,
        onPrimaryAction = {
            when (state.stage) {
                AuthStage.Email -> viewModel.sendCode()
                AuthStage.Code -> viewModel.submitCode()
            }
        },
        onResend = viewModel::resendCode,
        onDifferentEmail = viewModel::backToEmail,
        onBack = viewModel::onBack,
        reducedMotion = reducedMotion,
        onSetUp = onSetUp,
        onBackToRoster = onBackToRoster,
    )
}
