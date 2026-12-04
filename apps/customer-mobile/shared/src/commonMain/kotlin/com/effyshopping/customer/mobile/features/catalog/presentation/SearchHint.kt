package com.effyshopping.customer.mobile.features.catalog.presentation

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.presentation.effyMotionFull
import kotlinx.coroutines.delay
import kotlin.random.Random

/**
 * What Home's search suggests, one at a time: "Search “milk”", then "Search “bread”"… Everyday things first, a few from the
 * other aisles so the shopper learns Effy is more than groceries. Words only - a tap still opens an empty search.
 */
internal val SearchHints = listOf(
    "milk", "bread", "eggs", "bananas", "avocados", "coffee", "chicken", "pasta", "basmati rice", "cheddar",
    "Greek yoghurt", "cherry tomatoes", "olive oil", "dark chocolate", "orange juice", "strawberries", "ice cream",
    "sourdough", "salmon", "baby spinach", "dish soap", "toilet paper", "sparkling water", "phone charger",
)

/** How long each hint stays. */
private const val HintMillis = 3_000L

/**
 * "Search “milk”" - the word "Search" stays put and only the thing in quotes changes, every [HintMillis]: the old one slides up
 * and out as the next rises in (a plain fade under reduced motion, a swap under none). Starts at a random hint, so Home does not
 * always open on "milk". Stops when it leaves the screen. Not announced: the caller gives its control one name, "Search".
 */
@Composable
internal fun RotatingSearchHint(style: TextStyle, modifier: Modifier = Modifier) {
    var index by rememberSaveable { mutableIntStateOf(Random.nextInt(SearchHints.size)) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(HintMillis)
            index = (index + 1) % SearchHints.size
        }
    }
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    val full = effyMotionFull()
    val duration = effyDuration(EffyStorefrontMotion.StandardMillis + 100)
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Text("Search ", style = style, color = muted, maxLines = 1)
        AnimatedContent(
            targetState = index,
            transitionSpec = {
                val change: ContentTransform = if (full) {
                    (slideInVertically(tween(duration)) { it } + fadeIn(tween(duration))) togetherWith
                        (slideOutVertically(tween(duration)) { -it } + fadeOut(tween(duration / 2)))
                } else {
                    fadeIn(tween(duration)) togetherWith fadeOut(tween(duration))
                }
                change.using(SizeTransform(clip = true))
            },
            contentAlignment = Alignment.CenterStart,
            label = "searchHint",
        ) { i ->
            Text(
                "“${SearchHints[i]}”",
                style = style,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
