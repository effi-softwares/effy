package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.GenericShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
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
 * A category's picture (127), drawn whole. [size] is about how wide it is drawn and picks the copy to load (never the original).
 * No picture, or one that cannot be loaded, shows [glyph].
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

/** Fetches the copies [CategoryPicture] will ask for at [size], so pictures below the fold are ready when they scroll in. */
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

/**
 * The aisle well: a squircle, the same path as customer-web's `.sf-squircle`. Its corners curve about 11% in, so keep a
 * picture at least 12% from the edge.
 */
val CategoryWellShape: Shape = GenericShape { size, _ ->
    val w = size.width
    val h = size.height
    moveTo(w * 0.5f, 0f)
    cubicTo(w * SquircleNear, 0f, w, h * SquircleFar, w, h * 0.5f)
    cubicTo(w, h * SquircleNear, w * SquircleNear, h, w * 0.5f, h)
    cubicTo(w * SquircleFar, h, 0f, h * SquircleNear, 0f, h * 0.5f)
    cubicTo(0f, h * SquircleFar, w * SquircleFar, 0f, w * 0.5f, 0f)
    close()
}

private const val SquircleFar = 0.12f
private const val SquircleNear = 1f - SquircleFar

private const val PictureFadeMillis = 150
