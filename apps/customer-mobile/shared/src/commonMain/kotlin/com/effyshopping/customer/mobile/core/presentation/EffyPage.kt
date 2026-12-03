package com.effyshopping.customer.mobile.core.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.DrawableResource
import org.jetbrains.compose.resources.painterResource

/*
 * The pages under Account (2026-12-01, the driver app's style): one way to lay a page out.
 *
 *  - The bar: back and a centred title ([EffyAppBar]).
 *  - A page about one thing opens with it, large and centred ([EffyPageHero]) - as Account opens with the customer.
 *  - Nothing boxed: lists are rows on the ground with hairlines between them, under a small caption ([EffyGroup]); a
 *    note is a line with a glyph ([EffyNote]), never a tinted panel.
 *  - A form's one action is pinned at the bottom ([EffyPage]'s `footer`), so it never scrolls away.
 */

/**
 * A page under Account: the bar, then [content] scrolling in the gutter with room between its parts, then [footer] - the
 * page's one action - pinned ([EffyPinnedBar]). A page whose content scrolls itself (a long list) uses [EffyAppBar] and
 * its own list instead.
 */
@Composable
fun EffyPage(
    title: String,
    modifier: Modifier = Modifier,
    footer: (@Composable ColumnScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier.fillMaxSize()) {
        EffyAppBar(title = title)
        EffyPageContent(Modifier.weight(1f), content)
        if (footer != null) EffyPinnedBar(content = footer)
    }
}

/**
 * [EffyPage]'s body alone, for a page that is sometimes a loading or error state (those fill the page, which a scrolling
 * column cannot give them): [content] scrolling in the gutter, its parts spaced as every page's are.
 */
@Composable
fun EffyPageContent(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().verticalScroll(rememberScrollState())
            .padding(horizontal = EffySpacing.lg).padding(top = EffySpacing.md, bottom = EffySpacing.xl + LocalBarRoom.current),
        verticalArrangement = Arrangement.spacedBy(EffySpacing.xl + EffySpacing.s),
        content = content,
    )
}

/**
 * What a page is about, large and centred: a glyph in a circle, a 28sp title, and up to two quiet lines. The heading of the
 * page for a screen reader.
 */
@Composable
fun EffyPageHero(
    title: String,
    modifier: Modifier = Modifier,
    icon: DrawableResource? = null,
    iconTint: Color = Color.Unspecified,
    body: String? = null,
    detail: String? = null,
    titleColor: Color = Color.Unspecified,
) {
    EffyPageHero(modifier, icon, iconTint, body, detail) {
        Text(
            title,
            fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.5).sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
            color = titleColor,
            modifier = Modifier.semantics { heading() },
        )
    }
}

/** The same, with a title of the page's own drawing (a number that rolls when it changes) in [EffyPageHeroTitle]'s type. */
@Composable
fun EffyPageHero(
    modifier: Modifier = Modifier,
    icon: DrawableResource? = null,
    iconTint: Color = Color.Unspecified,
    body: String? = null,
    detail: String? = null,
    title: @Composable () -> Unit,
) {
    Column(
        modifier.fillMaxWidth().padding(top = EffySpacing.md),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        if (icon != null) {
            Box(
                Modifier.padding(bottom = 10.dp).size(64.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painterResource(icon), contentDescription = null, modifier = Modifier.size(28.dp),
                    tint = if (iconTint == Color.Unspecified) MaterialTheme.colorScheme.onSurface else iconTint,
                )
            }
        }
        title()
        body?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center) }
        detail?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 4.dp))
        }
    }
}

/** The hero title's type: 28sp bold, tight - the Account page's name. */
val EffyPageHeroTitle: androidx.compose.ui.text.TextStyle
    get() = androidx.compose.ui.text.TextStyle(fontSize = 28.sp, lineHeight = 34.sp, letterSpacing = (-0.5).sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)

/** A note: a quiet line with a glyph - never a tinted box (the driver app's rule). */
@Composable
fun EffyNote(text: String, modifier: Modifier = Modifier, icon: DrawableResource? = null) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(EffySpacing.s), verticalAlignment = Alignment.Top) {
        if (icon != null) {
            Icon(
                painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 2.dp).size(16.dp),
            )
        }
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
