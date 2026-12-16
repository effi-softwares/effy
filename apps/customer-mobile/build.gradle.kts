import java.util.Properties

plugins {
    // this is necessary to avoid the plugins to be loaded multiple times
    // in each subproject's classloader
    alias(libs.plugins.androidApplication) apply false
    alias(libs.plugins.androidMultiplatformLibrary) apply false
    alias(libs.plugins.composeMultiplatform) apply false
    alias(libs.plugins.composeCompiler) apply false
    alias(libs.plugins.kotlinMultiplatform) apply false
    alias(libs.plugins.kotlinSerialization) apply false
    alias(libs.plugins.buildkonfig) apply false
    // Declared here so the plugin classpath is shared; applied only in:androidApp.
    alias(libs.plugins.googleServices) apply false
    alias(libs.plugins.firebaseCrashlytics) apply false
}

// Build-time configuration: every value the app needs to reach an environment comes from a git-ignored
// `secrets.properties` (or environment variables, which win, so CI needs no file). No
// `amplifyconfiguration.json` exists: the Amplify config is built in code from these constants.
//
// A missing key fails the build at configuration time, naming it (BuildKonfig would bake in null/"").
// `:shared` reads `rootProject.extra["effyConfig"]` into `buildkonfig { }`. None is a secret (pool and
// client ids are names; the app client has no secret); `scripts/mobile-guard.sh` refuses secret-shaped
// key names.

val requiredKeys = listOf(
    "COGNITO_USER_POOL_ID",   // a name, not a key
    "COGNITO_APP_CLIENT_ID",  // a name, not a key - and there is NO client secret
    "COGNITO_REGION",
    "EDGE_API_BASE_URL",      // the backend gateway - every route this app calls
    // Stripe publishable key (pk_…) - not a secret. Stripe designs it to ship in clients (it only
    // tokenizes cards against the account; the sk_… secret never leaves the backend - 019 R3). Each client
    // carries its own (config.go: the backend echo is "a convenience", not the source). Named …_KEY, so
    // mobile-guard allowlists exactly this one publishable key (the guard's FR-042 name check).
    "STRIPE_PUBLISHABLE_KEY",
    // 121: the app's update settings on the media CDN - output `app_updates_url_customer` (make output ENV=<env>).
    // Required: a build that cannot find its settings could never be told to update.
    "APP_UPDATES_URL",
    // 128: the app's published documents on the media CDN - output `legal_documents_url_customer` (make output ENV=<env>).
    // Required: without it the app could only ever show the copy built into it.
    "LEGAL_DOCUMENTS_URL",
)

val secretsFile = rootProject.file("secrets.properties") // git-ignored
val secretsProps = Properties().apply {
    if (secretsFile.exists()) secretsFile.inputStream().use { load(it) }
}

/** Environment variables win over the file, so CI never needs a checked-in `secrets.properties`. */
fun configValue(key: String): String? =
    (System.getenv(key) ?: secretsProps.getProperty(key))?.takeIf { it.isNotBlank() }

val missingKeys = requiredKeys.filter { configValue(it) == null }
if (missingKeys.isNotEmpty()) {
    throw GradleException(
        """
        |
        |╭─ customer-mobile: missing required build configuration ────────────────────────────────────
        |│ Missing: ${missingKeys.joinToString(", ")}
        |│
        |│ Set each in ${secretsFile.path} (git-ignored) or as an environment variable.
        |│ Template: apps/customer-mobile/secrets.properties.example
        |│ Values:   make output ENV=dev   ·   SSM /effy/<env>/auth/customer/* and /effy/<env>/edge/api_endpoint
        |╰────────────────────────────────────────────────────────────────────────────────────────────
        """.trimMargin()
    )
}

// 128: the documents' address is checked here, so a typo fails the build instead of leaving every phone on its
// built-in copy.
configValue("LEGAL_DOCUMENTS_URL")?.trim()?.let { url ->
    if (!Regex("""https://[^/\s]+/legal-documents/customer\.json""").matches(url)) {
        throw GradleException("LEGAL_DOCUMENTS_URL must be https://<media host>/legal-documents/customer.json (got: $url)")
    }
}

// Optional telemetry/push config. Unlike requiredKeys, a missing value here does not fail the
// build: it bakes in "" so the app runs with analytics/push as a no-op. The PostHog project
// key + host are non-secret (client-embeddable, like the Cognito ids); the FCM project id is non-secret.
// Values: SSM /effy/<env>/telemetry/* and /effy/<env>/notifications/fcm_project_id (make output ENV=dev).
val optionalKeys = listOf(
    "POSTHOG_KEY",        // phc_… - non-secret PostHog project key
    "POSTHOG_HOST",       // https://us.i.posthog.com | https://eu.i.posthog.com
    "TELEMETRY_ENABLED",  // "true" | "false" - analytics kill switch
    "DEBUG_TOOLS",        // "true" shows the in-app observability test panel. Never in prod.
    // 116: the customer website's host the app opens links for (e.g. dev.effyshopping.com). Empty: the app claims no
    // links and they keep opening the website. Asked for, never derived: the host must match the published assetlinks.
    "WEB_SITE_HOST",
    // 132: Google / Apple sign-in. COGNITO_AUTH_DOMAIN is the customer pool's hosted domain (output `customer_auth_domain`,
    // SSM /effy/<env>/auth/customer/domain); GOOGLE_SIGN_IN / APPLE_SIGN_IN are "on" or blank. Blank: no button.
    "COGNITO_AUTH_DOMAIN",
    "GOOGLE_SIGN_IN",
    "APPLE_SIGN_IN",
)

// 132: a switch that is on needs the hosted domain - a build that would draw a button leading nowhere fails here instead.
listOf("GOOGLE_SIGN_IN", "APPLE_SIGN_IN").forEach { key ->
    val value = configValue(key)?.trim()
    if (value != null && value != "on" && value != "off") throw GradleException("$key must be \"on\", \"off\" or blank (got: $value)")
    if (value == "on" && configValue("COGNITO_AUTH_DOMAIN") == null) {
        throw GradleException("$key=on needs COGNITO_AUTH_DOMAIN (make output ENV=<env> → customer_auth_domain)")
    }
}
configValue("COGNITO_AUTH_DOMAIN")?.trim()?.let { domain ->
    if (domain.contains("://") || domain.contains("/")) throw GradleException("COGNITO_AUTH_DOMAIN is a host only, no https:// or path (got: $domain)")
}

/**
 * Effy's clock, from the line the backend and the web apps build from, so the app has no setting of its own.
 * OPERATING_TZ (env or secrets.properties) overrides it, for a build of another environment.
 */
fun operatingTz(): String =
    configValue("OPERATING_TZ")
        ?: Regex("""(?m)^operating_timezone\s*=\s*"([^"]+)"""")
            .find(rootProject.file("../../infra/envs/dev/dev.tfvars").readText())
            ?.groupValues?.get(1)
        ?: throw GradleException("infra/envs/dev/dev.tfvars has no operating_timezone")

// 121: the ANDROID version, from version.properties (`make cm-apk` / `dm-apk` raise it). The update check compares
// APP_BUILD with the published settings' android numbers. iOS has its own, independent numbers (Version.xcconfig), which
// the app reads from its installed bundle at run time instead.
val versionProps = Properties().apply { rootProject.file("version.properties").inputStream().use { load(it) } }
val appBuild: String = versionProps.getProperty("versionCode")?.takeIf { it.toIntOrNull() != null }
    ?: throw GradleException("version.properties: versionCode is missing or not a number")
val appVersion: String = versionProps.getProperty("versionName")?.takeIf { Regex("""\d+\.\d+\.\d+""").matches(it) }
    ?: throw GradleException("version.properties: versionName must be three numbers (1.0.0)")

// Exposed to the:shared module's BuildKonfig block. Required keys must be present (checked above);
// optional keys default to "" so telemetry stays a no-op until configured.
extra["effyConfig"] =
    requiredKeys.associateWith { configValue(it)!! } +
        optionalKeys.associateWith { configValue(it) ?: "" } +
        ("OPERATING_TZ" to operatingTz()) +
        ("APP_BUILD" to appBuild) + ("APP_VERSION" to appVersion)
