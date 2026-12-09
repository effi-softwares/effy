package com.effyshopping.driver.mobile.features.documents

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.presentation.DriverDivider
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverSkeletonText
import com.effyshopping.driver.mobile.core.presentation.DriverState
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_file_text
import com.effyshopping.mobile.kit.legal.LegalDoc
import com.effyshopping.mobile.kit.legal.LegalDocsState
import com.effyshopping.mobile.kit.legal.LegalDocumentBody
import com.effyshopping.mobile.kit.legal.LegalDocumentLook
import com.effyshopping.mobile.kit.legal.LegalDocumentsRepository
import com.effyshopping.mobile.kit.legal.LegalLinkTarget
import com.effyshopping.mobile.kit.legal.legalDate

/** The driver kit's spacing and hairline for a document (128): the shared renderer draws no line of its own. */
fun driverLegalLook(): LegalDocumentLook = LegalDocumentLook(
    blockGap = 12.dp,
    headingTop = 24.dp,
    headingBottom = 8.dp,
    tableCellGap = 8.dp,
    hairline = { DriverDivider() },
)

/**
 * One of the driver's documents - the privacy notice, the terms of use or the handbook (128) - drawn in the app, never
 * the browser. It opens at once with the newest copy the phone holds (offline too) and asks for a newer one; a newer one
 * shows the next time it is opened, never under the driver's eyes (FR-012). A link to another driver document opens it
 * here ([onOpenDocument]); anything else - a customer page, a website, an email - goes to the phone.
 */
@Composable
fun DriverDocumentScreen(
    slug: String,
    documents: LegalDocumentsRepository,
    webSiteHost: String,
    backLabel: String,
    onBack: () -> Unit,
    onOpenDocument: (String) -> Unit,
) {
    val state by documents.documents.collectAsState()
    // What this page shows is taken once, from the first loaded state, and kept: a refresh never rewrites an open page.
    // A plain holder, not state: it is written at most once, while composing, and `state` is what recomposes the page.
    val shown = remember(slug) { TakenDocument() }
    val ready = state as? LegalDocsState.Ready
    if (shown.value == null && ready != null) {
        shown.value = ready.documents.firstOrNull { it.slug == slug } to ready.documents.map { it.slug }.toSet()
    }
    LaunchedEffect(slug) { documents.refresh() }

    val uriHandler = LocalUriHandler.current
    val onLink: (LegalLinkTarget) -> Unit = { openDriverLegalLink(it, uriHandler, onOpenDocument) }

    val taken = shown.value
    val doc = taken?.first
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar(doc?.title ?: "", backLabel = backLabel, onBack = onBack)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter, vertical = 8.dp),
        ) {
            when {
                taken == null -> DocumentSkeleton()
                doc == null -> DriverState(
                    Res.drawable.lucide_file_text,
                    "This document is not available",
                    "Ask your manager or dispatch for a copy.",
                )
                else -> {
                    Text(
                        "Version ${doc.version} · Effective ${legalDate(doc.effectiveDate)}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(bottom = 12.dp),
                    )
                    LegalDocumentBody(
                        body = doc.body,
                        look = driverLegalLook(),
                        slugsInSet = taken.second,
                        webSiteHost = webSiteHost,
                        hasDocumentList = false,
                        onLink = onLink,
                        modifier = Modifier.padding(bottom = 24.dp),
                    )
                }
            }
        }
    }
}

/**
 * Where a link in a driver document goes: another driver document inside the app, a website or an email to the phone.
 * The driver app names no pages of its own and has no list of documents, so those links are words only.
 */
internal fun openDriverLegalLink(target: LegalLinkTarget, uriHandler: UriHandler, onOpenDocument: (String) -> Unit) {
    when (target) {
        is LegalLinkTarget.Document -> onOpenDocument(target.slug)
        is LegalLinkTarget.Browser -> runCatching { uriHandler.openUri(target.url) }
        is LegalLinkTarget.Mail -> runCatching { uriHandler.openUri(target.uri) }
        is LegalLinkTarget.AppPage, LegalLinkTarget.DocumentList, LegalLinkTarget.None -> Unit
    }
}

private class TakenDocument(var value: Pair<LegalDoc?, Set<String>>? = null)

/** The page's own shape while the phone's copies are read: the version line, then paragraphs. */
@Composable
private fun DocumentSkeleton() {
    val type = MaterialTheme.typography
    DriverLoading(label = "Loading the document") {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            DriverSkeletonText(type.labelMedium, Modifier.fillMaxWidth(), widthFraction = 0.45f)
            repeat(3) {
                Column {
                    DriverSkeletonText(type.bodyMedium, Modifier.fillMaxWidth())
                    DriverSkeletonText(type.bodyMedium, Modifier.fillMaxWidth())
                    DriverSkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.6f)
                }
            }
        }
    }
}
