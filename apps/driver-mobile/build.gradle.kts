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
    alias(libs.plugins.googleServices) apply false
    alias(libs.plugins.firebaseCrashlytics) apply false
}

// Build-time configuration: every value the app needs to reach an environment comes from a git-ignored
// `secrets.properties` (or environment variables, which win, so CI needs no file). No
// `amplifyconfiguration.json` exists: the Amplify config is built in code from these constants.
//
// A missing key fails the build at configuration time, naming it (BuildKonfig would bake in null/"").
// None is a secret (pool and client ids are names; the app client has no secret);
// `scripts/mobile-guard.sh` refuses secret-shaped key names.

val requiredKeys = listOf(
    "COGNITO_USER_POOL_ID",   // the driver pool - a name, not a key
    "COGNITO_APP_CLIENT_ID",  // the driver mobile client id - a name, not a key; NO client secret
    "COGNITO_REGION",
    "DRIVER_API_BASE_URL",    // edge-api/driver - the only backend this app calls
    // 121: the app's update settings on the media CDN - output `app_updates_url_driver` (make output ENV=<env>).
    // Required: a build that cannot find its settings could never be told to update.
    "APP_UPDATES_URL",
    // 128: the app's published documents on the media CDN - output `legal_documents_url_driver` (make output ENV=<env>).
    // Required: without it the app could only ever show the copy built into it.
    "LEGAL_DOCUMENTS_URL",
    // The website, for a link inside a driver document to a page the app does not hold (the customer Privacy Policy
    // the driver notice points to): https://<host>/legal/<slug>. A host only - dev.effyshopping.com, effyshopping.com in
    // production. The driver documents themselves are in the app (128).
    "WEB_SITE_HOST",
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
        |╭─ driver-mobile: missing required build configuration ──────────────────────────────────
        |│ Missing: ${missingKeys.joinToString(", ")}
        |│
        |│ Set each in ${secretsFile.path} (git-ignored) or as an environment variable.
        |│ Template: apps/driver-mobile/secrets.properties.example
        |│ Values:   make output ENV=dev   ·   SSM /effy/<env>/auth/driver/* and /effy/<env>/edge/api_endpoint
        |╰────────────────────────────────────────────────────────────────────────────────────────────
        """.trimMargin()
    )
}

// Exposed to the:shared module's BuildKonfig block (shared/build.gradle.kts).
//
// 128: the documents' address is checked here, so a typo fails the build instead of leaving every phone on its
// built-in copy.
configValue("LEGAL_DOCUMENTS_URL")?.trim()?.let { url ->
    if (!Regex("""https://[^/\s]+/legal-documents/driver\.json""").matches(url)) {
        throw GradleException("LEGAL_DOCUMENTS_URL must be https://<media host>/legal-documents/driver.json (got: $url)")
    }
}

configValue("WEB_SITE_HOST")?.trim()?.let { host ->
    if (host.contains("/") || host.contains(":")) throw GradleException("WEB_SITE_HOST is a host only (dev.effyshopping.com), not a URL: $host")
}

// DISPATCH_PHONE / HUB_DESK_PHONE are the Help screen's contacts. They are real-world identifiers a
// driver will dial, so they are operator-supplied and have no default: left blank, the app says the
// contact is not set up rather than showing a number nobody chose. (The handbook is on the website.)
val optionalKeys = listOf(
    "POSTHOG_KEY", "POSTHOG_HOST", "TELEMETRY_ENABLED",
    "DISPATCH_PHONE", "HUB_DESK_PHONE",
)

// 121: the ANDROID version, from version.properties (`make cm-apk` / `dm-apk` raise it). The update check compares
// APP_BUILD with the published settings' android numbers. iOS has its own, independent numbers (Version.xcconfig), which
// the app reads from its installed bundle at run time instead.
val versionProps = Properties().apply { rootProject.file("version.properties").inputStream().use { load(it) } }
val appBuild: String = versionProps.getProperty("versionCode")?.takeIf { it.toIntOrNull() != null }
    ?: throw GradleException("version.properties: versionCode is missing or not a number")
val appVersion: String = versionProps.getProperty("versionName")?.takeIf { Regex("""\d+\.\d+\.\d+""").matches(it) }
    ?: throw GradleException("version.properties: versionName must be three numbers (1.0.0)")

// Optional telemetry config; missing values bake in "" so telemetry stays a no-op.
extra["effyConfig"] =
    requiredKeys.associateWith { configValue(it)!! } +
        optionalKeys.associateWith { configValue(it) ?: "" } +
        ("APP_BUILD" to appBuild) + ("APP_VERSION" to appVersion)
