package com.effyshopping.customer.mobile.features.auth.presentation

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.delivery.Coverage
import com.effyshopping.customer.mobile.core.delivery.CoverageWords
import com.effyshopping.customer.mobile.core.error.AppError
import com.effyshopping.customer.mobile.core.error.AppException
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.nav.CustomerNavigator
import com.effyshopping.customer.mobile.core.platform.rememberTurnOnNotifications
import com.effyshopping.customer.mobile.core.presentation.EffyChip
import com.effyshopping.customer.mobile.core.presentation.EffyField
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyIconChip
import com.effyshopping.customer.mobile.core.presentation.EffyInlineError
import com.effyshopping.customer.mobile.core.presentation.EffyPhoneField
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.customer.mobile.core.presentation.EffyShape
import com.effyshopping.customer.mobile.core.presentation.EffySuccessTick
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import com.effyshopping.customer.mobile.core.session.SessionManager
import com.effyshopping.customer.mobile.core.session.SessionState
import com.effyshopping.customer.mobile.core.theme.EffyRoles
import com.effyshopping.customer.mobile.features.account.domain.Customer
import com.effyshopping.customer.mobile.features.account.domain.UpdateProfile
import com.effyshopping.customer.mobile.features.addresses.domain.AddAddress
import com.effyshopping.customer.mobile.features.addresses.domain.AddressPhone
import com.effyshopping.customer.mobile.features.addresses.domain.SavedAddress
import com.effyshopping.customer.mobile.features.addresses.presentation.AddressForm
import com.effyshopping.customer.mobile.features.addresses.presentation.LabelChip
import com.effyshopping.customer.mobile.features.addresses.presentation.toDraft
import com.effyshopping.customer.mobile.features.addresses.presentation.validate
import com.effyshopping.customer.mobile.features.avatar.presentation.AvatarPicture
import com.effyshopping.customer.mobile.features.avatar.presentation.ChooseAvatarScreen
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_bell
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.resources.lucide_chevron_right
import com.effyshopping.customer.mobile.resources.lucide_map_pin
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.avatar.AvatarProblem
import com.effyshopping.mobile.kit.avatar.rememberAvatarChoice
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/**
 * A new account's steps, once it is signed in: 1 the name, 2 the avatar, 3 an address with the driver's number, then
 * "You're in". None gates access: the avatar and the address can be skipped, and leaving part-way keeps the account.
 */
data class JoinUiState(
    val saving: Boolean = false,
    val error: String? = null,
    val form: AddressForm = AddressForm(labelChip = LabelChip.HOME),
    val fieldErrors: Map<String, String> = emptyMap(),
    /** What step 3 saved, for "You're in" to show with who delivers there. */
    val savedAddress: SavedAddress? = null,
)

class JoinViewModel(
    private val updateProfile: UpdateProfile,
    private val addAddress: AddAddress,
    private val session: SessionManager,
    private val navigator: CustomerNavigator,
) : ViewModel() {
    private val _state = MutableStateFlow(JoinUiState())
    val state = _state.asStateFlow()

    /** Step 1 opening: nothing a previous journey left (an address it saved) is this one's. */
    fun begin() { _state.value = JoinUiState() }

    fun clearError() { _state.value = _state.value.copy(error = null) }

    fun saveName(given: String, family: String, returnTo: CustomerNavKey?) {
        if (given.isBlank() || family.isBlank()) return
        save {
            // `phone = ""` clears, which is right: a brand-new account has none, and the driver's number is the address's.
            session.setAuthenticated(updateProfile(given.trim(), family.trim(), ""))
            navigator.push(CustomerNavKey.JoinAvatar(returnTo))
        }
    }

    fun onFormChange(form: AddressForm) {
        _state.value = _state.value.copy(form = form, fieldErrors = emptyMap(), error = null)
    }

    /** The address goes to the shopper by the name step 1 saved; the form's other rules are the address book's. */
    fun saveAddress(recipient: String, returnTo: CustomerNavKey?) {
        val form = _state.value.form.copy(recipientName = recipient)
        val errors = form.validate()
        if (errors.isNotEmpty()) {
            _state.value = _state.value.copy(fieldErrors = errors, error = errors["recipientName"])
            return
        }
        save {
            val saved = addAddress(form.toDraft())
            _state.value = _state.value.copy(savedAddress = saved)
            navigator.push(CustomerNavKey.JoinDone(returnTo))
        }
    }

    fun skipAddress(returnTo: CustomerNavKey?) = navigator.push(CustomerNavKey.JoinDone(returnTo))

    fun finish(returnTo: CustomerNavKey?) {
        navigator.endSignIn(returnTo, landOnHome = true)
        _state.value = JoinUiState()
    }

    private fun save(block: suspend () -> Unit) {
        if (_state.value.saving) return
        _state.value = _state.value.copy(saving = true, error = null)
        viewModelScope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: AppException) {
                _state.value = _state.value.copy(error = when (val error = e.error) {
                    is AppError.Validation -> error.message
                    AppError.Network -> "No connection, so it wasn’t saved. Try again."
                    else -> "That didn’t save. Try again."
                })
            } catch (_: Throwable) {
                _state.value = _state.value.copy(error = "That didn’t save. Try again.")
            } finally {
                _state.value = _state.value.copy(saving = false)
            }
        }
    }
}

@Composable
fun JoinRoutes(container: AppContainer, route: CustomerNavKey) {
    val vm = viewModel { JoinViewModel(container.updateProfile, container.addSavedAddress, container.session, container.navigator) }
    val session by container.session.state.collectAsState()
    val customer = (session as? SessionState.Authenticated)?.customer
    when (route) {
        is CustomerNavKey.JoinName -> NameStep(vm, route.returnTo, customer)
        is CustomerNavKey.JoinAvatar -> AvatarStep(container, route.returnTo, customer)
        is CustomerNavKey.JoinAddress -> AddressStep(vm, route.returnTo, customer)
        is CustomerNavKey.JoinDone -> DoneStep(container, vm, route.returnTo, customer)
        else -> {}
    }
}

/** Step 1. No Back: the account exists, and there is no sign-in left to go back to. */
@Composable
private fun NameStep(vm: JoinViewModel, returnTo: CustomerNavKey?, customer: Customer?) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.begin() }
    var given by rememberSaveable { mutableStateOf(customer?.name?.given.orEmpty()) }
    var family by rememberSaveable { mutableStateOf(customer?.name?.family.orEmpty()) }
    val ready = given.isNotBlank() && family.isNotBlank()
    AuthPage(
        title = "What’s your name?",
        subtitle = AnnotatedString("We say hello with your first name. Your full name goes on your deliveries."),
        step = 1,
        back = false,
        hero = { NameGreeting(given.trim()) },
        error = state.error,
        bottomBar = {
            EffyPrimaryButton(
                "Continue",
                onClick = { vm.saveName(given, family, returnTo) },
                enabled = ready && !state.saving,
                loading = state.saving,
            )
        },
    ) {
        EffyField(
            "First name",
            given,
            { given = it; vm.clearError() },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
        )
        EffyField(
            "Last name",
            family,
            { family = it; vm.clearError() },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { if (ready) vm.saveName(given, family, returnTo) }),
        )
        Text(
            "You can change your name any time in Account.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** The shopping bag (a new account's avatar until they choose) waves once and says hello by the first name as it is typed. */
@Composable
private fun NameGreeting(first: String) {
    val full = effyMotionFull()
    val wave = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        if (full) {
            delay(300)
            repeat(2) {
                wave.animateTo(-10f, tween(140))
                wave.animateTo(10f, tween(220))
            }
            wave.animateTo(0f, tween(160))
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
        Box(
            Modifier.size(72.dp).clip(CircleShape).background(EffyRoles.primaryMuted),
            contentAlignment = Alignment.Center,
        ) {
            AvatarPicture(null, 64.dp, Modifier.graphicsLayer { rotationZ = wave.value; transformOrigin = TransformOrigin(0.5f, 0.9f) })
        }
        Box(Modifier.clip(EffyShape.card).background(EffySurface.tint).padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md)) {
            AnimatedContent(
                targetState = if (first.isEmpty()) "Hi there!" else "Hi, $first!",
                transitionSpec = { fadeIn(tween(150)) togetherWith fadeOut(tween(150)) },
                label = "greeting",
            ) { words -> Text(words, style = MaterialTheme.typography.titleMedium) }
        }
    }
}

/** Step 2: Account's avatar crowd, under the step bar. Saved, it moves on; Skip keeps the shopping bag for now. */
@Composable
private fun AvatarStep(container: AppContainer, returnTo: CustomerNavKey?, customer: Customer?) {
    val choice = rememberAvatarChoice(
        key = "join-avatar",
        save = { id -> container.session.setAuthenticated(container.chooseAvatar(id)) },
        problemOf = { e -> if (e is AppException && e.error == AppError.Network) AvatarProblem.OFFLINE else AvatarProblem.FAILED },
    )
    val state by choice.state.collectAsState()
    LaunchedEffect(state.saved) { if (state.saved) container.navigator.push(CustomerNavKey.JoinAddress(returnTo)) }
    ChooseAvatarScreen(
        current = customer?.avatar,
        state = state,
        onChoose = choice::choose,
        onMoved = choice::clearProblem,
        subtitle = "Drag to see them all.",
        top = { AuthPageTop(step = 2, onSkip = { container.navigator.push(CustomerNavKey.JoinAddress(returnTo)) }) },
    )
}

/** Step 3: where to deliver, and the number a driver calls. Skip leaves it for checkout. */
@Composable
private fun AddressStep(vm: JoinViewModel, returnTo: CustomerNavKey?, customer: Customer?) {
    val state by vm.state.collectAsState()
    val form = state.form
    val errors = state.fieldErrors
    val update = vm::onFormChange
    AuthPage(
        title = "Where should we deliver?",
        subtitle = AnnotatedString("Your address, and a number your driver can call."),
        step = 3,
        onSkip = { vm.skipAddress(returnTo) },
        error = state.error,
        bottomBar = {
            EffyPrimaryButton(
                "Save address",
                onClick = { vm.saveAddress(customer?.name?.display.orEmpty(), returnTo) },
                enabled = !state.saving,
                loading = state.saving,
            )
        },
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            EffyChip("Home", selected = form.labelChip == LabelChip.HOME, onClick = { update(form.copy(labelChip = LabelChip.HOME)) })
            EffyChip("Work", selected = form.labelChip == LabelChip.WORK, onClick = { update(form.copy(labelChip = LabelChip.WORK)) })
            EffyChip("Other", selected = form.labelChip == LabelChip.OTHER, onClick = { update(form.copy(labelChip = LabelChip.OTHER)) })
        }
        if (form.labelChip == LabelChip.OTHER) {
            EffyField("Label", form.otherLabel, { update(form.copy(otherLabel = it)) }, placeholder = "Mum’s place")
        }
        Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.s)) {
            EffyPhoneField(AddressPhone.LABEL, form.phone, { update(form.copy(phone = it)) }, error = errors["phone"])
            if (errors["phone"] == null) {
                Text(AddressPhone.HINT, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        EffyField(
            "Street address",
            form.line1,
            { update(form.copy(line1 = it)) },
            error = errors["line1"],
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        EffyField(
            "Apartment, unit or floor (optional)",
            form.line2,
            { update(form.copy(line2 = it)) },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
            EffyField(
                "Suburb",
                form.city,
                { update(form.copy(city = it)) },
                modifier = Modifier.weight(1f),
                error = errors["city"],
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            )
            EffyField(
                "Postcode",
                form.postalCode,
                { update(form.copy(postalCode = it.filter(Char::isDigit).take(4))) },
                modifier = Modifier.width(120.dp),
                error = errors["postalCode"],
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            )
        }
        EffyField(
            "State / region (optional)",
            form.region,
            { update(form.copy(region = it)) },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters),
        )
    }
}

/** "You're in": confetti over the avatar and its tick, a welcome by name, and the next two things: the address and notifications. */
@Composable
private fun DoneStep(container: AppContainer, vm: JoinViewModel, returnTo: CustomerNavKey?, customer: Customer?) {
    val state by vm.state.collectAsState()
    val first = customer?.name?.given?.trim().orEmpty()
    Column(Modifier.fillMaxSize().background(EffySurface.page)) {
        Box(Modifier.weight(1f).fillMaxWidth()) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = EffySpacing.xxl),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Spacer(Modifier.height(EffySpacing.xxxl))
                AvatarWithTick(customer?.avatar)
                Spacer(Modifier.height(EffySpacing.xxl))
                Text(
                    if (first.isEmpty()) "You’re in." else "You’re in, $first.",
                    style = MaterialTheme.typography.headlineLarge,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.semantics { heading() },
                )
                Spacer(Modifier.height(EffySpacing.s))
                Text(
                    "Your account is ready, and anything in your cart came with you.",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(EffySpacing.huge))
                Column(Modifier.fillMaxWidth()) {
                    val saved = state.savedAddress
                    if (saved != null) {
                        SavedAddressRow(saved)
                    } else {
                        NextRow(
                            icon = Res.drawable.lucide_map_pin,
                            title = "Add a delivery address",
                            body = "See delivery times and fees for your street.",
                            onClick = { container.navigator.push(CustomerNavKey.AddressBook) },
                        )
                    }
                    EffyHairline(inset = false)
                    NotificationsRow(container)
                }
                Spacer(Modifier.height(EffySpacing.xxl))
            }
            Confetti(Modifier.fillMaxSize())
        }
        EffyPinnedBar {
            EffyPrimaryButton(
                if (returnTo == CustomerNavKey.Checkout) "Back to checkout" else "Start shopping",
                onClick = { vm.finish(returnTo) },
            )
        }
    }
}

/** One next step: an icon, what it is, why, and a chevron (or a tick once it is done). */
@Composable
private fun NextRow(
    icon: DrawableResource,
    title: String,
    body: String,
    onClick: (() -> Unit)?,
    done: Boolean = false,
    extra: (@Composable () -> Unit)? = null,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(vertical = EffySpacing.lg),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.lg),
    ) {
        EffyIconChip(icon, size = 44.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(EffySpacing.xs)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(body, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            extra?.invoke()
        }
        when {
            done -> Icon(painterResource(Res.drawable.lucide_check), contentDescription = null, tint = EffyRoles.brand, modifier = Modifier.size(20.dp))
            onClick != null -> Icon(painterResource(Res.drawable.lucide_chevron_right), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
        }
    }
}

/** "Turn on notifications": the phone's own question on tap; if it was already refused, the app's settings instead. */
@Composable
private fun NotificationsRow(container: AppContainer) {
    val scope = rememberCoroutineScope()
    val settings = rememberTurnOnNotifications()
    var on by rememberSaveable { mutableStateOf(false) }
    if (on) {
        NextRow(Res.drawable.lucide_bell, "Notifications are on", "We’ll tell you when your order is on its way.", onClick = null, done = true)
    } else {
        NextRow(
            Res.drawable.lucide_bell,
            "Turn on notifications",
            "Hear when your order is on its way.",
            onClick = {
                scope.launch {
                    on = container.pushTokenProvider.requestPermission()
                    if (!on) settings?.invoke()
                }
            },
        )
    }
}

/** A short burst of confetti in Effy's blue and green, falling once from behind the avatar. Nothing under reduced motion. */
@Composable
private fun Confetti(modifier: Modifier = Modifier) {
    if (!effyMotionFull()) return
    val pieces = remember { List(CONFETTI_PIECES) { ConfettiPiece(Random(it * 7919)) } }
    val time = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        delay(250)
        time.animateTo(1f, tween(CONFETTI_MILLIS, easing = LinearEasing))
    }
    val colours = listOf(MaterialTheme.colorScheme.primary, EffyRoles.brandFill, EffyRoles.primaryMuted, EffyRoles.brand)
    Canvas(modifier.clearAndSetSemantics {}) {
        val t = time.value
        if (t <= 0f || t >= 1f) return@Canvas
        val origin = Offset(size.width / 2f, (EffySpacing.xxxl + AVATAR_SIZE / 2).toPx())
        val seconds = t * CONFETTI_MILLIS / 1000f
        pieces.forEach { p ->
            val x = origin.x + p.vx.dp.toPx() * seconds
            val y = origin.y + (p.vy * seconds + 0.5f * GRAVITY * seconds * seconds).dp.toPx()
            val fade = if (t > 0.7f) (1f - t) / 0.3f else 1f
            rotate(p.spin * seconds, Offset(x, y)) {
                drawRect(
                    colours[p.colour % colours.size].copy(alpha = fade),
                    topLeft = Offset(x - p.w.dp.toPx() / 2, y - p.h.dp.toPx() / 2),
                    size = Size(p.w.dp.toPx(), p.h.dp.toPx()),
                )
            }
        }
    }
}

/** One piece: its push (dp per second), its spin (degrees per second), its size and colour. */
private class ConfettiPiece(random: Random) {
    private val angle = (-PI / 2 + (random.nextFloat() - 0.5f) * 2.4f)
    private val speed = 260f + random.nextFloat() * 320f
    val vx = (cos(angle) * speed).toFloat()
    val vy = (sin(angle) * speed).toFloat()
    val spin = (random.nextFloat() - 0.5f) * 720f
    val w = 5f + random.nextFloat() * 5f
    val h = 8f + random.nextFloat() * 6f
    val colour = random.nextInt(4)
}

private const val CONFETTI_PIECES = 48
private const val CONFETTI_MILLIS = 2_200
/** dp per second squared. */
private const val GRAVITY = 900f
private val AVATAR_SIZE = 152.dp

/** The new address, and who delivers there as the server just worked it out (the refusal in its one sentence). */
@Composable
private fun SavedAddressRow(address: SavedAddress) {
    NextRow(
        icon = Res.drawable.lucide_map_pin,
        title = "Delivery address saved",
        body = listOfNotNull(address.label, "${address.line1}, ${address.city} ${address.postalCode}").joinToString(" · "),
        onClick = null,
        extra = {
            CoverageWords.describe(address.coverage)?.let { words ->
                when (address.coverage) {
                    Coverage.None -> EffyInlineError(words)
                    Coverage.Effy -> Text(words, style = MaterialTheme.typography.labelMedium, color = EffyRoles.brand)
                    else -> Text(words, style = MaterialTheme.typography.labelMedium)
                }
            }
        },
    )
}

/** The avatar large on its tint, the success tick drawing itself at its corner on a ring of the page's ground. */
@Composable
private fun AvatarWithTick(avatar: String?) {
    Box(Modifier.size(AVATAR_SIZE)) {
        Box(Modifier.fillMaxSize().clip(CircleShape).background(EffyRoles.primaryMuted), contentAlignment = Alignment.Center) {
            AvatarPicture(avatar, 136.dp)
        }
        Box(
            Modifier.align(Alignment.BottomEnd).padding(end = EffySpacing.xs, bottom = EffySpacing.xs)
                .clip(CircleShape).background(EffySurface.page).padding(EffySpacing.xs),
        ) {
            EffySuccessTick(size = 40.dp)
        }
    }
}
