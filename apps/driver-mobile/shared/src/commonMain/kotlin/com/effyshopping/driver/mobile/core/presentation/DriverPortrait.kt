package com.effyshopping.driver.mobile.core.presentation

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.features.avatar.domain.shownAvatar
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.allDrawableResources
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.ExperimentalResourceApi
import org.jetbrains.compose.resources.imageResource
import com.effyshopping.mobile.kit.avatar.rememberLargeAvatar

/**
 * The driver, wherever they are shown (125): the avatar they chose, or the parcel box until they have. [quiet] is someone who
 * cannot be chosen right now; [badge] is a small glyph on the edge (a lock). Decoration: whoever shows it says the name.
 */
@Composable
fun DriverPortrait(avatar: String?, size: Dp, modifier: Modifier = Modifier, quiet: Boolean = false, badge: DrawableResource? = null) {
    val scheme = MaterialTheme.colorScheme
    val shown = shownAvatar(avatar)
    Box(modifier.size(size).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        // Nothing is larger than it needs to be: a list of drivers never decodes the large pictures.
        val large = if (size > SMALL_UP_TO) largeAvatar(shown.id) else null
        Image(
            large ?: smallAvatar(shown.id), null,
            Modifier.fillMaxSize().graphicsLayer { scaleX = 1.1f; scaleY = 1.1f; alpha = if (quiet) 0.45f else 1f }, filterQuality = FilterQuality.Medium,
        )
        badge?.let {
            Box(
                Modifier.align(Alignment.BottomEnd).offset(size * 0.06f, size * 0.06f).size(size * 0.36f).clip(CircleShape).background(scheme.background).padding(size * 0.035f)
                    .clip(CircleShape).background(EffyRoles.problemFill),
                contentAlignment = Alignment.Center,
            ) { DriverIcon(it, size = size * 0.17f, tint = EffyRoles.onProblemFill) }
        }
    }
}

private val SMALL_UP_TO = 64.dp

/** 256 pixels: a list, and the crowd. */
@OptIn(ExperimentalResourceApi::class)
@Composable
fun smallAvatar(id: String): ImageBitmap = imageResource(Res.allDrawableResources.getValue("avatar_$id"))

/** 800 pixels, for one shown large; null until read (mobile-kit keeps the last few decoded). */
@OptIn(ExperimentalResourceApi::class)
@Composable
fun largeAvatar(id: String): ImageBitmap? = rememberLargeAvatar(id) { Res.readBytes("files/avatars/$it.webp") }
