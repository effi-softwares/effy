package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.ui.NavDisplay
import com.effyshopping.mobile.kit.nav.rememberOpaquePageDecorator

/** Where the shell is: which tab, counted along the bar; how many screens deep in it (1 is the tab's own); the screen on top. */
data class StageFrame<R : Any>(val tab: Int, val depth: Int, val route: R) {
    val isRoot: Boolean get() = depth <= 1
}

/**
 * The room the floating tab bar takes at the bottom of a tab's own screen; none on a pushed one. A tab's screen ends its
 * scroll with this much, so its last line can be brought clear of the bar, and lets everything before it run underneath.
 */
val LocalBarRoom = compositionLocalOf { 0.dp }

private val SlideEase = CubicBezierEasing(0.2f, 0.9f, 0.3f, 1f)
private const val SLIDE_MILLIS = 340

/**
 * Every screen change after sign-in ([DriverSteps] is every one before it). It holds to four rules, and a screen can break none of them:
 *
 * 1. A screen is OPAQUE: the stage draws the page's ground under each one, so nothing is ever seen through another.
 * 2. A screen is pushed by sliding in over the whole width, above the one it leaves, which drifts back a third. Nothing fades.
 *    Going back is exactly the reverse, and the back swipe follows the finger (Navigation 3's NavDisplay, as in the customer app).
 * 3. The tab bar FLOATS over the tabs' own pane, which runs under it to the bottom of the phone, and travels with that pane. It is not taken away beside a moving screen, which would
 *    give that screen a new size in the middle of its slide.
 * 4. Changing tab slides the two screens side by side, the way the bar's capsule goes; the bar itself stays.
 *
 * With reduced motion a screen is simply replaced.
 */
@Composable
fun <R : Any> DriverStage(
    tab: Int,
    stack: List<R>,
    onBack: () -> Unit,
    bar: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    screen: @Composable (R) -> Unit,
) {
    val still = LocalReducedMotion.current
    // NavDisplay keeps an entry for as long as the stack is unchanged, so the entries read the latest of these.
    val currentBar by rememberUpdatedState(bar)
    val currentScreen by rememberUpdatedState(screen)
    NavDisplay(
        backStack = stack.mapIndexed { i, route -> StageFrame(tab, i + 1, route) },
        modifier = modifier.fillMaxSize(),
        onBack = onBack,
        entryDecorators = listOf(rememberSaveableStateHolderNavEntryDecorator(), rememberOpaquePageDecorator()),
        transitionSpec = { stageMove(1, 2, still) },
        popTransitionSpec = { stageMove(2, 1, still) },
        predictivePopTransitionSpec = { stageMove(2, 1, still, LinearEasing) },
        entryProvider = { f ->
            // The tabs are one pane: changing tab never replaces it, so the bar lives on.
            NavEntry(f, contentKey = if (f.isRoot) "root" else "${f.tab}/${f.depth}/${f.route::class.simpleName}") {
                if (f.isRoot) TabsPane(f, still, currentBar, currentScreen) else currentScreen(f.route)
            }
        },
    )
}

@Composable
private fun <R : Any> TabsPane(frame: StageFrame<R>, still: Boolean, bar: @Composable () -> Unit, screen: @Composable (R) -> Unit) {
    Box(Modifier.fillMaxSize()) {
        AnimatedContent(
            frame, Modifier.fillMaxSize(), contentKey = { it.tab },
            transitionSpec = { tabMove(initialState.tab, targetState.tab, still) },
            label = "tab",
        ) { root -> CompositionLocalProvider(LocalBarRoom provides driverTabBarHeight()) { Ground { screen(root.route) } } }
        Box(Modifier.align(Alignment.BottomCenter)) { bar() }
    }
}

/**
 * The same, for a flow with no tabs (before sign-in): whole screens that lead to one another, each opaque. [depth] says which
 * way: to a deeper one is a push, to a shallower one is Back, and the same depth simply replaces. [key] is when it is another
 * screen and not the same one with new words.
 */
@Composable
fun <S : Any> DriverSteps(step: S, depth: (S) -> Int, modifier: Modifier = Modifier, key: (S) -> Any = { it }, screen: @Composable (S) -> Unit) {
    val still = LocalReducedMotion.current
    AnimatedContent(
        step, modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), contentKey = { key(it) },
        transitionSpec = { stageMove(depth(initialState), depth(targetState), still) }, label = "steps",
    ) { s -> Ground { screen(s) } }
}

@Composable
private fun Ground(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) { content() }
}

/** Deeper screens are above shallower ones, whichever of them is moving. */
private fun stageMove(from: Int, to: Int, still: Boolean, easing: Easing = SlideEase): ContentTransform {
    val spec = tween<IntOffset>(SLIDE_MILLIS, easing = easing)
    val (enter, exit) = when {
        still || from == to -> EnterTransition.None to ExitTransition.None
        to > from -> slideInHorizontally(spec) { it } to slideOutHorizontally(spec) { -it / 3 }
        else -> slideInHorizontally(spec) { -it / 3 } to slideOutHorizontally(spec) { it }
    }
    return ContentTransform(enter, exit, targetContentZIndex = to.toFloat(), sizeTransform = null)
}

private fun tabMove(from: Int, to: Int, still: Boolean): ContentTransform {
    if (still || from == to) return ContentTransform(EnterTransition.None, ExitTransition.None, sizeTransform = null)
    val spec = tween<IntOffset>(SLIDE_MILLIS, easing = SlideEase)
    val way = if (to > from) 1 else -1
    return ContentTransform(slideInHorizontally(spec) { it * way }, slideOutHorizontally(spec) { -it * way }, sizeTransform = null)
}
