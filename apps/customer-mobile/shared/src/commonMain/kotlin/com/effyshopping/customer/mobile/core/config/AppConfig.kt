package com.effyshopping.customer.mobile.core.config

import com.effyshopping.mobile.kit.update.installedVersionOrNull
import com.effyshopping.customer.mobile.config.BuildKonfig
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * The app's build-time configuration, baked in by BuildKonfig from a git-ignored `secrets.properties` (the
 * root build fails if any is missing). None is a secret. Backend addresses are configuration, never
 * literals.
 */
object AppConfig {
    val cognitoUserPoolId: String get() = BuildKonfig.COGNITO_USER_POOL_ID
    val cognitoAppClientId: String get() = BuildKonfig.COGNITO_APP_CLIENT_ID
    val cognitoRegion: String get() = BuildKonfig.COGNITO_REGION

    /** The backend gateway. Every route this app calls is behind it (storefront, commerce, customer). */
    val edgeApiBaseUrl: String get() = BuildKonfig.EDGE_API_BASE_URL

    /** The Stripe publishable key (`pk_…`): a name that only tokenizes cards; the secret never leaves the backend. */
    val stripePublishableKey: String get() = BuildKonfig.STRIPE_PUBLISHABLE_KEY

    // Telemetry/push (optional - empty ⇒ the capability is a no-op, FR-027)
    /** PostHog project key (phc_…). Non-secret/client-embeddable. Empty ⇒ analytics off. */
    val posthogKey: String get() = BuildKonfig.POSTHOG_KEY
    /** PostHog ingest host (us|eu). */
    val posthogHost: String get() = BuildKonfig.POSTHOG_HOST
    /** Analytics kill switch. Anything but the literal "false" (incl. empty) ⇒ enabled. */
    val telemetryEnabled: Boolean get() = BuildKonfig.TELEMETRY_ENABLED != "false"
    /** Show the in-app observability test panel (Privacy screen). Debug builds only. */
    val debugTools: Boolean get() = BuildKonfig.DEBUG_TOOLS == "true"

    /** 116 B7: the website host whose shopper links this app opens; empty = none (they open the website). */
    val webSiteHost: String get() = BuildKonfig.WEB_SITE_HOST.trim()

    /**
     * 132: the customer pool's hosted domain (host only) - Google and Apple sign-in go through it in the system browser.
     * Empty: no federated sign-in in this build.
     */
    val cognitoAuthDomain: String get() = BuildKonfig.COGNITO_AUTH_DOMAIN.trim()

    /** 132: this build offers Google (the button is drawn by `offeredProviders`: on iPhone only with Apple). */
    val googleSignIn: Boolean get() = cognitoAuthDomain.isNotEmpty() && BuildKonfig.GOOGLE_SIGN_IN.trim() == "on"

    /** 132: this build offers Sign in with Apple (off until the paid Apple account exists). */
    val appleSignIn: Boolean get() = cognitoAuthDomain.isNotEmpty() && BuildKonfig.APPLE_SIGN_IN.trim() == "on"

    /** 121: where this app reads its update settings (a public file on the media CDN). */
    val appUpdatesUrl: String get() = BuildKonfig.APP_UPDATES_URL

    /** 128: where this app reads its documents (a public file on the media CDN, `make legal-docs`). */
    val legalDocumentsUrl: String get() = BuildKonfig.LEGAL_DOCUMENTS_URL

    /**
     * 121: this build's version and build number, on ITS platform - iOS and Android are numbered independently. iPhone:
     * read from the installed bundle (Version.xcconfig); Android: version.properties, baked in by BuildKonfig.
     */
    val appBuild: Int get() = installedVersionOrNull()?.second ?: BuildKonfig.APP_BUILD.toInt()
    val appVersion: String get() = installedVersionOrNull()?.first ?: BuildKonfig.APP_VERSION
}

/**
 * The Amplify configuration as one JSON string; there is no `amplifyconfiguration.json`. Both SDKs accept
 * the raw `amplify_outputs` string (Android `AmplifyOutputs.fromString`, iOS `Amplify.configure(with:
 * .data(...))`). Auth only: user pool and public app client, and (132) the hosted domain's OAuth when this build offers
 * Google or Apple.
 */
fun buildAmplifyOutputsJson(): String =
    buildJsonObject {
        put("version", "1")
        put("auth", buildJsonObject {
            put("aws_region", AppConfig.cognitoRegion)
            put("user_pool_id", AppConfig.cognitoUserPoolId)
            put("user_pool_client_id", AppConfig.cognitoAppClientId)
            val providers = buildList {
                if (AppConfig.googleSignIn) add("GOOGLE")
                if (AppConfig.appleSignIn) add("SIGN_IN_WITH_APPLE")
            }
            if (providers.isNotEmpty()) put("oauth", oauthJson(AppConfig.cognitoAuthDomain, providers))
        })
    }.toString()

/**
 * 132: the mobile app client's redirects - exactly `callback_urls` / `logout_urls` of `aws_cognito_user_pool_client.
 * customer_mobile` (infra/envs/dev/auth-customer.tf). The scheme is claimed by Amplify's redirect activity (Android
 * manifest) and `CFBundleURLTypes` (iOS Info.plist).
 */
const val OAUTH_REDIRECT_SIGN_IN = "effy-customer://auth/callback"
const val OAUTH_REDIRECT_SIGN_OUT = "effy-customer://signed-out"

/** The scopes the mobile client allows (`allowed_oauth_scopes`); the app calls no Cognito user API with them. */
internal fun oauthJson(domain: String, providers: List<String>) = buildJsonObject {
    put("identity_providers", buildJsonArray { providers.forEach { add(JsonPrimitive(it)) } })
    put("domain", domain)
    put("scopes", buildJsonArray { listOf("openid", "email", "profile").forEach { add(JsonPrimitive(it)) } })
    put("redirect_sign_in_uri", buildJsonArray { add(JsonPrimitive(OAUTH_REDIRECT_SIGN_IN)) })
    put("redirect_sign_out_uri", buildJsonArray { add(JsonPrimitive(OAUTH_REDIRECT_SIGN_OUT)) })
    put("response_type", "code")
}
