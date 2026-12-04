package com.effyshopping.mobile.kit.shell

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffoldLayout
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffoldValue
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteType
import androidx.compose.material3.adaptive.navigationsuite.rememberNavigationSuiteScaffoldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.effyshopping.mobile.kit.ui.LocalMotionLevel
import com.effyshopping.mobile.kit.ui.MotionLevel
import com.effyshopping.mobile.kit.ui.NavigationPresentation
import com.effyshopping.mobile.kit.ui.navigationPresentationFor

data class ResponsiveDestination<T>(
    val tab: T,
    val label: String,
    val icon: @Composable (selected: Boolean) -> Unit,
)

/**
 * The adaptive navigation shell: on a compact window the caller's [bottomBar] FLOATS over the page (the page runs to the bottom
 * of the phone and leaves room for it - mobile-kit's [FloatingTabBar]), on a wide one a side rail stands beside it. Either is
 * animated away on destinations that ask ([showNavigation]): the bar slides down over the page, so the page never changes size
 * under it; the rail's layout and animation are `NavigationSuiteScaffoldLayout`'s, which animates its contribution continuously so
 * content never jumps. Below [MotionLevel.Full] both snap.
 */
@Composable
fun <T> ResponsiveNavigation(
    destinations: List<ResponsiveDestination<T>>,
    selectedTab: T,
    onSelectTab: (T) -> Unit,
    /** The compact window's tab bar, drawn over the page's bottom edge. */
    bottomBar: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    railHeader: (@Composable () -> Unit)? = null,
    railFooter: (@Composable () -> Unit)? = null,
    /**
     * Whether the bar or rail is shown. Callers pass `false` below a tab's root, where a screen owns a
     * bottom-anchored action or is a focused flow: two stacked bottom bars is broken on every platform.
     */
    showNavigation: Boolean = true,
    content: @Composable BoxScope.() -> Unit,
) {
    val animate = LocalMotionLevel.current == MotionLevel.Full

    // The bar/rail breakpoint is ours (`navigationPresentationFor`, 600dp, unit-tested), via
    // `BoxWithConstraints` to avoid an experimental opt-in.
    //
    // `clipToBounds` is load-bearing: a hidden bar (or rail) is moved just past the edge, and here (inside the safe area) that
    // edge is not the screen's, so without clipping part of it shows in the gesture-inset strip.
    BoxWithConstraints(modifier.fillMaxSize().clipToBounds()) {
        when (navigationPresentationFor(maxWidth)) {
            NavigationPresentation.BottomBar -> {
                Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), content = content)
                AnimatedVisibility(
                    visible = showNavigation,
                    modifier = Modifier.align(Alignment.BottomCenter),
                    enter = if (animate) slideInVertically { it } + fadeIn() else EnterTransition.None,
                    exit = if (animate) slideOutVertically { it } + fadeOut() else ExitTransition.None,
                ) { bottomBar() }
            }
            NavigationPresentation.SideRail -> RailLayout(destinations, selectedTab, onSelectTab, railHeader, railFooter, showNavigation, animate, content)
        }
    }
}

/** The wide window: the rail beside the page, shown and hidden by the library's layout. */
@Composable
private fun <T> RailLayout(
    destinations: List<ResponsiveDestination<T>>,
    selectedTab: T,
    onSelectTab: (T) -> Unit,
    railHeader: (@Composable () -> Unit)?,
    railFooter: (@Composable () -> Unit)?,
    showNavigation: Boolean,
    animate: Boolean,
    content: @Composable BoxScope.() -> Unit,
) {
    val state = rememberNavigationSuiteScaffoldState()
    val target = if (showNavigation) NavigationSuiteScaffoldValue.Visible else NavigationSuiteScaffoldValue.Hidden
    LaunchedEffect(target, animate) {
        // Guarded so a recomposition that changes nothing does not restart the spring.
        if (state.targetValue == target) return@LaunchedEffect
        when {
            !animate -> state.snapTo(target)
            target == NavigationSuiteScaffoldValue.Visible -> state.show()
            else -> state.hide()
        }
    }
    NavigationSuiteScaffoldLayout(
        navigationSuite = { SideRail(destinations, selectedTab, onSelectTab, railHeader, railFooter) },
        navigationSuiteType = NavigationSuiteType.NavigationRail,
        state = state,
    ) {
        // One content container for both forms.
        Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), content = content)
    }
}

@Composable
private fun <T> SideRail(
    destinations: List<ResponsiveDestination<T>>,
    selectedTab: T,
    onSelectTab: (T) -> Unit,
    railHeader: (@Composable () -> Unit)?,
    railFooter: (@Composable () -> Unit)?,
) {
    Row {
        Column(
            modifier = Modifier
                .width(88.dp)
                .fillMaxHeight()
                // `background`, matching the bottom bar.
                .background(MaterialTheme.colorScheme.background)
                .windowInsetsPadding(
                    WindowInsets.safeDrawing.only(
                        WindowInsetsSides.Start + WindowInsetsSides.Top + WindowInsetsSides.Bottom,
                    ),
                )
                .padding(start = 12.dp, top = 20.dp)
                .selectableGroup(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            railHeader?.invoke()
            Spacer(Modifier.size(10.dp))
            destinations.forEach { destination ->
                NavigationButton(
                    label = destination.label,
                    selected = destination.tab == selectedTab,
                    onClick = { onSelectTab(destination.tab) },
                    icon = { destination.icon(destination.tab == selectedTab) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Spacer(Modifier.weight(1f))
            railFooter?.invoke()
        }
        // The divider belongs to the rail, so it travels with it when the rail animates away.
        Box(
            Modifier
                .width(1.dp)
                .fillMaxHeight()
                .background(MaterialTheme.colorScheme.outlineVariant),
        )
    }
}

@Composable
private fun NavigationButton(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    icon: @Composable () -> Unit,
    modifier: Modifier = Modifier,
) {
    val color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
    Box(
        modifier = modifier
            .heightIn(min = 64.dp)
            .clickable(onClick = onClick)
            .semantics(mergeDescendants = true) {
                role = Role.Tab
                this.selected = selected
                contentDescription = label
            },
    ) {
        // The selected tab is not told by colour alone: the edge indicator and a heavier label.
        if (selected) {
            Box(
                Modifier
                    .align(Alignment.CenterEnd)
                    .width(4.dp)
                    .height(40.dp)
                    .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                    .background(MaterialTheme.colorScheme.primary),
            )
        }
        Column(
            modifier = Modifier
                .align(Alignment.Center)
                .padding(horizontal = 8.dp, vertical = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            CompositionLocalProvider(LocalContentColor provides color) { icon() }
            Text(
                label,
                // The second non-colour signal: the selected label is SemiBold.
                style = MaterialTheme.typography.labelSmall.copy(
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                ),
                color = color,
                textAlign = TextAlign.Center,
                maxLines = 1,
            )
        }
    }
}
