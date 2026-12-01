package com.effyshopping.customer.mobile.features.avatar.presentation

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.effyshopping.customer.mobile.features.avatar.domain.shownAvatar
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.allDrawableResources
import com.effyshopping.mobile.kit.avatar.rememberLargeAvatar
import org.jetbrains.compose.resources.ExperimentalResourceApi
import org.jetbrains.compose.resources.imageResource

/**
 * The customer, wherever they are shown: the avatar they chose, or the shopping bag until they have (the driver app's
 * `DriverPortrait`). No circle and no background: each picture is a cut-out. Decoration - whoever shows it says the name.
 */
@Composable
fun AvatarPicture(avatar: String?, size: Dp, modifier: Modifier = Modifier) {
    val shown = shownAvatar(avatar)
    Box(modifier.size(size).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        // Nothing is larger than it needs to be: a small place never decodes the large picture.
        val large = if (size > SMALL_UP_TO) largeAvatar(shown.id) else null
        Image(
            large ?: smallAvatar(shown.id), null,
            Modifier.fillMaxSize().graphicsLayer { scaleX = 1.1f; scaleY = 1.1f }, filterQuality = FilterQuality.Medium,
        )
    }
}

private val SMALL_UP_TO = 64.dp

/** 256 pixels: a small place, and the crowd. */
@OptIn(ExperimentalResourceApi::class)
@Composable
internal fun smallAvatar(id: String): ImageBitmap = imageResource(Res.allDrawableResources.getValue("avatar_$id"))

/** 800 pixels, for one shown large; null until read (mobile-kit keeps the last few decoded). */
@OptIn(ExperimentalResourceApi::class)
@Composable
internal fun largeAvatar(id: String): ImageBitmap? = rememberLargeAvatar(id) { Res.readBytes("files/avatars/$it.webp") }
