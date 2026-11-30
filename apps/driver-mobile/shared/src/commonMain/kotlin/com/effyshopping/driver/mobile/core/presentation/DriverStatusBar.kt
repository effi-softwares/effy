package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.staticCompositionLocalOf

/**
 * What is under the phone's clock and signal. Normally the theme's ground; Today's block and a full-screen window say
 * otherwise while they are up. The last to speak wins, so a window opened over Today has the say until it goes.
 */
class StatusBarGround {
    private class Word(val dark: Boolean)

    private val words = mutableStateListOf<Word>()

    /** Null: the theme's own ground. */
    val dark: Boolean? get() = words.lastOrNull()?.dark

    internal fun say(dark: Boolean): () -> Unit {
        val word = Word(dark)
        words.add(word)
        return { words.remove(word) }
    }
}

val LocalStatusBarGround = staticCompositionLocalOf { StatusBarGround() }

/** While this is on screen, the clock and signal sit on a dark ([dark]) or a light ground. */
@Composable
fun StatusBarOn(dark: Boolean) {
    val ground = LocalStatusBarGround.current
    DisposableEffect(ground, dark) {
        val done = ground.say(dark)
        onDispose { done() }
    }
}
