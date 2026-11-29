package com.effyshopping.driver.mobile.core.platform

import platform.Foundation.NSURL
import platform.UIKit.UIApplication

/**
 * Opens a URL the way iOS still honours (123). The one-argument `openURL(_:)` is deprecated and, on iOS 18 and later,
 * does nothing at all - no error, no hand-off - so every link, call and settings button in the app went nowhere.
 */
internal fun openOnIos(url: NSURL?) {
    if (url == null) return
    UIApplication.sharedApplication.openURL(url, options = emptyMap<Any?, Any>(), completionHandler = null)
}
