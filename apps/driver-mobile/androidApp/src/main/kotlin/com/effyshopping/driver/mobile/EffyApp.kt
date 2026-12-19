package com.effyshopping.driver.mobile

import com.effyshopping.mobile.kit.update.AndroidStoreUpdater
import android.app.Application
import android.util.Log
import com.effyshopping.driver.mobile.app.AppContainer
import com.effyshopping.driver.mobile.core.auth.AmplifyAuthDriver
import com.effyshopping.driver.mobile.core.auth.AmplifyBootstrap
import com.effyshopping.driver.mobile.core.config.AppConfig
import com.effyshopping.driver.mobile.core.offline.DirectoryProofFiles
import com.effyshopping.driver.mobile.core.platform.AndroidConnectivity
import com.effyshopping.driver.mobile.core.location.AndroidLocationProvider
import com.effyshopping.driver.mobile.core.observability.AndroidCrashReporter
import com.effyshopping.driver.mobile.core.observability.PostHogAnalyticsDriver
import com.effyshopping.driver.mobile.core.phones.AndroidPhoneKey
import com.effyshopping.driver.mobile.core.phones.AndroidPinVerifier
import com.effyshopping.driver.mobile.core.push.FirebasePushTokenProvider
import com.effyshopping.driver.mobile.core.push.ensureNotificationChannels

/**
 * The Android application. Configures Amplify once from the in-code config string (no
 * `amplifyconfiguration.json`, D12) and owns the single [AppContainer] (Principle VI) so it survives
 * activity recreation rather than leaking a coroutine scope per rotation.
 */
class EffyApp : Application() {

    val container: AppContainer by lazy {
        AppContainer(
            authDriver = AmplifyAuthDriver(),
            // Android observability/push drivers. Fail-open: empty PostHog key ⇒ analytics no-op;
            // Firebase auto-inits from google-services resources.
            crashReporter = AndroidCrashReporter(),
            analyticsDriver = PostHogAnalyticsDriver(
                context = applicationContext,
                apiKey = AppConfig.posthogKey,
                host = AppConfig.posthogHost,
            ),
            pushTokenProvider = FirebasePushTokenProvider(applicationContext),
            // What this installed build calls itself - shown on Help.
            appVersion = runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull(),
            // Backlog B3 - proof photos taken with no signal, kept in app-private storage until sent.
            proofFiles = DirectoryProofFiles(java.io.File(filesDir, "proof-outbox").path),
            connectivity = AndroidConnectivity(applicationContext),
            // 135: where the driver is while on duty, so a later route starts from there.
            location = AndroidLocationProvider(applicationContext),
            // 121: Play In-App Updates. MainActivity attaches itself (the result launcher must be registered there).
            storeUpdater = AndroidStoreUpdater(applicationContext),
            // 124: an Effy phone's key and its lock. Nothing is made until back-office sets the phone up.
            phoneKey = AndroidPhoneKey(),
            pinVerifier = AndroidPinVerifier(applicationContext),
            phoneModel = listOf(android.os.Build.MANUFACTURER.replaceFirstChar { it.uppercase() }, android.os.Build.MODEL).joinToString(" "),
            phoneOs = "Android ${android.os.Build.VERSION.RELEASE}",
        )
    }

    override fun onCreate() {
        super.onCreate()
        // The channel a notification that arrives while the app is closed is posted on (manifest meta-data).
        ensureNotificationChannels(applicationContext)
        try {
            AmplifyBootstrap.configure(applicationContext)
        } catch (e: Exception) {
            // A config failure must not crash the app - the sign-in screen still renders, and
            // currentSession returns null, so the app lands on SignedOut. Never log tokens.
            Log.e("EffyApp", "Amplify configuration failed: ${e.message}")
        }
        // Crash reporting on (independent of analytics consent, Q1); analytics ON by default for this
        // internal audience (employees, disclosed - clarification Q4; no opt-out UI this slice). Off-thread.
        container.startObservability(analyticsConsented = container.analyticsConsent.value)
    }
}
