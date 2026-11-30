package com.effyshopping.driver.mobile.features.account

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.phones.SharedPhoneWords
import com.effyshopping.driver.mobile.core.platform.rememberTurnOnNotifications
import com.effyshopping.driver.mobile.core.presentation.DriverAlert
import com.effyshopping.driver.mobile.core.presentation.DriverAlertKind
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverGroup
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverLargeTitleBar
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverRow
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
import com.effyshopping.driver.mobile.core.presentation.DriverSectionLabel
import com.effyshopping.driver.mobile.core.presentation.DriverSheet
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.theme.AppearanceMode
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.design.EffyStorefrontShape
import com.effyshopping.driver.mobile.features.appupdate.AppUpdateWords
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneActions
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_bell
import com.effyshopping.driver.mobile.resources.lucide_chevron_right
import com.effyshopping.driver.mobile.resources.lucide_circle_help
import com.effyshopping.driver.mobile.resources.lucide_external_link
import com.effyshopping.driver.mobile.resources.lucide_file_text
import com.effyshopping.driver.mobile.resources.lucide_key_round
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_log_out
import com.effyshopping.driver.mobile.resources.lucide_map_pin
import com.effyshopping.driver.mobile.resources.lucide_package
import com.effyshopping.driver.mobile.resources.lucide_refresh_ccw
import com.effyshopping.driver.mobile.resources.lucide_refresh_cw
import com.effyshopping.driver.mobile.resources.lucide_smartphone
import com.effyshopping.driver.mobile.resources.lucide_truck

/** Who the driver is, their work set-up, this phone's settings, help and sign out (canvas `Account`). */
@Composable
fun AccountScreen(
    driver: Driver,
    appearanceMode: AppearanceMode,
    onAppearanceChange: (AppearanceMode) -> Unit,
    signingOut: Boolean,
    onOpenHelp: () -> Unit,
    onSignOut: () -> Unit,
    appVersion: String?,
    dispatchPhone: String?,
    hubDeskPhone: String?,
    handbookUrl: String?,
    onDial: (String) -> Unit,
    onOpenLink: (String) -> Unit,
    /** Stops and drops still on the driver's run, for the sign-out sheet; null when not known. */
    outstandingWork: Int? = null,
    /** Parcels from failed drops still with the driver. */
    parcelsToReturn: Int? = null,
    /** Updates saved on this phone and not sent yet - lost if the driver signs out now. */
    pendingUpdates: Int = 0,
    /** Backlog F3 - whether usage analytics are on; null hides the row. */
    analyticsOn: Boolean? = null,
    onToggleAnalytics: () -> Unit = {},
    /** The duty row opens Today, where the driver goes on or off duty. */
    onOpenDuty: () -> Unit = {},
    /** 123: the notification settings page. */
    onOpenNotifications: () -> Unit = {},
    /** 121 (FR-021): an optional update or a notice applies (shown even after Later), and Update now can do something. */
    updateAvailable: Boolean = false,
    onUpdate: () -> Unit = {},
    /** 124: this is an Effy phone: End shift in place of Sign out, and its lock and PIN. Null on a personal one. */
    phone: PhoneActions? = null,
) {
    var confirmSignOut by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        DriverLargeTitleBar("Account")
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Box(Modifier.size(64.dp).clip(CircleShape).background(EffyRoles.primaryMuted), contentAlignment = Alignment.Center) {
                    Text(driver.initials(), fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                }
                Column {
                    Text(driver.display, fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold)
                    Text("${driver.workEmail} · Driver", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            Column {
                DriverSectionLabel("Your work")
                DriverGroup {
                    // A field the record does not have is left out, never filled with a stand-in.
                    driver.hub?.takeIf { it.isNotBlank() }?.let { hub ->
                        // The street address under the hub's name (pilot fix 12): a long line does not fit a trailing value.
                        DriverRow(
                            title = "Hub",
                            meta = driver.hubAddress,
                            leading = { DriverIcon(Res.drawable.lucide_map_pin, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                            trailing = { Text(hub, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant) },
                        )
                    }
                    driver.vehicleLabel()?.let { WorkRow(Res.drawable.lucide_truck, "Vehicle", it) }
                    val on = driver.dutyStatus == DutyStatus.ON_DUTY
                    DriverRow(
                        title = "Duty",
                        onClick = onOpenDuty,
                        last = true,
                        leading = {
                            Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
                                Box(Modifier.size(10.dp).clip(CircleShape).background(if (on) EffyRoles.brand else MaterialTheme.colorScheme.outline))
                            }
                        },
                        trailing = {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    if (on) "On duty" else "Off duty",
                                    style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium),
                                    color = if (on) EffyRoles.brand else MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        },
                    )
                }
                Text(
                    "Wrong hub or vehicle? Ask dispatch to change it.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }

            Column {
                DriverSectionLabel("This phone")
                DriverGroup {
                    if (phone != null) {
                        WorkRow(Res.drawable.lucide_smartphone, SharedPhoneWords.of("account.phone"), phone.phoneName)
                        DriverRow(
                            title = SharedPhoneWords.of("account.lock"), meta = SharedPhoneWords.of("account.lockHint"), onClick = phone.lock,
                            leading = { DriverIcon(Res.drawable.lucide_lock, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                            trailing = { DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                        )
                        DriverRow(
                            title = SharedPhoneWords.of("account.changePin"), onClick = phone.changePin,
                            leading = { DriverIcon(Res.drawable.lucide_key_round, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                            trailing = { DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                        )
                    }
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Appearance", style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium))
                        AppearanceSegments(appearanceMode, onAppearanceChange)
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    val turnOn = rememberTurnOnNotifications()
                    DriverRow(
                        title = "Notifications",
                        meta = if (turnOn != null) "Off - you won't hear about new work" else null,
                        onClick = onOpenNotifications,
                        leading = { DriverIcon(Res.drawable.lucide_bell, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                        trailing = {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(if (turnOn != null) "Off" else "On", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        },
                        last = analyticsOn == null,
                    )
                    if (analyticsOn != null) {
                        DriverRow(
                            title = "Usage analytics",
                            meta = "Helps us improve the app. Never your location.",
                            onClick = onToggleAnalytics,
                            trailing = { Text(if (analyticsOn) "On" else "Off", color = MaterialTheme.colorScheme.onSurfaceVariant) },
                            last = true,
                        )
                    }
                }
            }

            Column {
                DriverSectionLabel("Help")
                DriverGroup {
                    if (updateAvailable) {
                        DriverRow(AppUpdateWords.AVAILABLE, meta = "A new version of Effy Driver is ready", onClick = onUpdate,
                            leading = { DriverIcon(Res.drawable.lucide_refresh_cw, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                            trailing = { DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) })
                    }
                    if (dispatchPhone != null) {
                        DriverRow("Call dispatch", meta = "For anything about today's work", onClick = { onDial(dispatchPhone) },
                            leading = { DriverIcon(Res.drawable.lucide_smartphone, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                            trailing = { DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) })
                    }
                    if (hubDeskPhone != null) {
                        DriverRow("Call the hub desk", meta = driver.hub?.takeIf { it.isNotBlank() }, onClick = { onDial(hubDeskPhone) },
                            leading = { DriverIcon(Res.drawable.lucide_map_pin, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                            trailing = { DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) })
                    }
                    if (handbookUrl != null) {
                        DriverRow("Driver handbook", meta = "Opens in your browser", onClick = { onOpenLink(handbookUrl) },
                            leading = { DriverIcon(Res.drawable.lucide_file_text, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                            trailing = { DriverIcon(Res.drawable.lucide_external_link, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) })
                    }
                    DriverRow("Help and common questions", onClick = onOpenHelp, last = true,
                        leading = { DriverIcon(Res.drawable.lucide_circle_help, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                        trailing = { DriverIcon(Res.drawable.lucide_chevron_right, size = 16.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant) })
                }
            }

            DriverButton(
                if (phone != null) SharedPhoneWords.of("endShift.button") else "Sign out",
                onClick = { confirmSignOut = true },
                style = DriverButtonStyle.Outline,
                icon = Res.drawable.lucide_log_out,
                enabled = !signingOut,
                loading = signingOut,
                tall = false,
                modifier = Modifier.fillMaxWidth(),
            )
            if (phone != null) {
                Text(
                    SharedPhoneWords.of("endShift.hint"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
                )
            }
            Text(
                listOfNotNull("Effy Driver", appVersion?.takeIf { it.isNotBlank() }?.let { "Version $it" }).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(bottom = 16.dp),
            )
        }
    }

    if (confirmSignOut && phone != null) {
        EndShiftSheet(
            phoneName = phone.phoneName,
            onDuty = driver.dutyStatus == DutyStatus.ON_DUTY,
            outstandingWork = outstandingWork,
            parcelsToReturn = parcelsToReturn,
            pendingUpdates = pendingUpdates,
            onConfirm = { offDuty -> confirmSignOut = false; phone.endShift(offDuty) },
            onDismiss = { confirmSignOut = false },
        )
    } else if (confirmSignOut) {
        SignOutSheet(
            outstandingWork = outstandingWork,
            parcelsToReturn = parcelsToReturn,
            pendingUpdates = pendingUpdates,
            onConfirm = { confirmSignOut = false; onSignOut() },
            onDismiss = { confirmSignOut = false },
        )
    }
}

/** A label with its icon, and the value on the right (Hub, Vehicle). Read only. */
@Composable
private fun WorkRow(icon: org.jetbrains.compose.resources.DrawableResource, label: String, value: String) {
    DriverRow(
        title = label,
        leading = { DriverIcon(icon, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
        trailing = { Text(value, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant) },
    )
}

/** Match phone / Light / Dark, inline (the canvas has no separate appearance screen). */
@Composable
private fun AppearanceSegments(mode: AppearanceMode, onChange: (AppearanceMode) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val shape = EffyStorefrontShape.card
    Row(
        Modifier.fillMaxWidth().clip(shape).border(1.dp, scheme.outlineVariant, shape).selectableGroup(),
    ) {
        listOf(AppearanceMode.System to "Match phone", AppearanceMode.Light to "Light", AppearanceMode.Dark to "Dark").forEachIndexed { i, (m, label) ->
            val on = m == mode
            if (i > 0) Box(Modifier.width(1.dp).heightIn(min = 52.dp).background(scheme.outlineVariant))
            Row(
                Modifier
                    .weight(1f)
                    .heightIn(min = 52.dp)
                    .background(if (on) scheme.surfaceVariant else scheme.background)
                    .selectable(selected = on, role = Role.RadioButton, onClick = { onChange(m) })
                    .padding(horizontal = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (m == AppearanceMode.System) DriverIcon(Res.drawable.lucide_smartphone, size = 16.dp)
                Text(label, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium), textAlign = TextAlign.Center)
            }
        }
    }
}

/** "Sign out of Effy Driver?" - names what is still held and what has not sent (canvas `SignOut`). */
@Composable
private fun SignOutSheet(
    outstandingWork: Int?,
    parcelsToReturn: Int?,
    pendingUpdates: Int,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    DriverSheet(
        title = "Sign out of Effy Driver?",
        icon = Res.drawable.lucide_log_out,
        description = "You'll go off duty and stop getting work notifications on this phone.",
        onDismiss = onDismiss,
    ) {
        if (outstandingWork != null && outstandingWork > 0) {
            DriverAlert(
                DriverAlertKind.Muted, Res.drawable.lucide_package,
                title = "You still have $outstandingWork ${if (outstandingWork == 1) "stop" else "stops"} on your run",
                description = "Dispatch will be told and may give ${if (outstandingWork == 1) "it" else "them"} to someone else.",
            )
        }
        if (parcelsToReturn != null && parcelsToReturn > 0) {
            DriverAlert(
                DriverAlertKind.Muted, Res.drawable.lucide_package,
                title = "${if (parcelsToReturn == 1) "1 parcel" else "$parcelsToReturn parcels"} to return to the hub",
                description = "Check ${if (parcelsToReturn == 1) "it" else "them"} in at the hub before you finish.",
            )
        }
        if (pendingUpdates > 0) {
            DriverAlert(
                DriverAlertKind.Problem, Res.drawable.lucide_refresh_ccw,
                title = if (pendingUpdates == 1) "1 update hasn't sent yet" else "$pendingUpdates updates haven't sent yet",
                description = "Wait for signal first, or ${if (pendingUpdates == 1) "it" else "they"} will be lost when you sign out.",
            )
        }
        DriverButton("Sign out", onClick = onConfirm, style = DriverButtonStyle.Problem, modifier = Modifier.fillMaxWidth())
        DriverButton("Stay signed in", onClick = onDismiss, style = DriverButtonStyle.Ghost, tall = false, modifier = Modifier.fillMaxWidth())
    }
}

/** "End your shift?" on an Effy phone (124). Nothing is lost by it: work still to be sent is sent first. */
@Composable
private fun EndShiftSheet(
    phoneName: String,
    onDuty: Boolean,
    outstandingWork: Int?,
    parcelsToReturn: Int?,
    pendingUpdates: Int,
    onConfirm: (offDuty: Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    var offDuty by remember { mutableStateOf(true) }
    DriverSheet(
        title = SharedPhoneWords.of("endShift.title"),
        icon = Res.drawable.lucide_log_out,
        description = SharedPhoneWords.of("endShift.text", "phone" to phoneName),
        onDismiss = onDismiss,
    ) {
        if (outstandingWork != null && outstandingWork > 0) {
            DriverMessage(DriverSaid(SharedPhoneWords.of("endShift.work", "run" to if (outstandingWork == 1) "1 stop" else "$outstandingWork stops"), icon = Res.drawable.lucide_package, problem = false), centred = false)
        }
        if (parcelsToReturn != null && parcelsToReturn > 0) {
            DriverAlert(
                DriverAlertKind.Muted, Res.drawable.lucide_package,
                title = "${if (parcelsToReturn == 1) "1 parcel" else "$parcelsToReturn parcels"} to return to the hub",
                description = "Check ${if (parcelsToReturn == 1) "it" else "them"} in at the hub before you finish.",
            )
        }
        if (onDuty) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = DriverSize.target).toggleable(value = offDuty, role = Role.Checkbox, onValueChange = { offDuty = it }),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Checkbox(checked = offDuty, onCheckedChange = null)
                Text(SharedPhoneWords.of("endShift.offDuty"), style = MaterialTheme.typography.bodyLarge)
            }
        }
        Text(
            if (pendingUpdates > 0) SharedPhoneWords.waiting(pendingUpdates) else SharedPhoneWords.of("endShift.sent"),
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        DriverButton(SharedPhoneWords.of("endShift.button"), onClick = { onConfirm(onDuty && offDuty) }, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("endShift.cancel"), onClick = onDismiss, style = DriverButtonStyle.Ghost, tall = false, modifier = Modifier.fillMaxWidth())
    }
}

private fun Driver.vehicleLabel(): String? =
    listOfNotNull(vehicle.type, vehicle.plate).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { null }

private fun Driver.initials(): String {
    val source = name.trim().ifBlank { workEmail.substringBefore("@") }
    val parts = source.split('.', '_', '-', ' ').filter { it.isNotBlank() }
    return when {
        parts.size >= 2 -> "${parts[0].first()}${parts[1].first()}"
        source.length >= 2 -> source.take(2)
        else -> "DR"
    }.uppercase()
}
