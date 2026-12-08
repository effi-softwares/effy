package com.effyshopping.customer.mobile.features.legal.presentation

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.text.TextStyle
import com.effyshopping.customer.mobile.core.config.AppConfig
import com.effyshopping.customer.mobile.core.presentation.EffyHairline
import com.effyshopping.mobile.design.EffySpacing
import com.effyshopping.mobile.kit.legal.LegalDocsState
import com.effyshopping.mobile.kit.legal.LegalDocumentLook
import com.effyshopping.mobile.kit.legal.LegalDocumentsRepository
import com.effyshopping.mobile.kit.legal.LegalLinkTarget
import com.effyshopping.mobile.kit.legal.LegalLinksText

/** The customer kit's spacing and hairline for a document (128): the shared renderer draws no line of its own. */
fun customerLegalLook(): LegalDocumentLook = LegalDocumentLook(
    blockGap = EffySpacing.s,
    headingTop = EffySpacing.lg,
    headingBottom = EffySpacing.xs,
    tableCellGap = EffySpacing.s,
    hairline = { EffyHairline(inset = false) },
)

/**
 * Where a link in a customer document goes (128): another document or the list inside the app, anything else to the
 * phone. A link the phone cannot open is let go - the words are still on screen.
 */
fun openLegalLink(
    target: LegalLinkTarget,
    uriHandler: UriHandler,
    onOpenDocument: (String) -> Unit,
    onOpenList: () -> Unit,
) {
    when (target) {
        is LegalLinkTarget.Document -> onOpenDocument(target.slug)
        LegalLinkTarget.DocumentList -> onOpenList()
        is LegalLinkTarget.Browser -> runCatching { uriHandler.openUri(target.url) }
        is LegalLinkTarget.Mail -> runCatching { uriHandler.openUri(target.uri) }
        LegalLinkTarget.None -> Unit
    }
}

/**
 * Words at a point of decision (sign-up, checkout, a product's allergen note) with working document links (128). A
 * document the phone holds opens in the app; before the phone's copies are read (a moment at launch) a link opens the
 * website instead.
 */
@Composable
fun CustomerLegalLinksText(
    markdown: String,
    documents: LegalDocumentsRepository,
    onOpenDocument: (String) -> Unit,
    modifier: Modifier = Modifier,
    onOpenList: () -> Unit = {},
    style: TextStyle = MaterialTheme.typography.bodySmall,
    color: Color = MaterialTheme.colorScheme.onSurfaceVariant,
) {
    val state by documents.documents.collectAsState()
    val slugs = (state as? LegalDocsState.Ready)?.documents?.map { it.slug }?.toSet() ?: emptySet()
    val uriHandler = LocalUriHandler.current
    LegalLinksText(
        markdown = markdown,
        slugsInSet = slugs,
        webSiteHost = AppConfig.webSiteHost,
        hasDocumentList = true,
        onLink = { openLegalLink(it, uriHandler, onOpenDocument, onOpenList) },
        modifier = modifier,
        style = style,
        color = color,
    )
}
