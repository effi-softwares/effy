package com.effyshopping.driver.mobile.core.platform

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class PlatformUiState(val reducedMotion: Boolean = false)

interface PlatformUiController {
    val state: StateFlow<PlatformUiState>
    /** What the platform's own parts are drawn in. [followsPhone]: the driver chose Auto, so the phone's word stays the phone's. */
    fun applyAppearance(isDark: Boolean, followsPhone: Boolean)
    /** The clock and signal: light on a dark ground, dark on a light one. Not always the theme's - Today's block has its own. */
    fun statusBarOn(dark: Boolean)
    fun dispose()
}

class NoOpPlatformUiController : PlatformUiController {
    private val mutableState = MutableStateFlow(PlatformUiState())
    override val state: StateFlow<PlatformUiState> = mutableState.asStateFlow()
    override fun applyAppearance(isDark: Boolean, followsPhone: Boolean) = Unit
    override fun statusBarOn(dark: Boolean) = Unit
    override fun dispose() = Unit
}
