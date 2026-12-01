package com.effyshopping.customer.mobile.features.legal.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyGroup
import com.effyshopping.customer.mobile.core.presentation.EffyNote
import com.effyshopping.customer.mobile.core.presentation.EffyPage
import com.effyshopping.customer.mobile.core.presentation.EffyRowIcon
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.customer.mobile.resources.lucide_file_text
import com.effyshopping.customer.mobile.resources.lucide_info
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.presentation.EffyNavRow
import com.effyshopping.customer.mobile.features.legal.generated.LEGAL_DOCUMENTS
import com.effyshopping.mobile.design.EffySpacing

/**
 * Legal & informational documents on mobile.
 *
 * The content is generated from @effy/legal-content (`LegalContent.kt`) - one source of truth shared
 * with the web storefront - and rendered natively by [LegalDocumentBody]. Two screens serve all
 * documents: an index that lists every one (so none can be missed), and a generic document screen
 * that renders any slug (Privacy, Terms, Refunds, Delivery, Promotions, Food safety, Cookies,
 * Acceptable use, eula, Acknowledgements, About).
 */

/** The `/legal` index - lists every document so a person (and a store reviewer) can find them all. */
@Composable
fun LegalIndexScreen(container: AppContainer) {
    val nav = container.navigator
    val documents = LEGAL_DOCUMENTS.sortedBy { it.order }
    // The Account pages' style (2026-12-01): captioned groups on the ground; the title is the Account row's.
    EffyPage(title = "Legal & policies") {
        EffyGroup(caption = "Policies and agreements") {
            documents.filter { it.category == "legal" }.forEach { doc ->
                // 087 (Legal board) - each policy says when it last changed.
                EffyNavRow(
                    doc.title,
                    leading = { EffyRowIcon(Res.drawable.lucide_file_text) },
                    supporting = "Updated ${legalDate(doc.effectiveDate)}",
                    onClick = { nav.push(CustomerNavKey.LegalDocument(doc.slug)) },
                )
            }
        }
        EffyGroup(caption = "About") {
            documents.filter { it.category == "info" }.forEach { doc ->
                EffyNavRow(doc.title, leading = { EffyRowIcon(Res.drawable.lucide_info) }, onClick = { nav.push(CustomerNavKey.LegalDocument(doc.slug)) })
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
    val doc = LEGAL_DOCUMENTS.firstOrNull { it.slug == slug }
    EffyPage(title = doc?.title ?: "Legal") {
        if (doc == null) {
            EffyNote("This document is not available.", icon = Res.drawable.lucide_info)
            return@EffyPage
        }
        Column {
            Text(
                "Version ${doc.currentVersion} · Effective ${legalDate(doc.effectiveDate)}",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(bottom = EffySpacing.md),
            )
            LegalDocumentBody(
                body = doc.body,
                onNavigateSlug = { nav.push(CustomerNavKey.LegalDocument(it)) },
            )
        }
    }
}

/** "2026-08-13" → "13 Aug 2026". Anything not in that shape is shown as given. */
internal fun legalDate(iso: String): String {
    val parts = iso.split("-")
    val month = parts.getOrNull(1)?.toIntOrNull()
    val day = parts.getOrNull(2)?.toIntOrNull()
    if (parts.size != 3 || month == null || day == null || month !in 1..12) return iso
    val names = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    return "$day ${names[month - 1]} ${parts[0]}"
}
