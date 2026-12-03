package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import coil3.request.ImageRequest
import coil3.request.crossfade
import com.effyshopping.customer.mobile.core.image.pictureUrl

/**
 * A category's picture (127): a 3D cut-out with a clear background, drawn WHOLE ([ContentScale.Fit]) in the box [modifier]
 * gives it, over the well its caller draws - never cropped, never clipped by the well, so a picture may sit a little proud of a
 * round well. [size] is about how wide it is drawn: it picks the copy to load.
 *
 * Fast by construction: it loads the smallest copy at least [size] wide (`pictureUrl`), never the original; the well is already
 * drawn while it loads, so nothing jumps and nothing shimmers; it fades in only when it came from the network (Coil skips the
 * fade for a memory hit); and a picture that cannot be loaded shows [glyph] instead. No picture at all shows [glyph].
 */
@Composable
fun CategoryPicture(
    imageUrl: String?,
    imageWidths: List<Int>,
    size: Dp,
    glyph: @Composable () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (imageUrl.isNullOrBlank()) {
        Box(modifier, contentAlignment = Alignment.Center) { glyph() }
        return
    }
    val px = with(LocalDensity.current) { size.roundToPx() }
    val url = remember(imageUrl, imageWidths, px) { pictureUrl(imageUrl, imageWidths, px) }
    val context = LocalPlatformContext.current
    val request = remember(url, context) { ImageRequest.Builder(context).data(url).crossfade(PictureFadeMillis).build() }
    var failed by remember(url) { mutableStateOf(false) }
    Box(modifier, contentAlignment = Alignment.Center) {
        if (failed) {
            glyph()
        } else {
            AsyncImage(
                model = request,
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxSize(),
                onError = { failed = true },
            )
        }
    }
}

/**
 * Fetches pictures before they are drawn (127): a level's category pictures are asked for as soon as the level is shown, so the
 * ones below the fold are on the phone by the time they scroll in. Each is the copy [CategoryPicture] would ask for at [size], so
 * the later draw is a cache hit. Re-runs only when the list changes.
 */
@Composable
fun PrefetchPictures(pictures: List<Pair<String?, List<Int>>>, size: Dp) {
    val context = LocalPlatformContext.current
    val px = with(LocalDensity.current) { size.roundToPx() }
    val urls = remember(pictures, px) {
        pictures.mapNotNull { (url, widths) -> url?.takeIf { it.isNotBlank() }?.let { pictureUrl(it, widths, px) } }.distinct()
    }
    LaunchedEffect(urls, context) {
        if (urls.isEmpty()) return@LaunchedEffect
        val loader = SingletonImageLoader.get(context)
        urls.forEach { loader.enqueue(ImageRequest.Builder(context).data(it).build()) }
    }
}

/** Short: long enough to soften the arrival, short enough never to feel like waiting. */
private const val PictureFadeMillis = 150
