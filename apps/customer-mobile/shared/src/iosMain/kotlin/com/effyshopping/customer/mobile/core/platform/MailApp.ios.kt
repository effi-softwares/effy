package com.effyshopping.customer.mobile.core.platform

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import platform.Foundation.NSURL
import platform.UIKit.UIApplication

/** `message://` opens Mail on its inbox. Mail can be removed, so the button is offered only while it can open. */
@Composable
actual fun rememberOpenMailApp(): (() -> Unit)? = remember {
    val inbox = NSURL.URLWithString("message://")
    if (inbox == null || !UIApplication.sharedApplication.canOpenURL(inbox)) null
    else ({ UIApplication.sharedApplication.openURL(inbox, options = emptyMap<Any?, Any>(), completionHandler = null) })
}
