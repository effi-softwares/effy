package com.effyshopping.customer.mobile.core.platform

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import platform.Foundation.NSURL
import platform.UIKit.UIApplication
import platform.UIKit.UIApplicationOpenNotificationSettingsURLString

/** Effy's page under Settings › Notifications. The options form: the one-argument `openURL` does nothing on iOS 18+. */
@Composable
actual fun rememberOpenNotificationSettings(): () -> Unit = remember {
    {
        NSURL(string = UIApplicationOpenNotificationSettingsURLString)?.let {
            UIApplication.sharedApplication.openURL(it, options = emptyMap<Any?, Any>(), completionHandler = null)
        }
    }
}
