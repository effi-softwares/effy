package com.effyshopping.mobile.kit.avatar

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.graphics.ImageBitmap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.jetbrains.compose.resources.ExperimentalResourceApi
import org.jetbrains.compose.resources.decodeToImageBitmap

/**
 * The 800-pixel picture of [id] (2.5 MB once decoded), for the one avatar shown large; null until it is read, and when it
 * cannot be (the 256-pixel one stays). [read] is how the app reads a picture's bytes - its own resources. Only the last few
 * are kept decoded, so a page that shows one never holds them all.
 */
@Composable
fun rememberLargeAvatar(id: String, read: suspend (String) -> ByteArray): ImageBitmap? {
    // Kept FOR this id: a state that outlived it (produceState's does) would show the last person's picture until this one is read.
    val bitmap = remember(id) { mutableStateOf(LargeAvatars.kept(id)) }
    val reader by rememberUpdatedState(read)
    LaunchedEffect(id) { if (bitmap.value == null) bitmap.value = LargeAvatars.read(id, reader) }
    return bitmap.value
}

/** The last [KEPT] large pictures. Touched only on the main thread (composition and its effects); only decoding leaves it. */
private object LargeAvatars {
    private const val KEPT = 3
    private val recent = LinkedHashMap<String, ImageBitmap>()

    /** Read during composition, so it only reads. */
    fun kept(id: String): ImageBitmap? = recent[id]

    @OptIn(ExperimentalResourceApi::class)
    suspend fun read(id: String, bytes: suspend (String) -> ByteArray): ImageBitmap? = try {
        withContext(Dispatchers.Default) { bytes(id).decodeToImageBitmap() }.also {
            recent[id] = it
            while (recent.size > KEPT) recent.remove(recent.keys.first())
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }
}
