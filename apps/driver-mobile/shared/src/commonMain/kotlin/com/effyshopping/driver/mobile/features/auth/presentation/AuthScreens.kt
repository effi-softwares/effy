package com.effyshopping.driver.mobile.features.auth.presentation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.backhandler.BackHandler
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.driver.mobile.app.AppContainer
import com.effyshopping.driver.mobile.core.config.AppConfig
import com.effyshopping.driver.mobile.features.documents.DriverDocumentScreen

/**
 * Composition wiring only: the ViewModel receives explicit use cases and the session authority. [onSetUp] (a personal
 * phone) sets this phone up as an Effy phone; [onBackToRoster] (an Effy phone) goes back to who's driving (124).
 */
@OptIn(ExperimentalComposeUiApi::class)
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
    // 128: a document opened from sign-in is a page over it; a link inside pushes another, Back pops one. The email and
    // code typed so far live in the ViewModel, so nothing is lost while a page is open.
    var openDocs by rememberSaveable { mutableStateOf(listOf<String>()) }
    if (openDocs.isNotEmpty()) {
        val pop = { openDocs = openDocs.dropLast(1) }
        BackHandler { pop() }
        Box(Modifier.fillMaxSize().safeDrawingPadding()) {
            DriverDocumentScreen(
                slug = openDocs.last(),
                documents = container.legalDocuments,
                webSiteHost = AppConfig.webSiteHost,
                backLabel = "Sign in",
                onBack = pop,
                onOpenDocument = { openDocs = openDocs + it },
            )
        }
        return
    }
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
        onOpenDocument = { openDocs = openDocs + it },
    )
}
