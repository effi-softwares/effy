package com.effyshopping.customer.mobile.features.account.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyChevron
import com.effyshopping.customer.mobile.core.presentation.EffyField
import com.effyshopping.customer.mobile.core.presentation.EffyGhostButton
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyMinTouchTarget
import com.effyshopping.customer.mobile.core.presentation.EffyPhoneField
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.session.SessionWriter
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.features.account.domain.Customer
import com.effyshopping.customer.mobile.features.account.domain.UpdateProfile
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_lock
import com.effyshopping.customer.mobile.resources.lucide_mail
import com.effyshopping.customer.mobile.resources.lucide_smartphone
import com.effyshopping.customer.mobile.resources.lucide_user
import com.effyshopping.mobile.design.EffySpacing
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/**
 * Personal info as icon rows with no input fields; a row opens a sheet - the name (first and last together), the mobile number, or
 * why the email is locked. Its own ViewModel, so its errors cannot leak onto other account screens.
 */

/** Which sheet is open. `null` = none. */
enum class EditableDetail { NAME, PHONE, EMAIL }

data class PersonalDetailsUiState(
    val saving: Boolean = false,
    val error: String? = null,
)

class PersonalDetailsViewModel(
    private val updateProfileUseCase: UpdateProfile,
    private val session: SessionWriter,
) : ViewModel() {
    private val _state = MutableStateFlow(PersonalDetailsUiState())
    val state = _state.asStateFlow()

    /**
     * Save the edited details, carrying the others through unchanged.
     *
     * Every field is sent, not just the edited one - the backend's PATCH writes the columns it
     * names, so an omitted field would be cleared. `""` means "cleared"; a `null` would be dropped by
     * `explicitNulls = false` and the clear would silently no-op.
     *
     * [onSaved] fires only on success. A failed save must leave the sheet open with
     * what the shopper typed still in it - including when the failure is an expired session, where the
     * temptation to close and bounce to sign-in would discard their work on the way.
     */
    fun save(
        customer: Customer,
        given: String = customer.name.given.orEmpty(),
        family: String = customer.name.family.orEmpty(),
        phone: String = customer.phone.orEmpty(),
        onSaved: () -> Unit,
    ) {
        _state.value = PersonalDetailsUiState(saving = true)
        viewModelScope.launch {
            try {
                val updated = updateProfileUseCase(given = given, family = family, phone = phone)
                session.setAuthenticated(updated)
                onSaved()
            } catch (e: AppException) {
                _state.value = PersonalDetailsUiState(error = message(e.error))
                if (e.error == AppError.Forbidden) session.recheck()
            } finally {
                _state.value = _state.value.copy(saving = false)
            }
        }
    }

    fun clearError() {
        _state.value = _state.value.copy(error = null)
    }

    private fun message(e: AppError): String = when (e) {
        is AppError.Validation -> e.message
        is AppError.RateLimited -> "Too many attempts. Please wait a little and try again."
        AppError.Network -> "No connection. Check your network and try again."
        AppError.Forbidden -> "This account can't be used."
        // The sheet stays open on this, so the typed value survives the trip to sign-in.
        AppError.Unauthenticated -> "Your session expired. Sign in again, then save."
        AppError.NotFound -> "We couldn't find that."
        AppError.Unavailable -> "We're having trouble right now. Try again shortly."
        else -> "Something went wrong. Try again."
    }
}

@Composable
fun PersonalDetailsScreen(container: AppContainer, customer: Customer) {
    val vm = viewModel { PersonalDetailsViewModel(container.updateProfile, container.session) }
    val state by vm.state.collectAsState()

    // `rememberSaveable`: the open sheet and its text survive process death, which a ViewModel does not.
    var editing by rememberSaveable { mutableStateOf<EditableDetail?>(null) }
    var given by rememberSaveable { mutableStateOf("") }
    var family by rememberSaveable { mutableStateOf("") }
    var phone by rememberSaveable { mutableStateOf("") }
    val close = { editing = null; vm.clearError() }
    val name = listOfNotNull(customer.name.given, customer.name.family).filter { it.isNotBlank() }.joinToString(" ")

    Column(Modifier.fillMaxSize()) {
        EffyAppBar(title = "Your details")
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top = EffySpacing.md, bottom = EffySpacing.xl)) {
            DetailCaption("About you")
            DetailRow(Res.drawable.lucide_user, "Name", name.ifBlank { null }, add = "Add your name") {
                given = customer.name.given.orEmpty(); family = customer.name.family.orEmpty(); editing = EditableDetail.NAME
            }
            EffyHairline()
            // No verified indicator. The value is self-asserted and this feature never verifies it, so a tick would be a claim the
            // platform cannot support - and one a shopper would reasonably rely on.
            DetailRow(
                Res.drawable.lucide_smartphone, "Mobile number", customer.phone?.takeIf { it.isNotBlank() }, add = "Add a number",
                note = "Only to call or text about a delivery",
            ) {
                phone = customer.phone.orEmpty(); editing = EditableDetail.PHONE
            }
            DetailCaption("Signing in", Modifier.padding(top = EffySpacing.xl + EffySpacing.s))
            // Shown, not editable; a tap explains rather than doing nothing. Changing an email is an identity operation.
            DetailRow(
                Res.drawable.lucide_mail, "Email", customer.email, note = "How you sign in. To change it, contact us.",
                trailing = {
                    Icon(painterResource(Res.drawable.lucide_lock), contentDescription = "Can't be changed", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                },
            ) { editing = EditableDetail.EMAIL }
        }
    }

    when (editing) {
        EditableDetail.NAME -> {
            val focus = remember { FocusRequester() }
            LaunchedEffect(Unit) { focus.requestFocus() }
            EffySheet(
                title = "Your name", onDismiss = close, cancelLabel = null,
                primaryLabel = "Save", onPrimary = { vm.save(customer, given = given, family = family, onSaved = close) },
                primaryEnabled = !state.saving, primaryLoading = state.saving,
            ) {
                EffyField("First name", given, { given = it }, Modifier.focusRequester(focus))
                EffyField("Last name", family, { family = it }, error = state.error)
            }
        }
        EditableDetail.PHONE -> {
            val focus = remember { FocusRequester() }
            LaunchedEffect(Unit) { focus.requestFocus() }
            EffySheet(
                title = "Mobile number", onDismiss = close, cancelLabel = null,
                primaryLabel = "Save", onPrimary = { vm.save(customer, phone = phone, onSaved = close) },
                primaryEnabled = !state.saving, primaryLoading = state.saving,
            ) {
                Text("We'll only call or text about a delivery.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                EffyPhoneField("Mobile number", phone, { phone = it }, numberModifier = Modifier.focusRequester(focus), error = state.error)
                // `""` clears it (see [PersonalDetailsViewModel.save]).
                if (!customer.phone.isNullOrBlank()) {
                    EffyGhostButton(
                        "Remove number", onClick = { vm.save(customer, phone = "", onSaved = close) },
                        modifier = Modifier.fillMaxWidth(), enabled = !state.saving, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        EditableDetail.EMAIL -> EffySheet(title = "Your email", onDismiss = close, cancelLabel = null, primaryLabel = "Got it", onPrimary = close) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
                Icon(painterResource(Res.drawable.lucide_lock), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                Text(customer.email, style = MaterialTheme.typography.bodyLarge)
            }
            Text(
                "Your email is how you sign in, so it can't be changed here. To move your account to a different address, write to us at " +
                    "hello@effyshopping.com.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        null -> Unit
    }
}

/**
 * One detail (Your details, Security): its icon, label and value - or, with no value, a blue "Add …" - an optional note, and what
 * sits at the end (a chevron unless told otherwise). No [onClick], no tap.
 */
@Composable
internal fun DetailRow(
    icon: DrawableResource,
    label: String,
    value: String?,
    add: String? = null,
    note: String? = null,
    trailing: @Composable () -> Unit = { EffyChevron() },
    onClick: (() -> Unit)? = null,
) {
    val missing = value == null
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffyMinTouchTarget)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.lg),
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val scheme = MaterialTheme.colorScheme
        Box(
            Modifier.size(40.dp).clip(CircleShape).background(if (missing) EffyRoles.primaryMuted else EffySurface.tint),
            contentAlignment = Alignment.Center,
        ) {
            Icon(painterResource(icon), contentDescription = null, tint = if (missing) scheme.primary else scheme.onSurface, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            Text(
                value ?: add.orEmpty(),
                style = MaterialTheme.typography.bodyLarge.copy(fontWeight = if (missing) FontWeight.SemiBold else FontWeight.Medium),
                color = if (missing) scheme.primary else scheme.onSurface,
            )
            note?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant) }
        }
        trailing()
    }
}

@Composable
internal fun DetailCaption(text: String, modifier: Modifier = Modifier) {
    Text(
        text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.padding(horizontal = EffySpacing.lg).padding(bottom = EffySpacing.s),
    )
}
