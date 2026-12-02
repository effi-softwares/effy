package com.effyshopping.customer.mobile.features.feedback.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPageContent
import com.effyshopping.customer.mobile.core.presentation.EffyPageHero
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_message_square
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.collectAsState
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyChip
import com.effyshopping.customer.mobile.core.presentation.EffyEmptyState
import com.effyshopping.customer.mobile.core.presentation.EffyField
import com.effyshopping.customer.mobile.core.presentation.EffyTextArea
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.features.feedback.domain.FeedbackCategory
import com.effyshopping.customer.mobile.features.feedback.domain.SubmitFeedbackResult
import com.effyshopping.mobile.design.EffySpacing

/**
 * The feedback screen. One immutable state, rendered; the View calls the ViewModel for
 * actions (MVVM). On success it swaps to a confirmation with the reference code; on failure the fields
 * are left intact so the shopper's words survive.
 */
@Composable
fun FeedbackScreen(viewModel: FeedbackViewModel, onBack: () -> Unit) {
    val state by viewModel.state.collectAsState()

    // The Account pages' style (2026-12-01): a headline, the form's parts spaced on the ground, Send pinned at the bottom.
    Column(Modifier.fillMaxSize()) {
        EffyAppBar(title = "Give feedback", onBack = onBack)

        when (val result = state.result) {
            is SubmitFeedbackResult.Ok -> FeedbackConfirmation(result.referenceCode)
            else -> {
                FeedbackForm(state, viewModel, Modifier.weight(1f))
                EffyPinnedBar {
                    EffyPrimaryButton(
                        label = "Send feedback",
                        onClick = viewModel::submit,
                        enabled = state.canSubmit,
                        loading = state.submitting,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun FeedbackConfirmation(referenceCode: String) {
    EffyEmptyState(
        title = "Thanks - we've got it",
        body = "A real person will read what you sent. If it needs a reply, we'll email you back.\n\nYour reference: $referenceCode",
        icon = Res.drawable.lucide_check,
    )
}

@Composable
private fun FeedbackForm(state: FeedbackUiState, viewModel: FeedbackViewModel, modifier: Modifier) {
    EffyPageContent(modifier) {
        EffyPageHero(title = "What's on your mind?", icon = Res.drawable.lucide_message_square)

        Question("What kind of feedback is this?") {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(EffySpacing.s), verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                FeedbackCategory.entries.forEach { c ->
                    EffyChip(label = c.label, selected = state.category == c, onClick = { viewModel.setCategory(c) })
                }
            }
        }

        EffyTextArea(
            label = "Your message",
            value = state.message,
            onValueChange = viewModel::setMessage,
            placeholder = "Tell us what's on your mind…",
            error = if (state.result is SubmitFeedbackResult.Invalid && state.result.field == "message") "Please tell us a little about it." else null,
            modifier = Modifier.fillMaxWidth(),
        )

        Question("How would you rate your experience? (optional)") {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                (1..5).forEach { n ->
                    EffyChip(
                        label = n.toString(),
                        selected = state.rating == n,
                        onClick = { viewModel.setRating(if (state.rating == n) null else n) },
                    )
                }
            }
        }

        EffyField(
            label = if (state.signedIn) "Your name" else "Your name (optional)",
            value = state.name,
            onValueChange = viewModel::setName,
            placeholder = "Jamie",
            modifier = Modifier.fillMaxWidth(),
        )

        // Signed-in shoppers don't see this - the authed route uses their verified profile email.
        if (!state.signedIn) {
            Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                EffyField(
                    label = "Your email (optional)",
                    value = state.email,
                    onValueChange = viewModel::setEmail,
                    placeholder = "you@example.com",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                )
                EffyNote("Leave it if you'd like a reply. We won't use it for anything else.")
            }
        }

        val errorMessage = when (state.result) {
            is SubmitFeedbackResult.Invalid -> "Please check the highlighted fields and try again."
            SubmitFeedbackResult.RateLimited -> "You've sent us a few messages just now - please wait a little before sending another."
            SubmitFeedbackResult.Error -> "We couldn't send that just now. Your message is still here - try again in a moment."
            is SubmitFeedbackResult.Ok, null -> null
        }
        if (errorMessage != null) EffyInlineError(errorMessage)
    }
}

/** A question the form asks, in a field label's type, and its answers under it. */
@Composable
private fun Question(text: String, answers: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
        Text(text, style = MaterialTheme.typography.labelMedium)
        answers()
    }
}
