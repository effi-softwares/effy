package com.effyshopping.customer.mobile.features.catalog.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyShape
import com.effyshopping.customer.mobile.core.presentation.EffyRows
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import org.jetbrains.compose.resources.painterResource
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.animation.AnimatedContent
import com.effyshopping.customer.mobile.resources.lucide_copy
import com.effyshopping.customer.mobile.resources.lucide_check
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyMinTouchTarget
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffyTextLink
import com.effyshopping.customer.mobile.core.presentation.EffySecondaryButton
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.effyshopping.customer.mobile.resources.lucide_info
import com.effyshopping.customer.mobile.core.presentation.EffyPinnedBar
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.unit.sp
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.customer.mobile.core.presentation.EffyPrimaryButton
import com.effyshopping.mobile.kit.ui.EffyPullToRefresh
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.ProductImage
import com.effyshopping.customer.mobile.features.catalog.domain.Promotion
import com.effyshopping.mobile.design.EffyBanner
import com.effyshopping.mobile.design.EffyRadius
import com.effyshopping.mobile.design.EffySpacing

/**
 * The promotion detail, where a banner tap leads: the promotion's own message in full (code, terms), with
 * the store one tap further on. A sectioned page with detail rows; the artwork at the banner's locked
 * [EffyBanner.ratio], so the shopper sees the picture staff approved, uncropped.
 */
@Composable
fun PromotionScreen(
    container: AppContainer,
    promotionId: String,
    onBack: () -> Unit,
    onBrowse: () -> Unit,
    onCart: () -> Unit,
) {
    val vm = viewModel(key = promotionId) {
        PromotionViewModel(promotionId = promotionId, getPromotion = container.getPromotion)
    }
    val state by vm.state.collectAsState()
    val justCopied by vm.justCopied.collectAsState()

    Column(modifier = Modifier.fillMaxSize()) {
        EffyAppBar(title = "Offer", onBack = onBack)

        when (val s = state) {
            PromotionUiState.Loading -> PromotionSkeleton()

            // NO "Try again" here, and that is the whole reason this state is separate from [Failed].
            // The promotion is genuinely gone; retrying would fail forever, and inviting it would keep
            // a shopper waiting for a discount that is not coming.
            PromotionUiState.Unavailable ->
                PromotionMessage(
                    title = "This offer has ended",
                    body = "It may have expired or been fully claimed. There may be others on the home screen.",
                    action = "Browse products",
                    onAction = onBrowse,
                )

            PromotionUiState.Failed ->
                PromotionMessage(
                    title = "We couldn’t load this offer",
                    body = "Check your connection and try again.",
                    action = "Try again",
                    onAction = vm::load,
                )

            is PromotionUiState.Ready -> PromotionBody(
                promotion = s.promotion,
                justCopied = justCopied,
                onCopied = vm::onCodeCopied,
                onRefresh = vm::refresh,
                onBrowse = onBrowse,
                onCart = onCart,
            )
        }
    }
}

/** The offer before it reads, in its own shape: the artwork, the title, the code ticket, the terms rows with their fixed words. */
@Composable
private fun PromotionSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(Modifier.fillMaxSize(), label = "Loading the offer") {
        Column(
            Modifier.fillMaxSize().padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.s),
            verticalArrangement = Arrangement.spacedBy(EffySpacing.lg),
        ) {
            EffySkeletonBlock(Modifier.fillMaxWidth().aspectRatio(EffyBanner.ratio), shape = EffyShape.banner)
            Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.xs)) {
                EffySkeletonText(type.headlineMedium, Modifier.fillMaxWidth(), widthFraction = 0.75f)
                EffySkeletonText(type.bodyLarge, Modifier.fillMaxWidth(), widthFraction = 0.55f)
            }
            EffySkeletonBlock(Modifier.fillMaxWidth().height(76.dp), shape = EffyShape.card)
            EffyRows {
                listOf("Conditions", "Availability").forEach { label ->
                    Row(Modifier.fillMaxWidth().padding(vertical = EffySpacing.md), horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                        Text(label, Modifier.weight(1f), style = type.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        EffySkeletonText(type.bodyMedium, Modifier.weight(1f), widthFraction = 0.8f)
                    }
                }
            }
        }
    }
}

@Composable
private fun PromotionBody(
    promotion: Promotion,
    justCopied: Boolean,
    onCopied: () -> Unit,
    onRefresh: suspend () -> Unit,
    onBrowse: () -> Unit,
    onCart: () -> Unit,
) {
    // `LocalClipboardManager` is deprecated in favour of the suspending `LocalClipboard`, which is
    // used deliberately anyway: the replacement's `ClipEntry` has no common-source factory in Compose
    // Multiplatform 1.11.1 (`withPlainText` lives in `iosMain`), so taking it would mean an
    // expect/actual pair on both platforms to copy one string. The deprecation is warning level.
    @Suppress("DEPRECATION")
    val clipboard = LocalClipboardManager.current

    // The Account pages' style (2026-12-02): the artwork in the page's margins, the title, the code as a ticket with Copy inside
    // it, the terms as rows, how to use it as one note - and the way on pinned at the bottom.
    Column(Modifier.fillMaxSize()) {
        EffyPullToRefresh(onRefresh = onRefresh, modifier = Modifier.weight(1f).fillMaxWidth()) {
            Column(
                modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.s, bottom = EffySpacing.xl),
                verticalArrangement = Arrangement.spacedBy(EffySpacing.lg),
            ) {
                if (promotion.imageUrl != null) PromotionArtwork(imageUrl = promotion.imageUrl)

                Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.xs)) {
                    Text(promotion.title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.semantics { heading() })
                    if (!promotion.subtitle.isNullOrBlank()) {
                        Text(promotion.subtitle, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }

                // The code: the reason a shopper opened this screen, copyable rather than something to memorise and retype - a
                // mistyped code reads as a refused offer, and they blame the offer.
                CodeTicket(
                    code = promotion.code,
                    justCopied = justCopied,
                    onCopy = {
                        clipboard.setText(AnnotatedString(promotion.code))
                        onCopied()
                    },
                )

                // 087 (Offer board) - the terms as two rows with a hairline between (no box).
                EffyRows {
                    DetailRow(label = "Conditions", value = promotion.terms ?: "No minimum spend")
                    DetailRow(label = "Availability", value = promotion.validity ?: "No end date")
                }

                EffyNote(
                    "Add what you want to your cart, then enter this code in the cart to apply the discount before you check out.",
                    icon = Res.drawable.lucide_info,
                )
            }
        }
        EffyPinnedBar {
            EffyPrimaryButton(label = "Browse products", onClick = onBrowse)
            EffySecondaryButton("Go to cart", onClick = onCart)
        }
    }
}

/**
 * The code as a ticket: a dashed edge round "Your code" and the code, with Copy inside it - "Copied" with a tick for a moment
 * after (087 Offer board), the label change animated.
 */
@Composable
private fun CodeTicket(code: String, justCopied: Boolean, onCopy: () -> Unit) {
    val edge = MaterialTheme.colorScheme.outline
    Row(
        Modifier.fillMaxWidth()
            .drawBehind {
                val stroke = 1.5.dp.toPx()
                // The card's continuous corner, dashed: the ticket is the same shape as every panel around it.
                val outline = EffyShape.card.createOutline(Size(size.width - stroke, size.height - stroke), layoutDirection, this)
                translate(stroke / 2, stroke / 2) {
                    drawOutline(outline, color = edge, style = Stroke(width = stroke, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))))
                }
            }
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Column(Modifier.weight(1f)) {
            Text("Your code", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(code, style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp))
        }
        AnimatedContent(targetState = justCopied, label = "copied") { copied ->
            EffySecondaryButton(
                if (copied) "Copied" else "Copy",
                onClick = onCopy,
                modifier = Modifier.width(120.dp),
                leading = { Icon(painterResource(if (copied) Res.drawable.lucide_check else Res.drawable.lucide_copy), contentDescription = null, modifier = Modifier.size(16.dp)) },
            )
        }
    }
}

/**
 * The artwork, at the same locked ratio and maximum width the banner uses - so the picture is the one
 * the operator approved, at the one shape the platform accepts, and a tablet gets no promotional slab.
 * No scrim: nothing is drawn over it here, so nothing needs protecting from it.
 */
@Composable
private fun PromotionArtwork(imageUrl: String) {
    BoxWithConstraints(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        val width = if (maxWidth <= EffyBanner.maxRenderWidth) maxWidth else EffyBanner.maxRenderWidth
        Box(
            modifier = Modifier
                .width(width)
                .aspectRatio(EffyBanner.ratio)
                .clip(EffyShape.banner)
                .background(EffySurface.tint),
        ) {
            // An empty name, not the title. The heading directly below is this promotion's
            // accessible name; labelling the artwork too would make a screen reader announce the same
            // offer twice, once as a picture. The artwork carries no information the text does not.
            ProductImage(imageUrl, "", modifier = Modifier.matchParentSize())
        }
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.md)
            // One announcement per row: a screen reader reading "Conditions" and "On orders over
            // $30.00" as two unrelated fragments loses the fact that one qualifies the other.
            .semantics(mergeDescendants = true) { contentDescription = "$label: $value" },
        horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
    ) {
        Text(
            label,
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            value,
            modifier = Modifier.weight(2f),
            style = MaterialTheme.typography.bodyMedium,
            textAlign = TextAlign.End,
        )
    }
}

@Composable
private fun PromotionMessage(title: String, body: String, action: String, onAction: () -> Unit) {
    Box(Modifier.fillMaxSize().padding(EffySpacing.xl), contentAlignment = Alignment.Center) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(EffySpacing.md),
        ) {
            Text(title, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
            Text(
                body,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            EffyPrimaryButton(action, onClick = onAction)
        }
    }
}
