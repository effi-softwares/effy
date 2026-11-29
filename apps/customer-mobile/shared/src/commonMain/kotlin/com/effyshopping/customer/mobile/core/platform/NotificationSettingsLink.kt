package com.effyshopping.customer.mobile.core.platform

import androidx.compose.runtime.Composable

/**
 * Opens this app's notification settings on the phone (123): sounds, banners and the lock screen. Always offered, so a
 * shopper whose notifications are on can still change how they arrive; [rememberTurnOnNotifications] is only for off.
 */
@Composable
expect fun rememberOpenNotificationSettings(): () -> Unit
