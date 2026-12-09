package com.effyshopping.customer.mobile.features.legal.presentation

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.config.AppConfig
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.presentation.EffyGroup
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffyNavRow
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPage
import com.effyshopping.customer.mobile.core.presentation.EffyRowIcon
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_file_text
import com.effyshopping.customer.mobile.resources.lucide_info
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.legal.LegalDoc
import com.effyshopping.mobile.kit.legal.LegalDocsState
import com.effyshopping.mobile.kit.legal.LegalDocumentBody
import com.effyshopping.mobile.kit.legal.legalDate

/**
 * Legal & informational documents on mobile (128).
 *
 * The words are @effy/legal-content's Markdown - one source shared with the website - read from the newest set this phone
 * holds: the copy built into the app, replaced by a newer one published to the media CDN (`make legal-docs`) and kept for
 * offline. Drawn natively by mobile-kit's [LegalDocumentBody]. Two screens serve every document: an index that lists them
 * all (so none can be missed, including one published after this build), and a document screen for any slug.
 */

/** The `/legal` index - lists every document so a person (and a store reviewer) can find them all. */
@Composable
fun LegalIndexScreen(container: AppContainer) {
    val nav = container.navigator
    val state by container.legalDocuments.documents.collectAsState()
    LaunchedEffect(Unit) { container.legalDocuments.refresh() }
    // The Account pages' style (2026-12-01): captioned groups on the ground; the title is the Account row's.
    EffyPage(title = "Legal & policies") {
        val ready = state as? LegalDocsState.Ready
        if (ready == null) {
            IndexSkeleton()
            return@EffyPage
        }
        val open: (LegalDoc) -> Unit = { nav.push(CustomerNavKey.LegalDocument(it.slug)) }
        // 128 A: a guide (the help answers) is drawn by its own screen, never listed with the documents.
        val legal = ready.documents.filter { it.category == "legal" }
        val about = ready.documents.filter { it.category != "legal" && it.category != "guide" }
        if (legal.isNotEmpty()) {
            EffyGroup(caption = "Policies and agreements") {
                legal.forEach { doc ->
                    // 087 (Legal board) - each policy says when it last changed.
                    EffyNavRow(
                        doc.title,
                        leading = { EffyRowIcon(Res.drawable.lucide_file_text) },
                        supporting = "Updated ${legalDate(doc.effectiveDate)}",
                        onClick = { open(doc) },
                    )
                }
            }
        }
        if (about.isNotEmpty()) {
            // "info" first, then any category this build does not know (a document published after it).
            EffyGroup(caption = "About") {
                (about.filter { it.category == "info" } + about.filter { it.category != "info" }).forEach { doc ->
                    EffyNavRow(doc.title, leading = { EffyRowIcon(Res.drawable.lucide_info) }, onClick = { open(doc) })
                }
            }
        }
        // No "Delete account" here. Deletion is an action, not a document - it lives in
        // Account → Privacy & data → Delete account (which satisfies Apple 5.1.1(v) / Google).
    }
}

/** Renders any one document by slug, with its version and the day it took effect. */
@Composable
fun LegalDocumentScreen(container: AppContainer, slug: String) {
    val nav = container.navigator
    val documents = container.legalDocuments
    val state by documents.documents.collectAsState()
    // What this page shows is taken once, from the first loaded state, and kept: a newer set that arrives while it is
    // open shows the next time it is opened, never under the reader's eyes (FR-012). A plain holder, written at most once.
    val shown = remember(slug) { TakenDocument() }
    val ready = state as? LegalDocsState.Ready
    if (shown.value == null && ready != null) {
        shown.value = ready.documents.firstOrNull { it.slug == slug } to ready.documents.map { it.slug }.toSet()
    }
    LaunchedEffect(slug) { documents.refresh() }

    val uriHandler = LocalUriHandler.current
    val taken = shown.value
    val doc = taken?.first
    EffyPage(title = doc?.title ?: if (taken == null) "" else "Legal") {
        when {
            taken == null -> DocumentSkeleton()
            doc == null -> EffyNote("This document is not available.", icon = Res.drawable.lucide_info)
            else -> Column {
                Text(
                    "Version ${doc.version} · Effective ${legalDate(doc.effectiveDate)}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = EffySpacing.md),
                )
                LegalDocumentBody(
                    body = doc.body,
                    look = customerLegalLook(),
                    slugsInSet = taken.second,
                    webSiteHost = AppConfig.webSiteHost,
                    hasDocumentList = true,
                    isAppPage = ::isCustomerAppPage,
                    onLink = { target ->
                        openLegalLink(
                            target,
                            uriHandler,
                            onOpenDocument = { nav.push(CustomerNavKey.LegalDocument(it)) },
                            onOpenList = { nav.push(CustomerNavKey.LegalIndex) },
                            onOpenPage = { openCustomerAppPage(container, it) },
                        )
                    },
                )
            }
        }
    }
}

private class TakenDocument(var value: Pair<LegalDoc?, Set<String>>? = null)

/** The index's own shape while the phone's copies are read: both captions, and a row's title and date per bone. */
@Composable
private fun IndexSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(label = "Loading the documents") {
        Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.huge)) {
            listOf("Policies and agreements" to 5, "About" to 2).forEach { (caption, rows) ->
                Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                    Text(caption, style = type.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    repeat(rows) {
                        Column {
                            EffySkeletonText(type.bodyLarge, Modifier.fillMaxWidth(), widthFraction = 0.6f)
                            EffySkeletonText(type.bodySmall, Modifier.fillMaxWidth(), widthFraction = 0.3f)
                        }
                    }
                }
            }
        }
    }
}

/** A document's own shape while the phone's copies are read: the version line, then paragraphs. */
@Composable
private fun DocumentSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(label = "Loading the document") {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
            EffySkeletonText(type.labelMedium, Modifier.fillMaxWidth(), widthFraction = 0.45f)
            repeat(3) {
                Column {
                    EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth())
                    EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth())
                    EffySkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.6f)
                }
            }
        }
    }
}
