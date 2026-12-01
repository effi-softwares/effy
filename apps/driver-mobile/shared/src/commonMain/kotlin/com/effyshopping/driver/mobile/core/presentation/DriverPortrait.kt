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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.driver.mobile.core.theme.EffyRoles
import com.effyshopping.driver.mobile.features.avatar.domain.knownAvatar
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.allDrawableResources
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.ExperimentalResourceApi
import org.jetbrains.compose.resources.decodeToImageBitmap
import org.jetbrains.compose.resources.imageResource

/**
 * The driver, wherever they are shown (125): the avatar they chose, or their initials in a circle until they have chosen.
 * [quiet] is someone who cannot be chosen right now; [badge] is a small glyph on the edge (a lock). Decoration: whoever
 * shows it says the name.
 */
@Composable
fun DriverPortrait(avatar: String?, initials: String, size: Dp, modifier: Modifier = Modifier, quiet: Boolean = false, badge: DrawableResource? = null) {
    val scheme = MaterialTheme.colorScheme
    val known = knownAvatar(avatar)
    Box(modifier.size(size).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        if (known != null) {
            // Nothing is larger than it needs to be: a list of drivers never decodes the large pictures.
            val large = if (size > SMALL_UP_TO) rememberLargeAvatar(known.id) else null
            Image(
                large ?: smallAvatar(known.id), null,
                Modifier.fillMaxSize().graphicsLayer { scaleX = 1.1f; scaleY = 1.1f; alpha = if (quiet) 0.45f else 1f }, filterQuality = FilterQuality.Medium,
            )
        } else {
            Box(Modifier.fillMaxSize().clip(CircleShape).background(if (quiet) scheme.surfaceVariant else EffyRoles.primaryMuted), contentAlignment = Alignment.Center) {
                Text(initials, fontSize = (size.value * 0.36f).sp, fontWeight = FontWeight.SemiBold, color = if (quiet) scheme.onSurfaceVariant else EffyRoles.link)
            }
        }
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

/** 256 pixels: a list, and the crowd. A 1 by 1 picture for the moment it is being read. */
@OptIn(ExperimentalResourceApi::class)
@Composable
fun smallAvatar(id: String): ImageBitmap = imageResource(Res.allDrawableResources.getValue("avatar_$id"))

/** 800 pixels, 2.5 MB once decoded: only for one shown large, and only the last few are kept. Null until it is read. */
@Composable
fun rememberLargeAvatar(id: String): ImageBitmap? {
    val bitmap by produceState(LargeAvatars.kept(id), id) { value = LargeAvatars.kept(id) ?: LargeAvatars.read(id) }
    return bitmap
}

private object LargeAvatars {
    private const val KEPT = 3
    private val recent = LinkedHashMap<String, ImageBitmap>()

    fun kept(id: String): ImageBitmap? = recent[id]

    /** On the main thread but for the decoding itself, so [recent] needs no lock. */
    @OptIn(ExperimentalResourceApi::class)
    suspend fun read(id: String): ImageBitmap? = try {
        withContext(Dispatchers.Default) { Res.readBytes("files/avatars/$id.webp").decodeToImageBitmap() }.also {
            recent[id] = it
            while (recent.size > KEPT) recent.remove(recent.keys.first())
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null // the small one stays
    }
}
