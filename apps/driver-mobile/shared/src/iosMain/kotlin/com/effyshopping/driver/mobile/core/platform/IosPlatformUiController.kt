package com.effyshopping.driver.mobile.core.platform

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import platform.Foundation.NSNotificationCenter
import platform.UIKit.UIAccessibilityIsReduceMotionEnabled
import platform.UIKit.UIAccessibilityReduceMotionStatusDidChangeNotification
import platform.UIKit.UIApplication
import platform.UIKit.UIStatusBarStyleDarkContent
import platform.UIKit.UIStatusBarStyleLightContent
import platform.UIKit.UIUserInterfaceStyle
import platform.UIKit.setStatusBarStyle
import platform.UIKit.UIViewController
import platform.darwin.NSObjectProtocol

class IosPlatformUiController : PlatformUiController {
    private val mutableState = MutableStateFlow(PlatformUiState(UIAccessibilityIsReduceMotionEnabled()))
    override val state: StateFlow<PlatformUiState> = mutableState.asStateFlow()
    private var viewController: UIViewController? = null
    private val observer: NSObjectProtocol = NSNotificationCenter.defaultCenter.addObserverForName(
        name = UIAccessibilityReduceMotionStatusDidChangeNotification,
        `object` = null,
        queue = null,
    ) { mutableState.value = PlatformUiState(UIAccessibilityIsReduceMotionEnabled()) }

    fun attach(viewController: UIViewController) {
        this.viewController = viewController
    }

    override fun applyAppearance(isDark: Boolean, followsPhone: Boolean) {
        // Auto overrides nothing: an override would be read back as the phone's own appearance, and stay for ever.
        viewController?.overrideUserInterfaceStyle = when {
            followsPhone -> UIUserInterfaceStyle.UIUserInterfaceStyleUnspecified
            isDark -> UIUserInterfaceStyle.UIUserInterfaceStyleDark
            else -> UIUserInterfaceStyle.UIUserInterfaceStyleLight
        }
    }

    /**
     * The app's, not a view controller's (`UIViewControllerBasedStatusBarAppearance` is off in Info.plist): SwiftUI's host
     * owns the root and never asks the Compose one it holds.
     */
    override fun statusBarOn(dark: Boolean) {
        UIApplication.sharedApplication.setStatusBarStyle(
            if (dark) UIStatusBarStyleLightContent else UIStatusBarStyleDarkContent, animated = true,
        )
    }

    override fun dispose() {
        NSNotificationCenter.defaultCenter.removeObserver(observer)
        viewController = null
    }
}
