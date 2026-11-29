package com.effyshopping.driver.mobile.core.platform

import androidx.compose.runtime.Composable
import platform.Foundation.NSURL
import platform.UIKit.UIApplication
import platform.UIKit.UIApplicationOpenNotificationSettingsURLString

@Composable
actual fun rememberOpenNotificationSettings(channel: String?): () -> Unit = {
    NSURL(string = UIApplicationOpenNotificationSettingsURLString)?.let { UIApplication.sharedApplication.openURL(it) }
}
