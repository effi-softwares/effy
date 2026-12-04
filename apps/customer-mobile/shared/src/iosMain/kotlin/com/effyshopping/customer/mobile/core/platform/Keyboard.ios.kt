@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class)

package com.effyshopping.customer.mobile.core.platform

import platform.UIKit.UIApplication
import platform.objc.sel_registerName

/** Sent down the responder chain with no target: the first responder - a native text field - resigns. */
internal actual fun resignNativeKeyboard() {
    UIApplication.sharedApplication.sendAction(sel_registerName("resignFirstResponder"), to = null, from = null, forEvent = null)
}
