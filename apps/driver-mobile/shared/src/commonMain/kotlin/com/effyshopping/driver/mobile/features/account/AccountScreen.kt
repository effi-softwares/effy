package com.effyshopping.driver.mobile.features.account

import com.effyshopping.driver.mobile.core.presentation.DriverShape
import com.effyshopping.driver.mobile.core.presentation.ShiftDot
import com.effyshopping.driver.mobile.core.presentation.DriverMovingIcon
import com.effyshopping.driver.mobile.core.presentation.DriverGlyph
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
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
import com.effyshopping.driver.mobile.core.presentation.DriverEdge
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverListLabel
import com.effyshopping.driver.mobile.core.presentation.DriverListRow
import com.effyshopping.driver.mobile.core.presentation.DriverRows
import com.effyshopping.driver.mobile.core.presentation.DriverPortrait
import com.effyshopping.driver.mobile.core.presentation.DriverSheet
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.LocalBarRoom
import com.effyshopping.driver.mobile.core.theme.AppearanceMode
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.features.appupdate.AppUpdateWords
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.features.driver.domain.DutyStatus
import com.effyshopping.driver.mobile.features.phone.presentation.PhoneActions
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_bell
import com.effyshopping.driver.mobile.resources.lucide_circle_help
import com.effyshopping.driver.mobile.resources.lucide_file_text
import com.effyshopping.driver.mobile.resources.lucide_shield
import com.effyshopping.driver.mobile.resources.lucide_user_round
import com.effyshopping.driver.mobile.resources.lucide_info
import com.effyshopping.driver.mobile.resources.lucide_scroll_text
import com.effyshopping.driver.mobile.resources.lucide_key_round
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_log_out
import com.effyshopping.driver.mobile.resources.lucide_map_pin
import com.effyshopping.driver.mobile.resources.lucide_package
import com.effyshopping.driver.mobile.resources.lucide_pencil
import com.effyshopping.driver.mobile.resources.lucide_phone
import com.effyshopping.driver.mobile.resources.lucide_power
import com.effyshopping.driver.mobile.resources.lucide_refresh_ccw
import com.effyshopping.driver.mobile.resources.lucide_refresh_cw
import com.effyshopping.driver.mobile.resources.lucide_smartphone
import com.effyshopping.driver.mobile.resources.lucide_sun
import com.effyshopping.driver.mobile.resources.lucide_sun_moon
import com.effyshopping.driver.mobile.resources.lucide_truck
import com.effyshopping.driver.mobile.resources.lucide_warehouse
import org.jetbrains.compose.resources.DrawableResource

/** Who the driver is, their work set-up, this phone's settings, help and sign out (canvas `Account`). */
@Composable
fun AccountScreen(
    driver: Driver,
    appearanceMode: AppearanceMode,
    onAppearanceChange: (AppearanceMode) -> Unit,
    signingOut: Boolean,
    onOpenHelp: () -> Unit,
    /** 131: what Effy keeps after a driver leaves, and how to ask for it to go sooner. */
    onOpenYourData: () -> Unit,
    onSignOut: () -> Unit,
    appVersion: String?,
    dispatchPhone: String?,
    hubDeskPhone: String?,
    onDial: (String) -> Unit,
    /** 128: opens one of the driver's documents (`driver-privacy`, `driver-terms`, `driver-handbook`,
     *  `driver-open-source-licences`) in the app. */
    onOpenDocument: (String) -> Unit,
    /** Stops and drops still on the driver's run, for the sign-out sheet; null when not known. */
    outstandingWork: Int? = null,
    /** Parcels from failed drops still with the driver. */
    parcelsToReturn: Int? = null,
    /** Updates saved on this phone and not sent yet - lost if the driver signs out now. */
    pendingUpdates: Int = 0,
    /** Backlog F3 - whether usage analytics are on; null hides the row. */
    analyticsOn: Boolean? = null,
    onToggleAnalytics: () -> Unit = {},
    /** The shift row opens Today. */
    onOpenDuty: () -> Unit = {},
    /** 123: the notification settings page. */
    onOpenNotifications: () -> Unit = {},
    /** 125: their avatar was tapped. */
    onChangeAvatar: () -> Unit = {},
    /** 121 (FR-021): an optional update or a notice applies (shown even after Later), and Update now can do something. */
    updateAvailable: Boolean = false,
    onUpdate: () -> Unit = {},
    /** 124: this is an Effy phone: End shift in place of Sign out, and its lock and PIN. Null on a personal one. */
    phone: PhoneActions? = null,
    onStartShift: () -> Unit = {},
    onEndShift: () -> Unit = {},
    packagesInVan: Int = 0,
) {
    var confirmSignOut by remember { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme
    val on = driver.dutyStatus == DutyStatus.ON_DUTY
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 16.dp + LocalBarRoom.current)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = DriverEdge), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Box(Modifier.size(136.dp), contentAlignment = Alignment.Center) {
                // Pressed as a circle, but nothing of the picture is cut to one.
                Box(
                    Modifier.fillMaxSize().clip(CircleShape).clickable(role = Role.Button, onClickLabel = "Change it", onClick = onChangeAvatar)
                        .semantics { contentDescription = "Your avatar" },
                )
                DriverPortrait(driver.avatar, 124.dp)
                Box(Modifier.align(Alignment.BottomEnd).padding(8.dp).size(36.dp).clip(CircleShape).background(scheme.background).padding(3.dp).clip(CircleShape).background(scheme.surfaceVariant), contentAlignment = Alignment.Center) {
                    DriverIcon(Res.drawable.lucide_pencil, size = 15.dp)
                }
            }
            Text(
                driver.display, style = MaterialTheme.typography.headlineLarge, textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 12.dp).semantics { heading() },
            )
            Text(driver.workEmail, style = MaterialTheme.typography.bodyLarge, color = scheme.onSurfaceVariant, textAlign = TextAlign.Center)
            Row(
                Modifier.padding(top = 12.dp).heightIn(min = DriverSize.target).clip(DriverShape.compact).background(if (on) EffyRoles.brandMuted else scheme.surfaceVariant)
                    .clickable(role = Role.Button, onClickLabel = "Change it on Today", onClick = onOpenDuty).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                val ink = if (on) EffyRoles.brand else scheme.onSurfaceVariant
                ShiftDot(on, ink)
                Text(if (on) "On shift" else "Off shift", style = MaterialTheme.typography.titleSmall, color = ink)
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 24.dp, bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
            if (phone != null) {
                Quick(SharedPhoneWords.of("account.lock"), Res.drawable.lucide_lock, phone.lock)
                Quick(SharedPhoneWords.of("account.changePin"), Res.drawable.lucide_key_round, phone.changePin)
            }
            if (phone == null && !on) Quick("Start shift", Res.drawable.lucide_power, onStartShift)
            dispatchPhone?.let { Quick("Call dispatch", Res.drawable.lucide_phone) { onDial(it) } }
            if (phone == null) hubDeskPhone?.let { Quick("Call hub desk", Res.drawable.lucide_warehouse) { onDial(it) } }
        }

        // A field the record does not have is left out, never filled with a stand-in.
        val hub = driver.hub?.takeIf { it.isNotBlank() }
        val vehicle = driver.vehicleLabel()
        if (hub != null || vehicle != null) {
            DriverListLabel("Your work", Modifier.padding(top = 20.dp))
            DriverRows(inset = DriverEdge) {
                hub?.let { DriverListRow(it, Res.drawable.lucide_map_pin, meta = driver.hubAddress) }
                vehicle?.let { DriverListRow(it, Res.drawable.lucide_truck, meta = "Wrong hub or vehicle? Ask dispatch to change it.") }
            }
        }

        DriverListLabel("This phone", Modifier.padding(top = 20.dp))
        val turnOn = rememberTurnOnNotifications()
        DriverRows(inset = DriverEdge) {
            phone?.let { DriverListRow(SharedPhoneWords.of("account.phone"), Res.drawable.lucide_smartphone, meta = SharedPhoneWords.of("account.lockHint"), value = it.phoneName) }
            DriverListRow(
                "Notifications", Res.drawable.lucide_bell, meta = if (turnOn != null) "Off - you won't hear about new work" else null,
                value = if (turnOn != null) "Off" else "On", tint = if (turnOn != null) EffyRoles.problem else null, onClick = onOpenNotifications,
            )
            if (analyticsOn != null) {
                DriverListRow(
                    "Usage analytics", Res.drawable.lucide_info, meta = "Helps us improve the app. Never your location.", value = if (analyticsOn) "On" else "Off",
                    chevron = false, onClick = onToggleAnalytics,
                )
            }
        }
        DriverListLabel("Appearance", Modifier.padding(top = 20.dp, bottom = 8.dp))
        AppearanceSegments(appearanceMode, onAppearanceChange, Modifier.padding(horizontal = DriverEdge))

        DriverListLabel("Help", Modifier.padding(top = 24.dp))
        DriverRows(inset = DriverEdge) {
            if (updateAvailable) DriverListRow(AppUpdateWords.AVAILABLE, Res.drawable.lucide_refresh_cw, meta = "A new version of Effy Driver is ready", onClick = onUpdate)
            if (phone != null) hubDeskPhone?.let { DriverListRow("Call the hub desk", Res.drawable.lucide_warehouse, meta = hub, onClick = { onDial(it) }) }
            DriverListRow("Driver handbook", Res.drawable.lucide_file_text, onClick = { onOpenDocument("driver-handbook") })
            DriverListRow("Help and common questions", Res.drawable.lucide_circle_help, onClick = onOpenHelp)
        }

        // Both stores require the privacy notice inside the app (128: drawn in the app, offline too).
        DriverListLabel("Privacy and terms", Modifier.padding(top = 24.dp))
        DriverRows(inset = DriverEdge) {
            DriverListRow("Driver privacy notice", Res.drawable.lucide_shield, meta = "What Effy holds about you, and why", onClick = { onOpenDocument("driver-privacy") })
            DriverListRow("Your account and data", Res.drawable.lucide_user_round, meta = "Made by Effy, and what's kept when you leave", onClick = onOpenYourData)
            DriverListRow("Driver app terms of use", Res.drawable.lucide_file_text, onClick = { onOpenDocument("driver-terms") })
            DriverListRow("Open-source licences", Res.drawable.lucide_scroll_text, onClick = { onOpenDocument("driver-open-source-licences") })
        }

        Column(Modifier.fillMaxWidth().padding(horizontal = DriverEdge).padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DriverButton(
                // One way on: a shift is ended; with none, the driver signs out.
                SharedPhoneWords.of(if (on) "endShift.button" else "account.signOut"), onClick = { confirmSignOut = true },
                style = if (on) DriverButtonStyle.Primary else DriverButtonStyle.Secondary, icon = Res.drawable.lucide_log_out,
                enabled = !signingOut, loading = signingOut, modifier = Modifier.fillMaxWidth(),
            )
            if (phone != null && on) {
                Text(
                    SharedPhoneWords.of("endShift.hint"), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant,
                    textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
                )
            }
            Text(
                listOfNotNull("Effy Driver", appVersion?.takeIf { it.isNotBlank() }?.let { "Version $it" }).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            )
        }
    }

    if (confirmSignOut && on) {
        EndShiftSheet(
            phone?.phoneName, outstandingWork, packagesInVan, parcelsToReturn, pendingUpdates,
            onConfirm = { confirmSignOut = false; onEndShift() }, onDismiss = { confirmSignOut = false },
        )
    } else if (confirmSignOut) {
        SignOutSheet(
            phone?.phoneName, pendingUpdates,
            onConfirm = { confirmSignOut = false; if (phone != null) phone.leave(false) else onSignOut() }, onDismiss = { confirmSignOut = false },
        )
    }
}

/** One of the few things done often: a glyph in a circle, its name under it. */
@Composable
private fun RowScope.Quick(label: String, icon: DrawableResource, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.94f else 1f, tween(90), label = "press")
    Column(
        Modifier.weight(1f).widthIn(max = 130.dp).clickable(interactionSource = press, indication = null, role = Role.Button, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(
            Modifier.size(64.dp).graphicsLayer { scaleX = scale; scaleY = scale }.clip(CircleShape).background(if (pressed) EffyRoles.primaryMuted else MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) { DriverIcon(icon, size = 26.dp) }
        Text(label, style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.Center)
    }
}

/** Auto / Light / Dark, inline (the canvas has no separate appearance screen). Auto follows the phone. */
@Composable
private fun AppearanceSegments(mode: AppearanceMode, onChange: (AppearanceMode) -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Row(modifier.fillMaxWidth().clip(DriverShape.control).background(scheme.surfaceVariant).padding(3.dp).selectableGroup()) {
        listOf(
            Triple(AppearanceMode.System, "Auto", Res.drawable.lucide_smartphone), Triple(AppearanceMode.Light, "Light", Res.drawable.lucide_sun),
            Triple(AppearanceMode.Dark, "Dark", Res.drawable.lucide_sun_moon),
        ).forEach { (m, label, icon) ->
            val on = m == mode
            val ground by animateColorAsState(if (on) scheme.background else scheme.background.copy(alpha = 0f), tween(160), label = "segment")
            val ink = if (on) scheme.onBackground else scheme.onSurfaceVariant
            Row(
                Modifier.weight(1f).heightIn(min = DriverSize.target - 6.dp).clip(DriverShape.compact).background(ground)
                    .selectable(selected = on, role = Role.RadioButton, onClick = { onChange(m) }).padding(horizontal = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
            ) {
                DriverIcon(icon, size = 18.dp, tint = ink)
                Text(label, style = MaterialTheme.typography.labelLarge.copy(fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium), color = ink, maxLines = 1)
            }
        }
    }
}

/** Signing out, with no shift to end (canvas `SignOut`). */
@Composable
private fun SignOutSheet(phoneName: String?, pendingUpdates: Int, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    DriverSheet(
        title = "Sign out of Effy Driver?", glyph = DriverGlyph.Leave,
        description = if (phoneName != null) SharedPhoneWords.of("endShift.text", "phone" to phoneName) else "You'll stop getting work notifications on this phone.",
        onDismiss = onDismiss,
    ) {
        // An Effy phone sends them first; a personal one would lose them.
        if (pendingUpdates > 0 && phoneName == null) {
            DriverAlert(
                DriverAlertKind.Problem, Res.drawable.lucide_refresh_ccw,
                title = if (pendingUpdates == 1) "1 update hasn't sent yet" else "$pendingUpdates updates haven't sent yet",
                description = "Wait for signal first, or ${if (pendingUpdates == 1) "it" else "they"} will be lost when you sign out.",
            )
        }
        DriverButton(SharedPhoneWords.of("account.signOut"), onClick = onConfirm, style = DriverButtonStyle.Problem, modifier = Modifier.fillMaxWidth())
        DriverButton("Stay signed in", onClick = onDismiss, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
    }
}

/**
 * "End your shift?" - the one way a shift ends, on any phone. On an Effy phone ([phoneName]) it also hands the phone over.
 * It names the work still held, so nobody walks away from a van of parcels unaware. Nothing is lost by it: what is still to be
 * sent is sent first.
 */
@Composable
internal fun EndShiftSheet(
    phoneName: String?,
    outstandingWork: Int?,
    packagesInVan: Int,
    parcelsToReturn: Int?,
    pendingUpdates: Int,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    DriverSheet(
        title = SharedPhoneWords.of("endShift.title"), glyph = DriverGlyph.Leave,
        description = if (phoneName != null) SharedPhoneWords.of("endShift.text", "phone" to phoneName) else SharedPhoneWords.of("endShift.personal"),
        onDismiss = onDismiss,
    ) {
        if (outstandingWork != null && outstandingWork > 0) {
            DriverAlert(
                DriverAlertKind.Muted, Res.drawable.lucide_truck,
                title = "You still have $outstandingWork ${if (outstandingWork == 1) "stop" else "stops"} on your run",
                description = "Dispatch will be told, and may give ${if (outstandingWork == 1) "it" else "them"} to someone else.",
            )
        }
        val held = packagesInVan + (parcelsToReturn ?: 0)
        if (held > 0) {
            DriverAlert(
                DriverAlertKind.Muted, Res.drawable.lucide_package,
                title = if (held == 1) "1 package to check in at the hub" else "$held packages to check in at the hub",
                description = "Check ${if (held == 1) "it" else "them"} in before you finish.",
            )
        }
        if (pendingUpdates > 0) {
            DriverAlert(DriverAlertKind.Muted, Res.drawable.lucide_refresh_ccw, title = SharedPhoneWords.waiting(pendingUpdates), description = SharedPhoneWords.of("endShift.sendsFirst"))
        } else {
            Row(Modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                DriverMovingIcon(DriverGlyph.Check, size = 22.dp, tint = EffyRoles.brand, waitMillis = 450)
                Text(SharedPhoneWords.of("endShift.sent"), style = MaterialTheme.typography.labelLarge, color = EffyRoles.brand)
            }
        }
        DriverButton(SharedPhoneWords.of("endShift.button"), onClick = onConfirm, modifier = Modifier.fillMaxWidth())
        DriverButton(SharedPhoneWords.of("endShift.cancel"), onClick = onDismiss, style = DriverButtonStyle.Ghost, modifier = Modifier.fillMaxWidth())
    }
}

private fun Driver.vehicleLabel(): String? =
    listOfNotNull(vehicle.type, vehicle.plate).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { null }
