package com.effyshopping.customer.mobile.features.catalog.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil3.compose.AsyncImagePainter
import coil3.compose.SubcomposeAsyncImage
import coil3.compose.SubcomposeAsyncImageContent
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.presentation.EffyAppBar
import com.effyshopping.customer.mobile.core.presentation.EffyErrorState
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyShimmer
import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonBlock
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.core.presentation.EffySurface
import com.effyshopping.customer.mobile.core.presentation.LocalBarRoom
import com.effyshopping.customer.mobile.core.presentation.effyFrame
import com.effyshopping.customer.mobile.design.EffyStorefrontShape
import com.effyshopping.customer.mobile.features.catalog.domain.BrowseTarget
import com.effyshopping.customer.mobile.features.catalog.domain.Category
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_chevron_right
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.painterResource

/**
 * The category tree, one level per pushed page (101, FR-033): a department's aisles, an aisle's shelves, down to five levels.
 * Since 2026-12-02 a grid of pictures, three across - each category's own picture (staff set these), its icon when it has none -
 * with its name and how many products it holds; "All in …" is one row above them. A category with sub-categories opens the next
 * level; a leaf, or "All in …", opens Search scoped to it.
 */
@Composable
fun CategoryBrowseScreen(
    container: AppContainer,
    parentKey: String?,
    title: String,
    onLevel: (Category) -> Unit,
    onProducts: (Category) -> Unit,
) {
    val vm = viewModel(key = "browse:${parentKey.orEmpty()}") {
        CategoryBrowseViewModel(parentKey = parentKey, getCategories = { container.getCategories() })
    }
    val state by vm.state.collectAsState()

    Column(Modifier.fillMaxSize()) {
        EffyAppBar(title = title)
        when (val s = state) {
            CategoryBrowseUiState.Loading -> BrowseSkeleton()
            CategoryBrowseUiState.Error -> EffyErrorState(title = "Couldn't load the aisles", onRetry = vm::load)
            is CategoryBrowseUiState.Ready -> LazyVerticalGrid(
                columns = GridCells.Fixed(BrowseColumns),
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = EffySpacing.lg, end = EffySpacing.lg, top = EffySpacing.s, bottom = EffySpacing.xl + LocalBarRoom.current),
                horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
                verticalArrangement = Arrangement.spacedBy(EffySpacing.lg),
            ) {
                s.level.parent?.let { parent ->
                    item(key = "all", span = { GridItemSpan(maxLineSpan) }) {
                        AllInRow(name = parent.name, count = parent.productCount, onClick = { onProducts(parent) })
                    }
                }
                items(s.level.children, key = { it.key }) { c ->
                    val target = vm.targetOf(c)
                    AisleTile(
                        category = c,
                        onClick = {
                            when (target) {
                                is BrowseTarget.Level -> onLevel(c)
                                is BrowseTarget.Products -> onProducts(c)
                            }
                        },
                    )
                }
            }
        }
    }
}

private const val BrowseColumns = 3

/** "All in Dairy & eggs · 124": the whole level's products, one framed row above the grid. */
@Composable
private fun AllInRow(name: String, count: Int, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = EffySize.target)
            .clip(EffyStorefrontShape.control)
            .effyFrame(EffyStorefrontShape.control)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = EffySpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "All in $name",
            style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
        Text(" · $count", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Icon(painterResource(Res.drawable.lucide_chevron_right), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp))
    }
}

/** One category: its picture in a rounded square (its icon when it has none, or the picture fails), its name, its count. */
@Composable
private fun AisleTile(category: Category, onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth()
            .clip(EffyStorefrontShape.card)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = "${category.name}, ${category.productCount} products" },
    ) {
        Box(
            Modifier.fillMaxWidth().aspectRatio(1f).clip(EffyStorefrontShape.card).background(EffySurface.tint),
            contentAlignment = Alignment.Center,
        ) {
            val glyph: @Composable () -> Unit = {
                Icon(painterResource(categoryIcon(category.icon)), contentDescription = null, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(32.dp))
            }
            val url = category.imageUrl
            if (url.isNullOrBlank()) {
                glyph()
            } else {
                SubcomposeAsyncImage(model = url, contentDescription = null, modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Crop) {
                    val state by painter.state.collectAsState()
                    when (state) {
                        is AsyncImagePainter.State.Loading -> EffyShimmer(Modifier.fillMaxSize())
                        is AsyncImagePainter.State.Error -> glyph()
                        else -> SubcomposeAsyncImageContent()
                    }
                }
            }
        }
        Text(
            category.name,
            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Medium),
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = EffySpacing.s),
        )
        Text("${category.productCount} products", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** The level before it reads, in the grid's own shape: the "All in" row, then picture squares with a name and a count under each. */
@Composable
private fun BrowseSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(Modifier.fillMaxSize(), label = "Loading aisles") {
        Column(Modifier.fillMaxSize().padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s), verticalArrangement = Arrangement.spacedBy(EffySpacing.lg)) {
            EffySkeletonBlock(Modifier.fillMaxWidth().heightIn(min = EffySize.target), radius = EffyStorefrontShape.md)
            repeat(3) { r ->
                Row(horizontalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                    repeat(BrowseColumns) { c ->
                        Column(Modifier.weight(1f)) {
                            EffySkeletonBlock(Modifier.fillMaxWidth().aspectRatio(1f), radius = EffyStorefrontShape.lg)
                            EffySkeletonText(type.labelLarge, Modifier.fillMaxWidth().padding(top = EffySpacing.s), widthFraction = listOf(0.7f, 0.5f, 0.8f)[(r + c) % 3])
                            EffySkeletonText(type.bodySmall, Modifier.fillMaxWidth(), widthFraction = 0.55f)
                        }
                    }
                }
            }
        }
    }
}
