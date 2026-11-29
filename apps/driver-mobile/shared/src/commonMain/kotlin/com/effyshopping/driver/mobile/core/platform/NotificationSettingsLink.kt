package com.effyshopping.driver.mobile.core.platform

import androidx.compose.runtime.Composable

/**
 * Opens this app's notification settings on the phone (123): with [channel] on Android, that channel's sound and
 * vibration; iPhones have one page for the app. Always offered, unlike [rememberTurnOnNotifications].
 */
@Composable
expect fun rememberOpenNotificationSettings(channel: String? = null): () -> Unit
