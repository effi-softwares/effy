package com.effyshopping.customer.mobile.features.addresses.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.delivery.Coverage
import com.effyshopping.customer.mobile.core.delivery.CoverageWords
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyChevron
import com.effyshopping.customer.mobile.core.presentation.EffyConfirmSheet
import com.effyshopping.customer.mobile.core.presentation.EffyEmptyState
import com.effyshopping.customer.mobile.core.presentation.EffyGhostButton
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyMinTouchTarget
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import com.effyshopping.customer.mobile.core.presentation.EffySheet
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonShape
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.features.addresses.domain.AddressPhone
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_briefcase
import com.effyshopping.customer.mobile.resources.lucide_house
import com.effyshopping.customer.mobile.resources.lucide_map_pin
import com.effyshopping.customer.mobile.resources.lucide_message_square
import com.effyshopping.customer.mobile.resources.lucide_pencil
import com.effyshopping.customer.mobile.resources.lucide_trash_2
import com.effyshopping.customer.mobile.resources.lucide_truck
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/**
 * The address book (design B, 2026-12-03): the default address first, large - where orders go - with Edit and Delete; then the
 * other addresses, each with "Deliver here" (makes it the default) and Delete; "Add address" pinned at the bottom. A row's body
 * opens its edit sheet. Rows are never cards (Principle V).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddressBookScreen(container: AppContainer, onBack: () -> Unit) {
    val vm = viewModel {
        AddressBookViewModel(
            container.listSavedAddresses, container.addSavedAddress, container.updateSavedAddress,
            container.setDefaultAddress, container.deleteSavedAddress,
        )
    }
    val state by vm.state.collectAsState()
    val first = state.addresses.firstOrNull { it.isDefault } ?: state.addresses.firstOrNull()
    val others = state.addresses.filter { it != first }

    Column(Modifier.fillMaxSize()) {
        EffyAppBar(title = "Address book", onBack = onBack)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                state.loading -> AddressBookSkeleton()

                first == null -> EffyEmptyState(
                    title = "No saved addresses",
                    body = "Add a delivery address and it’ll be ready at checkout.",
                    icon = Res.drawable.lucide_map_pin,
                    actionLabel = "Add address",
                    onAction = { vm.openAdd() },
                )

                else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = EffySpacing.xl)) {
                    state.error?.let { err ->
                        item(key = "error") { EffyInlineError(err, modifier = Modifier.padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s)) }
                    }
                    item(key = first.id) {
                        DeliveringTo(first, onEdit = { vm.openEdit(first.id) }, onDelete = { vm.askDelete(first.id) })
                    }
                    if (others.isNotEmpty()) {
                        item(key = "others") {
                            EffyHairline()
                            Text(
                                "Other addresses", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.lg),
                            )
                        }
                        itemsIndexed(others, key = { _, it -> it.id }) { i, address ->
                            if (i > 0) EffyHairline()
                            AddressRow(
                                address,
                                onEdit = { vm.openEdit(address.id) },
                                onDeliverHere = { vm.makeDefault(address.id) },
                                onDelete = { vm.askDelete(address.id) },
                            )
                        }
                    }
                }
            }
        }
        if (!state.loading && first != null) {
            EffyPinnedBar { EffyPrimaryButton(label = "Add address", onClick = { vm.openAdd() }) }
        }
    }

    // Add / edit form.
    state.sheet?.let { sheet ->
        // No discard prompt: this form's draft lives in the ViewModel and survives the sheet closing.
        EffySheet(
            title = if (sheet.editingId != null) "Edit address" else "Add an address",
            onDismiss = { vm.dismissSheet() },
            primaryLabel = if (sheet.editingId != null) "Save" else "Save address",
            onPrimary = { vm.submit() },
            primaryEnabled = !sheet.saving,
            primaryLoading = sheet.saving,
            // 087 (AddressForm board): full height, Save pinned above the keyboard.
            fullHeight = true,
        ) {
            AddressFormSheet(
                form = sheet.form,
                fieldErrors = sheet.fieldErrors,
                onChange = vm::onFormChange,
            )
        }
    }

    // Confirm delete - a sheet with its actions pinned (087: no dialogs).
    state.pendingDeleteId?.let {
        EffyConfirmSheet(
            title = "Delete this address?",
            body = "This won’t affect any past orders.",
            confirmLabel = "Delete address",
            onConfirm = { vm.confirmDelete() },
            onDismiss = { vm.cancelDelete() },
        )
    }

    // Delete-default blocked (server 409): prompt to reassign first.
    if (state.reassignPrompt) {
        EffySheet(
            title = "Set another default first",
            onDismiss = { vm.dismissReassignPrompt() },
            primaryLabel = "Got it",
            onPrimary = { vm.dismissReassignPrompt() },
            cancelLabel = null,
        ) {
            Text(
                "This is your default delivery address. Make another address the default, then delete this one.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** The book before it reads: the default address's shape, then one other row. */
@Composable
private fun AddressBookSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(Modifier.fillMaxSize(), label = "Loading your addresses") {
        Column(Modifier.fillMaxSize().padding(horizontal = EffySpacing.lg, vertical = EffySpacing.lg), verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            EffySkeletonShape(CircleShape, Modifier.size(PinSize))
            EffySkeletonText(type.labelSmall, Modifier.fillMaxWidth(), widthFraction = 0.3f)
            EffySkeletonText(type.headlineMedium, Modifier.fillMaxWidth(), widthFraction = 0.4f)
            EffySkeletonText(type.bodyLarge, Modifier.fillMaxWidth(), widthFraction = 0.85f)
            EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.6f)
        }
    }
}

private val PinSize = 48.dp
private val PlaceIconSize = 44.dp

/** The icon for an address's label: a house for Home, a briefcase for Work, a pin for anything else. */
private fun SavedAddress.icon(): DrawableResource = when (label) {
    "Home" -> Res.drawable.lucide_house
    "Work" -> Res.drawable.lucide_briefcase
    else -> Res.drawable.lucide_map_pin
}

/** The default address, large: where orders go unless the shopper picks another at checkout. */
@Composable
private fun DeliveringTo(address: SavedAddress, onEdit: () -> Unit, onDelete: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = EffySpacing.lg, vertical = EffySpacing.lg)) {
        Box(Modifier.size(PinSize).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
            Icon(painterResource(Res.drawable.lucide_map_pin), contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(24.dp))
        }
        Text(
            "DELIVERING TO",
            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold, letterSpacing = 0.12.em),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = EffySpacing.md),
        )
        Text(address.label?.takeIf { it.isNotBlank() } ?: "Default address", style = MaterialTheme.typography.headlineMedium)
        Column(Modifier.padding(top = EffySpacing.xs), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            AddressDetails(address, MaterialTheme.typography.bodyLarge)
            address.defaultInstructions?.takeUnless { it.isEmpty }?.let { instructions ->
                Row(Modifier.padding(top = EffySpacing.xs), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(painterResource(Res.drawable.lucide_message_square), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp).size(16.dp))
                    Text(
                        listOfNotNull(instructions.handover?.label, instructions.note?.takeIf { it.isNotBlank() }).joinToString(" · "),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        Row(Modifier.padding(top = EffySpacing.md), horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            EffySecondaryButton("Edit", onClick = onEdit, modifier = Modifier.weight(1f), leading = { ButtonIcon(Res.drawable.lucide_pencil) })
            EffySecondaryButton("Delete", onClick = onDelete, modifier = Modifier.weight(1f), leading = { ButtonIcon(Res.drawable.lucide_trash_2) })
        }
    }
}

@Composable
private fun ButtonIcon(icon: DrawableResource) {
    Icon(painterResource(icon), contentDescription = null, modifier = Modifier.size(18.dp))
}

/** Another address: its icon, label, details; the body opens edit; "Deliver here" makes it the default. */
@Composable
private fun AddressRow(address: SavedAddress, onEdit: () -> Unit, onDeliverHere: () -> Unit, onDelete: () -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = EffyMinTouchTarget).clickable(onClick = onEdit)
                .padding(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.md),
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        ) {
            Box(Modifier.size(PlaceIconSize).clip(CircleShape).background(EffySurface.tint), contentAlignment = Alignment.Center) {
                Icon(painterResource(address.icon()), contentDescription = null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(22.dp))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                address.label?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.titleMedium) }
                AddressDetails(address, MaterialTheme.typography.bodyLarge)
            }
            EffyChevron(Modifier.align(Alignment.CenterVertically))
        }
        // Not part of the edit target; Delete is the quiet one. The link's own padding brings its words in line with the text.
        Row(
            Modifier.fillMaxWidth().padding(start = EffySpacing.lg + PlaceIconSize, end = EffySpacing.lg),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            EffyTextLink("Deliver here", onClick = onDeliverHere)
            Spacer(Modifier.weight(1f))
            EffyGhostButton("Delete", onClick = onDelete, color = MaterialTheme.colorScheme.onSurfaceVariant, leading = Res.drawable.lucide_trash_2)
        }
    }
}

/** The address, who receives it (and their number), and who delivers there - the same in both places. */
@Composable
private fun AddressDetails(address: SavedAddress, lineStyle: TextStyle) {
    Text(address.formatLines(), style = lineStyle)
    Text(
        listOfNotNull(address.recipientName, address.phone?.takeIf { it.isNotBlank() }).joinToString(" · "),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
    // The driver calls this number; an address saved before it was required says so.
    if (!AddressPhone.callable(address.phone)) {
        Text(AddressPhone.NEEDED, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = MaterialTheme.colorScheme.onSurface)
    }
    // Who delivers here, or the one refusal sentence: checkout's words, learnt here rather than after building an order.
    CoverageWords.describe(address.coverage)?.let {
        when (address.coverage) {
            Coverage.None -> EffyInlineError(it)
            Coverage.Effy -> Row(Modifier.padding(top = EffySpacing.xs), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(painterResource(Res.drawable.lucide_truck), contentDescription = null, tint = EffyRoles.brand, modifier = Modifier.size(16.dp))
                Text(it, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = EffyRoles.brand)
            }
            else -> Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

private fun SavedAddress.formatLines(): String = buildString {
    append(line1)
    line2?.takeIf { it.isNotBlank() }?.let { append(", ").append(it) }
    append(", ").append(city)
    region?.takeIf { it.isNotBlank() }?.let { append(" ").append(it) }
    append(" ").append(postalCode)
}
