package com.effyshopping.customer.mobile.app

import com.effyshopping.customer.mobile.core.auth.AuthDriver
import com.effyshopping.customer.mobile.core.config.AppConfig
import com.effyshopping.mobile.kit.live.KtorLiveTransport
import com.effyshopping.mobile.kit.live.LiveClient
import com.effyshopping.mobile.kit.live.fetchLiveDescriptor
import com.effyshopping.customer.mobile.core.http.createHttpClient
import com.effyshopping.customer.mobile.core.http.liveEngine
import com.effyshopping.customer.mobile.core.observability.AnalyticsDriver
import com.effyshopping.customer.mobile.core.observability.ConsentState
import com.effyshopping.customer.mobile.core.observability.ConsentStore
import com.effyshopping.customer.mobile.core.observability.CrashReporter
import com.effyshopping.customer.mobile.core.observability.NoOpAnalyticsDriver
import com.effyshopping.customer.mobile.core.observability.NoOpCrashReporter
import com.effyshopping.customer.mobile.core.platform.platformTag
import com.effyshopping.customer.mobile.core.push.DeviceRepository
import com.effyshopping.customer.mobile.core.push.HttpDeviceRepository
import com.effyshopping.customer.mobile.core.push.NoOpPushTokenProvider
import com.effyshopping.customer.mobile.core.push.PushTokenProvider
import kotlinx.coroutines.launch
import com.effyshopping.customer.mobile.core.nav.CustomerNavigator
import com.effyshopping.customer.mobile.features.cart.data.HttpCartRepository
import com.effyshopping.customer.mobile.features.saved.data.HttpSavedRepository
import com.effyshopping.customer.mobile.features.feedback.data.HttpFeedbackRepository
import com.effyshopping.customer.mobile.features.feedback.domain.FeedbackRepository
import com.effyshopping.customer.mobile.features.feedback.domain.SubmitFeedback
import com.effyshopping.customer.mobile.features.feedback.presentation.FeedbackViewModel
import com.effyshopping.customer.mobile.core.storage.nowIsoTimestamp
import com.effyshopping.customer.mobile.features.saved.data.SavedLocalStore
import com.effyshopping.customer.mobile.features.saved.domain.GuestPersistence
import com.effyshopping.customer.mobile.features.saved.domain.AddAllSavedToCart
import com.effyshopping.customer.mobile.features.saved.domain.MergeSavedOnSignIn
import com.effyshopping.customer.mobile.features.saved.domain.SavedGuestEntry
import com.effyshopping.customer.mobile.features.saved.domain.ListSaved
import com.effyshopping.customer.mobile.features.saved.domain.LoadSavedMembership
import com.effyshopping.customer.mobile.features.saved.domain.AddToList
import com.effyshopping.customer.mobile.features.saved.domain.CreateList
import com.effyshopping.customer.mobile.features.saved.domain.DeleteList
import com.effyshopping.customer.mobile.features.saved.domain.LoadLists
import com.effyshopping.customer.mobile.features.saved.domain.RemoveFromList
import com.effyshopping.customer.mobile.features.saved.domain.RenameList
import com.effyshopping.customer.mobile.features.saved.domain.SavedRepository
import com.effyshopping.customer.mobile.features.saved.domain.SavedStore
import com.effyshopping.customer.mobile.features.saved.domain.ToggleSaved
import com.effyshopping.customer.mobile.features.checkout.data.HttpCheckoutRepository
import com.effyshopping.customer.mobile.features.checkout.data.HttpCancelOrderRepository
import com.effyshopping.customer.mobile.features.checkout.data.HttpRefundRequestRepository
import com.effyshopping.customer.mobile.features.checkout.data.HttpReceiptResendRepository
import com.effyshopping.customer.mobile.features.checkout.domain.GetReceipt
import com.effyshopping.customer.mobile.features.checkout.domain.CancelOrder
import com.effyshopping.customer.mobile.features.checkout.domain.RequestRefund
import com.effyshopping.customer.mobile.features.checkout.domain.ResendReceipt
import com.effyshopping.customer.mobile.features.checkout.domain.ListOrders
import com.effyshopping.customer.mobile.features.checkout.domain.CheckoutIntent
import com.effyshopping.customer.mobile.features.checkout.domain.ConfirmOrder
import com.effyshopping.customer.mobile.features.checkout.domain.CreateIntent
import com.effyshopping.customer.mobile.features.payment.domain.PaymentHandoff
import com.effyshopping.customer.mobile.features.payment.presentation.PaymentViewModel
import com.effyshopping.customer.mobile.features.checkout.domain.QuoteDelivery
import com.effyshopping.customer.mobile.core.session.SessionManager
import com.effyshopping.customer.mobile.core.session.SessionState
import com.effyshopping.customer.mobile.core.storage.devicePreferences
import com.effyshopping.customer.mobile.features.account.data.HttpCustomerRepository
import com.effyshopping.customer.mobile.features.account.domain.CustomerRepository
import com.effyshopping.customer.mobile.features.account.domain.GetCustomer
import com.effyshopping.customer.mobile.features.account.domain.RequestPasswordChallenge
import com.effyshopping.customer.mobile.features.account.domain.SetPassword
import com.effyshopping.customer.mobile.features.account.domain.SignOutEverywhere
import com.effyshopping.customer.mobile.features.account.domain.CloseAccount
import com.effyshopping.customer.mobile.features.account.domain.PreviewAccountClosure
import com.effyshopping.customer.mobile.features.account.domain.RequestClosureCode
import com.effyshopping.customer.mobile.features.account.domain.RestoreAccount
import com.effyshopping.customer.mobile.features.account.domain.UpdateProfile
import com.effyshopping.customer.mobile.features.account.domain.ChooseAvatar
import com.effyshopping.customer.mobile.features.account.data.HttpClosureRepository
import com.effyshopping.customer.mobile.features.addresses.data.HttpAddressRepository
import com.effyshopping.customer.mobile.features.addresses.domain.SaveAddressInstructions
import com.effyshopping.customer.mobile.features.addresses.domain.AddAddress
import com.effyshopping.customer.mobile.features.addresses.domain.AddressRepository
import com.effyshopping.customer.mobile.features.addresses.domain.DeleteAddress
import com.effyshopping.customer.mobile.features.addresses.domain.ListAddresses as ListSavedAddresses
import com.effyshopping.customer.mobile.features.paymentmethods.data.HttpPaymentMethodsRepository
import com.effyshopping.customer.mobile.features.points.data.HttpPointsRepository
import com.effyshopping.customer.mobile.features.points.domain.GetOlderPoints
import com.effyshopping.customer.mobile.features.points.domain.GetPoints
import com.effyshopping.customer.mobile.features.paymentmethods.domain.ListPaymentMethods
import com.effyshopping.customer.mobile.features.paymentmethods.domain.RemovePaymentMethod
import com.effyshopping.customer.mobile.features.addresses.domain.SetDefault
import com.effyshopping.customer.mobile.features.addresses.domain.UpdateAddress
import com.effyshopping.customer.mobile.features.catalog.data.HttpCatalogRepository
import com.effyshopping.customer.mobile.features.catalog.domain.CatalogRepository
import com.effyshopping.customer.mobile.features.catalog.domain.GetCategories
import com.effyshopping.customer.mobile.features.catalog.domain.GetFacets
import com.effyshopping.customer.mobile.features.catalog.domain.GetSuggestions
import com.effyshopping.customer.mobile.features.catalog.domain.GetHome
import com.effyshopping.customer.mobile.features.catalog.domain.GetProductDetail
import com.effyshopping.customer.mobile.features.catalog.domain.GetPromotion
import com.effyshopping.customer.mobile.features.catalog.domain.SearchProducts
import com.effyshopping.customer.mobile.features.cart.data.CartLocalStore
import com.effyshopping.customer.mobile.features.cart.domain.AddToCart
import com.effyshopping.customer.mobile.features.cart.domain.ApplyPromoCode
import com.effyshopping.customer.mobile.features.cart.domain.RemovePromoCode
import com.effyshopping.customer.mobile.features.cart.domain.CartRepository
import com.effyshopping.customer.mobile.features.cart.domain.ClearCart
import com.effyshopping.customer.mobile.features.cart.domain.DeleteSaved
import com.effyshopping.customer.mobile.features.cart.domain.ReorderPastOrder
import com.effyshopping.customer.mobile.features.cart.domain.RestoreSaved
import com.effyshopping.customer.mobile.features.cart.domain.SetAside
import com.effyshopping.customer.mobile.features.cart.domain.MergeCartOnSignIn
import com.effyshopping.customer.mobile.features.cart.domain.RemoveFromCart
import com.effyshopping.customer.mobile.features.cart.domain.SetCartQuantity
import com.effyshopping.customer.mobile.features.cart.domain.SyncCart
import com.effyshopping.customer.mobile.features.cart.domain.CartStore
import com.effyshopping.customer.mobile.features.cart.domain.CartSyncCoordinator
import com.effyshopping.customer.mobile.features.auth.domain.ConfirmOtp
import com.effyshopping.customer.mobile.features.auth.domain.ResendSignInCode
import com.effyshopping.customer.mobile.features.auth.domain.ResendSignUpCode
import com.effyshopping.customer.mobile.features.auth.domain.ConfirmPasswordReset
import com.effyshopping.customer.mobile.features.auth.domain.ConfirmSignUp
import com.effyshopping.customer.mobile.features.auth.domain.ContinueWithEmail
import com.effyshopping.customer.mobile.features.auth.domain.SignInWithPassword
import com.effyshopping.customer.mobile.features.auth.domain.SignInWithProvider
import com.effyshopping.customer.mobile.features.auth.domain.StartPasswordReset
import kotlinx.coroutines.CoroutineScope
import com.effyshopping.customer.mobile.core.http.httpEngine
import com.effyshopping.customer.mobile.core.storage.DevicePreferencesAppUpdateStore
import com.effyshopping.customer.mobile.core.storage.epochMillisNow
import com.effyshopping.mobile.kit.update.AppUpdateGate
import com.effyshopping.mobile.kit.update.AppUpdateRepository
import com.effyshopping.mobile.kit.update.StoreUpdater
import io.ktor.client.HttpClient
import com.effyshopping.customer.mobile.core.observability.AnalyticsEvent
import com.effyshopping.customer.mobile.core.observability.LegalDocumentsRejectedException
import com.effyshopping.customer.mobile.core.storage.DevicePreferencesLegalDocumentsStore
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.mobile.kit.legal.LegalDocumentsRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.map
import com.effyshopping.customer.mobile.core.storage.DevicePreferences
import com.effyshopping.customer.mobile.core.storage.clearGuestData

/**
 * The one hand-wired dependency container (constitution Principle VI - no DI framework). The whole
 * graph is greppable here, read top-to-bottom. The platform's [AuthDriver] is injected in (Amplify
 * Android on Android, a Swift driver on iOS), because it is the one dependency that cannot live in
 * common code.
 *
 * The graph is layered: data (repository) → domain (use cases) → presentation (ViewModels wire to the
 * use cases). The repository is **private** - nothing above the domain layer reaches it directly.
 */
class AppContainer(
    val authDriver: AuthDriver,
    // Observability and push, injected per platform: Android provides Firebase/PostHog; iOS uses no-ops
    // until its bridges land. No-op defaults keep every capability fail-open. (Payment has no driver: the
    // element is an `expect`/`actual` composable, `rememberPaymentElement`.)
    val crashReporter: CrashReporter = NoOpCrashReporter,
    val analyticsDriver: AnalyticsDriver = NoOpAnalyticsDriver,
    val pushTokenProvider: PushTokenProvider = NoOpPushTokenProvider,
    // 121: the platform's way to update - Play In-App Updates on Android (AndroidStoreUpdater, attached by
    // MainActivity), the App Store app on iPhone (IosStoreUpdater).
    val storeUpdater: StoreUpdater,
    private val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
    debugLogging: Boolean = false,
) {
    // data
    // one client: every backend service is behind one gateway, and the path's first segment names
    // the service (storefront/…, commerce/…, customer/…). It carries the two-token protocol, sourced
    // from the driver's current session; a guest sends no auth, which is right for public routes.
    private val edgeClient by lazy {
        createHttpClient(
            AppConfig.edgeApiBaseUrl,
            sessionProvider = { authDriver.currentSession() },
            debug = debugLogging,
            onForbidden = { appScope.launch { session.recheck() } },
        )
    }

    /**
     * The live-update channel: tells the app when this customer's own orders change, so the order list and
     * an open order re-read; independent of push. It says "your orders changed" and nothing else. A guest has
     * no channel. Held only while foregrounded and signed in (`LiveLifecycle` in [App]).
     */
    val live: LiveClient by lazy {
        LiveClient(
            scope = appScope,
            loadDescriptor = { fetchLiveDescriptor(edgeClient, "customer/v1/live") },
            // The ID token - the one this app's API calls are authorized with at the gateway.
            token = { authDriver.currentSession()?.idToken },
            transport = KtorLiveTransport(liveEngine()),
        )
    }
    private val customers: CustomerRepository by lazy { HttpCustomerRepository(edgeClient) }
    private val catalog: CatalogRepository by lazy { HttpCatalogRepository(edgeClient) }
    private val checkoutRepo by lazy { HttpCheckoutRepository(edgeClient) }
    // The address book - customer profile management, on the customer service
    // (`/customer/v1/addresses`, 011 FR-028). A full-CRUD repo, distinct from checkout's slim
    // pick-an-address `AddressRepository`.
    private val addressBookRepo: AddressRepository by lazy { HttpAddressRepository(edgeClient) }

    /** The device store, one instance (the guest landing offers "clear data on this device"). */
    val preferences: DevicePreferences by lazy { devicePreferences() }

    /**
     * 121: the launch gate - is this build still allowed, and is there a newer one? One per process, so turning the
     * phone or recreating the activity never asks again. It reads a public file on the media CDN with its own plain
     * client (no session, no base URL): the check never needs sign-in.
     */
    val appUpdateGate: AppUpdateGate by lazy {
        AppUpdateGate(
            source = AppUpdateRepository(
                client = HttpClient(httpEngine()) { expectSuccess = false },
                url = AppConfig.appUpdatesUrl,
                store = DevicePreferencesAppUpdateStore(preferences),
                now = ::epochMillisNow,
            ),
            updater = storeUpdater,
            build = AppConfig.appBuild,
            now = ::epochMillisNow,
            scope = appScope,
        )
    }

    /**
     * 128: the customer's documents - the copy built into the app, replaced by a newer published set from the media CDN
     * (`make legal-docs`) and held for offline. Public words: its own plain client, never the session's.
     */
    val legalDocuments: LegalDocumentsRepository by lazy {
        LegalDocumentsRepository(
            client = HttpClient(httpEngine()) { expectSuccess = false },
            url = AppConfig.legalDocumentsUrl,
            audience = "customer",
            builtIn = { Res.readBytes("files/legal-documents.json").decodeToString() },
            store = DevicePreferencesLegalDocumentsStore(preferences),
            now = ::epochMillisNow,
            onRejected = { reason ->
                runCatching { analyticsDriver.capture(AnalyticsEvent.LegalDocumentsRejected(reason)) }
                runCatching { crashReporter.logNonFatal(LegalDocumentsRejectedException(reason), mapOf("reason" to reason)) }
            },
        ).also { repo -> appScope.launch { repo.load(); repo.refresh() } }
    }

    /** The shopper's appearance choice (Account → Appearance), remembered on this device. */
    val appearance: kotlinx.coroutines.flow.MutableStateFlow<com.effyshopping.customer.mobile.core.theme.AppearanceMode> by lazy {
        kotlinx.coroutines.flow.MutableStateFlow(
            com.effyshopping.customer.mobile.core.theme.AppearanceMode.fromStorage(
                preferences.getString(com.effyshopping.customer.mobile.core.storage.PreferenceKeys.APPEARANCE_MODE),
            ),
        )
    }

    fun setAppearance(mode: com.effyshopping.customer.mobile.core.theme.AppearanceMode) {
        preferences.putString(com.effyshopping.customer.mobile.core.storage.PreferenceKeys.APPEARANCE_MODE, mode.storageValue)
        appearance.value = mode
    }

    val cart: CartStore by lazy { CartStore(CartLocalStore(preferences), appScope) }

    private val cartRepository: CartRepository by lazy { HttpCartRepository(edgeClient) }
    private val savedHttp: HttpSavedRepository by lazy { HttpSavedRepository(edgeClient) }
    private val savedRepository: SavedRepository get() = savedHttp

    /**
     * Keeps the mirror and the platform in agreement: sends what the shopper does, and re-prices what they
     * come back to. `isSignedIn` is a lambda on purpose - it is read at call time, so a sign-in or sign-out
     * that happens between two taps is respected without anything having to re-wire itself.
     */
    val cartSync: CartSyncCoordinator by lazy {
        CartSyncCoordinator(
            repo = cartRepository,
            store = cart,
            isSignedIn = { session.state.value is SessionState.Authenticated },
            scope = appScope,
        )
    }

    // domain (use cases) - the layer the ViewModels and SessionManager depend on
    val continueWithEmail by lazy { ContinueWithEmail(authDriver) }
    val confirmSignUp by lazy { ConfirmSignUp(authDriver) }
    val signInWithPassword by lazy { SignInWithPassword(authDriver) }
    val signInWithProvider by lazy { SignInWithProvider(authDriver) }
    val confirmOtp by lazy { ConfirmOtp(authDriver) }
    val resendSignInCode by lazy { ResendSignInCode(authDriver) }
    val resendSignUpCode by lazy { ResendSignUpCode(authDriver) }
    val startPasswordReset by lazy { StartPasswordReset(authDriver) }
    val confirmPasswordReset by lazy { ConfirmPasswordReset(customers) }

    // Catalog - the customer storefront reads.
    val getHome by lazy { GetHome(catalog) }
    val getCategories by lazy { GetCategories(catalog) }

    // Recent searches, device-only.
    val recentSearches by lazy { com.effyshopping.customer.mobile.features.catalog.data.DeviceRecentSearchRepository(preferences) }
    val recordSearch by lazy { com.effyshopping.customer.mobile.features.catalog.domain.RecordSearch(recentSearches) }
    val removeRecentSearch by lazy { com.effyshopping.customer.mobile.features.catalog.domain.RemoveRecentSearch(recentSearches) }
    val clearRecentSearches by lazy { com.effyshopping.customer.mobile.features.catalog.domain.ClearRecentSearches(recentSearches) }
    val getProductDetail by lazy { GetProductDetail(catalog) }
    val getPromotion by lazy { GetPromotion(catalog) }
    val searchProducts by lazy { SearchProducts(catalog) }
    val getFacets by lazy { GetFacets(catalog) }
    val getSuggestions by lazy { GetSuggestions(catalog) }
    // Cart. Every mutation is: apply to the mirror, then submit to the coordinator - in that order,
    // so a tap never waits on the network.
    val addToCart by lazy { AddToCart(cart, cartSync) }
    val setCartQuantity by lazy { SetCartQuantity(cart, cartSync) }
    val removeFromCart by lazy { RemoveFromCart(cart, cartSync) }
    val clearCart by lazy { ClearCart(cart, cartSync) }
    private val signedIn: () -> Boolean = { session.state.value is SessionState.Authenticated }
    val setAside by lazy { SetAside(cart, cartRepository, signedIn) }
    val restoreSaved by lazy { RestoreSaved(cart, cartRepository, signedIn) }
    val deleteSaved by lazy { DeleteSaved(cart, cartRepository, signedIn) }
    val reorderPastOrder by lazy { ReorderPastOrder(cart, cartRepository, signedIn) }
    val applyPromoCode by lazy { ApplyPromoCode(cart, cartRepository, signedIn) }
    val removePromoCode by lazy { RemovePromoCode(cart, cartRepository, signedIn) }
    val syncCart by lazy { SyncCart(cartSync) }
    private val mergeCartOnSignIn by lazy { MergeCartOnSignIn(cart, cartRepository) }

    // Saved items: `savedStore` is the one mirror every save control reads, so two hearts for one product
    // agree. Persisted through `preferences`.
    private val savedLocal by lazy { SavedLocalStore(preferences) }
    val savedStore: SavedStore by lazy {
        SavedStore(object : GuestPersistence {
            override fun load(): List<SavedGuestEntry> = savedLocal.load()
            override fun save(items: List<SavedGuestEntry>) = savedLocal.save(items)
            override fun clear() = savedLocal.clear()
        })
    }
    val toggleSaved by lazy {
        ToggleSaved(savedRepository, savedStore, signedIn) { nowIsoTimestamp() }
    }
    private val mergeSavedOnSignIn by lazy { MergeSavedOnSignIn(savedHttp, savedStore) }
    val addAllSavedToCart by lazy { AddAllSavedToCart(savedHttp) }
    val loadSavedMembership by lazy { LoadSavedMembership(savedRepository, savedStore) }
    val listSaved by lazy { ListSaved(savedRepository) }
    // Lists. Removal is per list now: `removeFromList` + `addToList(restoreAddedAt)` replace the
    // heart-shaped RemoveSaved/UndoRemoveSaved the saved screen used, which the platform refuses for
    // a product in a named list.
    val loadLists by lazy { LoadLists(savedHttp) }
    val createList by lazy { CreateList(savedHttp, loadSavedMembership) }
    val renameList by lazy { RenameList(savedHttp) }
    val deleteList by lazy { DeleteList(savedHttp, loadSavedMembership) }
    val addToList by lazy { AddToList(savedHttp, loadSavedMembership) }
    val removeFromList by lazy { RemoveFromList(savedHttp, loadSavedMembership) }

    // Feedback → the cold path (edge-api/customer). The ViewModel reads `signedIn` at submit
    // time to choose the authed vs public route.
    private val feedbackRepository: FeedbackRepository by lazy { HttpFeedbackRepository(edgeClient) }
    val submitFeedback by lazy { SubmitFeedback(feedbackRepository) }
    fun feedbackViewModel(): FeedbackViewModel = FeedbackViewModel(submitFeedback, isSignedIn = signedIn)

    // Checkout: create the intent → Effy's payment screen confirms it → receipt. The address picker reuses
    // the address book's use cases.
    val createIntent by lazy { CreateIntent(checkoutRepo) }
    val confirmOrder by lazy { ConfirmOrder(checkoutRepo) }

    /**
     * The in-memory carrier for an intent awaiting payment.
     *
     * One instance, like the cart mirror: the checkout screen writes it and the payment screen reads
     * it, and two of these would be two shoppers' worth of state disagreeing about one payment.
     */
    val paymentHandoff by lazy { PaymentHandoff() }

    /**
     * The payment screen's ViewModel. A factory, not a `by lazy` singleton - each one is bound to one
     * intent, and reusing an instance across orders would confirm the wrong one.
     *
     * The client carries its own publishable key - not the backend echo on the intent.
     */
    fun paymentViewModel(intent: CheckoutIntent): PaymentViewModel = PaymentViewModel(
        intent = intent,
        confirmOrder = confirmOrder,
        cart = cart,
        handoff = paymentHandoff,
        publishableKey = AppConfig.stripePublishableKey,
        // The payee name wallet sheets show. The same literal the retired PaymentSheet configuration
        // carried on both platforms - one brand, not a per-shop name (hidden fulfilment).
        merchantName = MERCHANT_DISPLAY_NAME,
    )
    val quoteDelivery by lazy { QuoteDelivery(checkoutRepo) } // Delivery quote at checkout
    val getReceipt by lazy { GetReceipt(checkoutRepo) }

    /**
     * Resend a paid order's receipt. Cold path (`edgeClient`): a low-frequency action
     * whose job is to enqueue an email, not a commerce read.
     */
    val resendReceipt: ResendReceipt by lazy { HttpReceiptResendRepository(edgeClient) }

    /** The order's documents (the delivery note). */
    val orderDocuments: com.effyshopping.customer.mobile.features.checkout.domain.OrderDocumentsRepository by lazy {
        com.effyshopping.customer.mobile.features.checkout.data.HttpOrderDocumentsRepository(edgeClient)
    }

    /**
     * Cancel an order. Cancelling moves money (it is a full refund); it lives with
     * checkout on the commerce service.
     */
    val cancelOrder: CancelOrder by lazy { HttpCancelOrderRepository(edgeClient) }

    /**
     * Ask for a refund. It moves no money: it records an ask that a person answers.
     */
    val requestRefund: RequestRefund by lazy { HttpRefundRequestRepository(edgeClient) }
    val listOrders by lazy { ListOrders(checkoutRepo) }

    // Address book - view / add / edit / set-default / delete over the reused CRUD.
    val listSavedAddresses by lazy { ListSavedAddresses(addressBookRepo) }

    // Payment methods, on the commerce service with checkout: listing a card is a
    // provider call, and the provider secret has one custodian.
    private val paymentMethodsRepo by lazy { HttpPaymentMethodsRepository(edgeClient) }
    val listPaymentMethods by lazy { ListPaymentMethods(paymentMethodsRepo) }

    // Effy points. The customer service, like the address book.
    private val pointsRepo by lazy { HttpPointsRepository(edgeClient) }
    val getPoints by lazy { GetPoints(pointsRepo) }
    val getOlderPoints by lazy { GetOlderPoints(pointsRepo) }
    val removePaymentMethod by lazy { RemovePaymentMethod(paymentMethodsRepo) }

    val addSavedAddress by lazy { AddAddress(addressBookRepo) }
    /** Checkout's "save to this address" for delivery instructions. */
    val saveAddressInstructions by lazy { SaveAddressInstructions(addressBookRepo) }
    val updateSavedAddress by lazy { UpdateAddress(addressBookRepo) }
    val setDefaultAddress by lazy { SetDefault(addressBookRepo) }
    val deleteSavedAddress by lazy { DeleteAddress(addressBookRepo) }

    val getCustomer by lazy { GetCustomer(customers) }
    val updateProfile by lazy { UpdateProfile(customers) }
    val chooseAvatar by lazy { ChooseAvatar(customers) }

    // Account closure. Same cold-path client; a separate repository because closure is a
    // different capability from the profile, not a fifth method on it.
    private val closures by lazy { HttpClosureRepository(edgeClient) }
    val previewAccountClosure by lazy { PreviewAccountClosure(closures) }
    val requestClosureCode by lazy { RequestClosureCode(closures) }
    val closeAccount by lazy { CloseAccount(closures) }
    val restoreAccount by lazy { RestoreAccount(closures) }
    val requestPasswordChallenge by lazy { RequestPasswordChallenge(customers) }
    val setPassword by lazy { SetPassword(customers) }
    val signOutEverywhere by lazy { SignOutEverywhere(customers) }

    // app services / presentation wiring
    /**
     * The two cart hooks are what make a cart cross devices.
     *
     * On sign-in the device's lines are merged into the account cart and the result adopted - union with
     * maximum quantity, so nothing is lost from either side and a repeated sign-in changes nothing. Without
     * this hook a shopper signing in on a second phone correctly sees an empty cart, because their device
     * cart was never sent anywhere.
     *
     * On sign-out the mirror resets to an empty guest cart. The account cart is untouched - it is a row in
     * the platform, and signing back in restores it.
     */
    val session: SessionManager by lazy {
        SessionManager(
            authDriver = authDriver,
            getCustomer = getCustomer,
            readClosure = { previewAccountClosure() },
            restoreClosure = { restoreAccount() },
            scope = appScope,
            // Both merges run on sign-in. The saved merge is idempotent, so it is safe on every
            // sign-in including a repeat on a device that already merged.
            onAuthenticated = {
                mergeCartOnSignIn()
                runCatching { mergeSavedOnSignIn() }
                // Associate telemetry with the subject and register this device for push. The
                // record id is a stable, opaque, non-PII identifier (Principle VII). Best-effort:
                // failures must never break sign-in.
                (session.state.value as? SessionState.Authenticated)?.customer?.id?.let { id ->
                    runCatching { analyticsDriver.identify(id) }
                    runCatching { crashReporter.setSubject(id) }
                }
                runCatching { registerDeviceToken() }
            },
            // Sign-out clears everything this device holds for the shopper.
            //
            // The in-memory stores are reset and the persisted keys are removed. The store resets
            // alone write an empty envelope back to preferences, which is functionally clear but
            // leaves the keys behind; the offline cart queue was not covered by either, so a change
            // made just before signing out could still have been drained afterwards - on a shared
            // device, into the next person's session.
            //
            // An account's cart and saved items must not stay readable, or replayable, once its owner
            // has signed out.
            onSignedOut = {
                cart.reset()
                savedStore.reset()
                preferences.clearGuestData()
                // The in-memory copy of recent searches follows the store it mirrors.
                recentSearches.reload()
                // Clear telemetry identity and this device's push token so a shared device does
                // not deliver the previous user's notifications. Best-effort.
                runCatching { analyticsDriver.reset() }
                runCatching { crashReporter.setSubject(null) }
                appScope.launch { runCatching { unregisterDeviceToken() } }
            },
        )
    }

    // observability & push
    private val devices: DeviceRepository by lazy { HttpDeviceRepository(edgeClient) }

    /** The customer's persisted analytics-consent choice. Public audience → consent-gated. */
    val consentStore: ConsentStore by lazy { ConsentStore(preferences) }

    /** The current consent state, for the Account toggle + the first-run banner. */
    fun analyticsConsent(): ConsentState = consentStore.state()

    /**
     * Start crash reporting (always on - independent of analytics consent, clarification Q1) and, if
     * the customer has granted consent, product analytics. Called by each platform entry point after
     * first frame; all init runs off the main thread (performance, R11).
     */
    fun startObservability() {
        appScope.launch { runCatching { crashReporter.init() } }
        if (consentStore.state() == ConsentState.GRANTED && AppConfig.telemetryEnabled) {
            appScope.launch { runCatching { analyticsDriver.init() } }
        }
        // Re-register the device whenever FCM rotates its token, but only for a signed-in session
        // (the endpoint is authenticated; a guest post would 401). Best-effort.
        pushTokenProvider.onTokenRefresh { token ->
            if (session.state.value is SessionState.Authenticated) {
                appScope.launch { runCatching { devices.register(token, platformTag()) } }
            }
        }
    }

    /**
     * Grant/withdraw analytics consent at runtime (customer opt-in + opt-out, FR-023). Persists the
     * choice, then grants → initialises the SDK (unless the kill switch is off); withdraws → opts out.
     * Crash reporting is unaffected (Q1).
     */
    fun setAnalyticsConsent(granted: Boolean) {
        consentStore.set(if (granted) ConsentState.GRANTED else ConsentState.DENIED)
        if (granted && AppConfig.telemetryEnabled) appScope.launch { runCatching { analyticsDriver.init() } }
        else runCatching { analyticsDriver.optOut() }
    }

    /** Register this device's push token (if one/permission exists). Best-effort. */
    private suspend fun registerDeviceToken() {
        val token = pushTokenProvider.currentToken() ?: return
        devices.register(token, platformTag())
    }

    /** Remove this device's token on sign-out. Best-effort. */
    private suspend fun unregisterDeviceToken() {
        val token = pushTokenProvider.currentToken() ?: return
        runCatching { devices.unregister(token) }
        pushTokenProvider.deleteToken()
    }

    val navigator: CustomerNavigator = CustomerNavigator()

    /**
     * The notification the shopper just tapped, until the shell has acted on it (it sets this back to
     * null). Written by Android's MainActivity and iOS's `IosPushOpen` - at launch the shell may not
     * exist yet, so it waits here.
     */
    val openedNotification =
        kotlinx.coroutines.flow.MutableStateFlow<com.effyshopping.customer.mobile.core.push.OpenedNotification?>(null)

    /**
     * 116 B7: an Effy link the phone handed to the app, until the shell has acted on it. Written by Android's MainActivity
     * (and iOS's `continue userActivity`, once switched on).
     */
    val openedLink =
        kotlinx.coroutines.flow.MutableStateFlow<com.effyshopping.customer.mobile.core.push.OpenedLink?>(null)

    /** A link to the shopper's own page (orders, points) opened while signed out: held in memory until sign-in. */
    val pendingLink =
        kotlinx.coroutines.flow.MutableStateFlow<com.effyshopping.customer.mobile.core.push.OpenedLink?>(null)

    /**
     * A notification tapped while signed out (109 FR-014), held IN MEMORY ONLY until someone signs in. The shell then
     * asks the server whether it is theirs before opening anything, and drops it otherwise. A closed app forgets it.
     */
    val pendingOpen =
        kotlinx.coroutines.flow.MutableStateFlow<com.effyshopping.customer.mobile.core.push.OpenedNotification?>(null)

    /** A notification to show in Notifications once it has loaded: a tapped push with nowhere else to go (it is the point). */
    val inboxOpen = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)

    /** The shopper's notification inbox (110). */
    val inbox: com.effyshopping.customer.mobile.features.notifications.domain.InboxActions by lazy {
        com.effyshopping.customer.mobile.features.notifications.domain.InboxActions(
            com.effyshopping.customer.mobile.features.notifications.data.HttpInboxRepository(edgeClient),
        )
    }

    /** The shopper's notification choices and offers consent (111). */
    val notificationPreferences: com.effyshopping.customer.mobile.features.notifications.settings.domain.NotificationPreferencesRepository by lazy {
        com.effyshopping.customer.mobile.features.notifications.settings.data.HttpNotificationPreferencesRepository(edgeClient)
    }

    /** The one-time offers ask on an order confirmation (111 US2). A new one per screen; it asks the server each time. */
    fun offersAsk(): com.effyshopping.customer.mobile.features.notifications.offers.OffersAskController =
        com.effyshopping.customer.mobile.features.notifications.offers.OffersAskController(
            repo = notificationPreferences,
            track = analyticsDriver::capture,
            requestPhonePermission = { pushTokenProvider.requestPermission() },
        )

    /** The bell's number: re-read on sign-in, on the live kind `inbox` and after any inbox action - never on a timer. */
    val inboxBadge: com.effyshopping.customer.mobile.core.push.InboxBadge by lazy {
        com.effyshopping.customer.mobile.core.push.InboxBadge(
            read = { inbox.unseenCount() },
            changes = live.changes(com.effyshopping.mobile.kit.live.LiveKind.INBOX),
            signedIn = session.state.map { it is SessionState.Authenticated },
            scope = appScope,
        )
    }

    /** Records a tapped notification as read, and answers whether it belongs to the signed-in shopper. */
    val notifications: com.effyshopping.customer.mobile.core.push.NotificationRepository by lazy {
        com.effyshopping.customer.mobile.core.push.HttpNotificationRepository(edgeClient)
    }
}

/** The single brand a shopper pays (hidden fulfilment - never a shop's name). */
private const val MERCHANT_DISPLAY_NAME = "Effy"
