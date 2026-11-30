package com.effyshopping.driver.mobile.features.account

import com.effyshopping.driver.mobile.core.presentation.LocalBarRoom
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import com.effyshopping.driver.mobile.core.presentation.DriverMessage
import com.effyshopping.driver.mobile.core.presentation.DriverSaid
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
import com.effyshopping.driver.mobile.resources.lucide_circle_check
import com.effyshopping.driver.mobile.resources.lucide_circle_help
import com.effyshopping.driver.mobile.resources.lucide_file_text
import com.effyshopping.driver.mobile.resources.lucide_info
import com.effyshopping.driver.mobile.resources.lucide_key_round
import com.effyshopping.driver.mobile.resources.lucide_lock
import com.effyshopping.driver.mobile.resources.lucide_log_out
import com.effyshopping.driver.mobile.resources.lucide_map_pin
import com.effyshopping.driver.mobile.resources.lucide_package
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
    onGoOnDuty: () -> Unit = {},
) {
    var confirmSignOut by remember { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme
    val on = driver.dutyStatus == DutyStatus.ON_DUTY
    Column(Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(top = 12.dp, bottom = 16.dp + LocalBarRoom.current)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = DriverEdge), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            val ring by animateColorAsState(if (on) EffyRoles.brandFill else scheme.outlineVariant, tween(320), label = "ring")
            Box(Modifier.size(102.dp).border(3.dp, ring, CircleShape).padding(7.dp).clip(CircleShape).background(EffyRoles.primaryMuted), contentAlignment = Alignment.Center) {
                Text(driver.initials(), fontSize = 32.sp, fontWeight = FontWeight.SemiBold, color = EffyRoles.link)
            }
            Text(
                driver.display, fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.5).sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 10.dp).semantics { heading() },
            )
            Text(driver.workEmail, style = MaterialTheme.typography.bodyLarge, color = scheme.onSurfaceVariant, textAlign = TextAlign.Center)
            Row(
                Modifier.padding(top = 10.dp).heightIn(min = 44.dp).clip(CircleShape).background(if (on) EffyRoles.brandMuted else scheme.surfaceVariant)
                    .clickable(role = Role.Button, onClickLabel = "Change it on Today", onClick = onOpenDuty).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                val ink = if (on) EffyRoles.brand else scheme.onSurfaceVariant
                Box(Modifier.size(9.dp).clip(CircleShape).background(ink))
                Text(if (on) "On duty" else "Off duty", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = ink)
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 22.dp, bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
            if (phone != null) {
                Quick(SharedPhoneWords.of("account.lock"), Res.drawable.lucide_lock, phone.lock)
                Quick(SharedPhoneWords.of("account.changePin"), Res.drawable.lucide_key_round, phone.changePin)
            }
            if (phone == null && !on) Quick("Go on duty", Res.drawable.lucide_power, onGoOnDuty)
            dispatchPhone?.let { Quick("Call dispatch", Res.drawable.lucide_phone) { onDial(it) } }
            if (phone == null) hubDeskPhone?.let { Quick("Call hub desk", Res.drawable.lucide_warehouse) { onDial(it) } }
        }

        // A field the record does not have is left out, never filled with a stand-in.
        val hub = driver.hub?.takeIf { it.isNotBlank() }
        val vehicle = driver.vehicleLabel()
        if (hub != null || vehicle != null) {
            DriverListLabel("Your work", Modifier.padding(top = 18.dp))
            hub?.let { DriverListRow(it, Res.drawable.lucide_map_pin, meta = driver.hubAddress) }
            vehicle?.let { DriverListRow(it, Res.drawable.lucide_truck, meta = "Wrong hub or vehicle? Ask dispatch to change it.") }
        }

        DriverListLabel("This phone", Modifier.padding(top = 18.dp))
        phone?.let { DriverListRow(SharedPhoneWords.of("account.phone"), Res.drawable.lucide_smartphone, meta = SharedPhoneWords.of("account.lockHint"), value = it.phoneName) }
        val turnOn = rememberTurnOnNotifications()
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
        DriverListLabel("Appearance", Modifier.padding(top = 18.dp, bottom = 6.dp))
        AppearanceSegments(appearanceMode, onAppearanceChange, Modifier.padding(horizontal = DriverEdge))

        DriverListLabel("Help", Modifier.padding(top = 24.dp))
        if (updateAvailable) DriverListRow(AppUpdateWords.AVAILABLE, Res.drawable.lucide_refresh_cw, meta = "A new version of Effy Driver is ready", onClick = onUpdate)
        if (phone != null) hubDeskPhone?.let { DriverListRow("Call the hub desk", Res.drawable.lucide_warehouse, meta = hub, onClick = { onDial(it) }) }
        handbookUrl?.let { DriverListRow("Driver handbook", Res.drawable.lucide_file_text, meta = "Opens in your browser", onClick = { onOpenLink(it) }) }
        DriverListRow("Help and common questions", Res.drawable.lucide_circle_help, onClick = onOpenHelp)

        Column(Modifier.fillMaxWidth().padding(horizontal = DriverEdge).padding(top = 22.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            DriverButton(
                if (phone != null) SharedPhoneWords.of("endShift.button") else "Sign out", onClick = { confirmSignOut = true },
                style = if (phone != null) DriverButtonStyle.Primary else DriverButtonStyle.Secondary, icon = Res.drawable.lucide_log_out,
                enabled = !signingOut, loading = signingOut, modifier = Modifier.fillMaxWidth(),
            )
            if (phone != null) {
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

/** One of the few things done often: a glyph in a circle, its name under it. */
@Composable
private fun RowScope.Quick(label: String, icon: DrawableResource, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.94f else 1f, tween(90), label = "press")
    Column(
        Modifier.weight(1f).widthIn(max = 130.dp).clickable(interactionSource = press, indication = null, role = Role.Button, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Box(
            Modifier.size(64.dp).graphicsLayer { scaleX = scale; scaleY = scale }.clip(CircleShape).background(if (pressed) EffyRoles.primaryMuted else MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) { DriverIcon(icon, size = 26.dp) }
        Text(label, fontSize = 15.sp, lineHeight = 19.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
    }
}

/** Auto / Light / Dark, inline (the canvas has no separate appearance screen). Auto follows the phone. */
@Composable
private fun AppearanceSegments(mode: AppearanceMode, onChange: (AppearanceMode) -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Row(modifier.fillMaxWidth().clip(EffyStorefrontShape.banner).background(scheme.surfaceVariant).padding(4.dp).selectableGroup(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        listOf(
            Triple(AppearanceMode.System, "Auto", Res.drawable.lucide_smartphone), Triple(AppearanceMode.Light, "Light", Res.drawable.lucide_sun),
            Triple(AppearanceMode.Dark, "Dark", Res.drawable.lucide_sun_moon),
        ).forEach { (m, label, icon) ->
            val on = m == mode
            val ground by animateColorAsState(if (on) scheme.background else scheme.background.copy(alpha = 0f), tween(160), label = "segment")
            val ink = if (on) scheme.onBackground else scheme.onSurfaceVariant
            Row(
                Modifier.weight(1f).heightIn(min = DriverSize.target).clip(EffyStorefrontShape.card).background(ground)
                    .selectable(selected = on, role = Role.RadioButton, onClick = { onChange(m) }).padding(horizontal = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
            ) {
                DriverIcon(icon, size = 17.dp, tint = ink)
                Text(label, fontSize = 15.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = ink, maxLines = 1)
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
internal fun EndShiftSheet(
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
                Modifier.fillMaxWidth().heightIn(min = 56.dp).toggleable(value = offDuty, role = Role.Switch, onValueChange = { offDuty = it }),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                DriverIcon(Res.drawable.lucide_power, size = 22.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(SharedPhoneWords.of("endShift.offDuty"), fontSize = 17.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                Switch(offDuty, onCheckedChange = null, colors = SwitchDefaults.colors(checkedTrackColor = EffyRoles.brandFill, checkedThumbColor = EffyRoles.brandForeground))
            }
        }
        if (pendingUpdates > 0) {
            DriverMessage(DriverSaid(SharedPhoneWords.waiting(pendingUpdates), icon = Res.drawable.lucide_refresh_ccw, problem = false), centred = false)
        } else {
            Row(Modifier.padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                DriverIcon(Res.drawable.lucide_circle_check, size = 20.dp, tint = EffyRoles.brand)
                Text(SharedPhoneWords.of("endShift.sent"), fontSize = 15.sp, fontWeight = FontWeight.Medium, color = EffyRoles.brand)
            }
        }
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
