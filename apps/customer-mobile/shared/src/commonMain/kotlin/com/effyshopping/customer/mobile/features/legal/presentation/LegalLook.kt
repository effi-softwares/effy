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
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.config.AppConfig
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.session.SessionState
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
 * 128 A: the shopper's own pages a document link may open in the app, by the website address the document names (the
 * help answers point at them). Any other address is words only in the app.
 */
fun customerAppPage(path: String): CustomerNavKey? = when {
    path == "/orders" -> CustomerNavKey.Orders
    path.startsWith("/orders/") -> path.removePrefix("/orders/").takeIf { it.isNotEmpty() && '/' !in it }?.let { CustomerNavKey.OrderDetail(it) }
    path == "/addresses" -> CustomerNavKey.AddressBook
    path == "/account/points" -> CustomerNavKey.Points
    path == "/account/payment" -> CustomerNavKey.PaymentMethods
    path == "/account/security" -> CustomerNavKey.Security
    path == "/account/privacy" -> CustomerNavKey.Privacy
    path == "/delete-account" -> CustomerNavKey.DeleteAccount
    path == "/help" -> CustomerNavKey.Faqs
    else -> null
}

/**
 * Opens one of the shopper's own pages from a document link. Help is anyone's; every other page is the shopper's, so a
 * guest signs in first and lands on it.
 */
fun openCustomerAppPage(container: AppContainer, path: String) {
    val key = customerAppPage(path) ?: return
    val nav = container.navigator
    val signedIn = container.session.state.value is SessionState.Authenticated
    when {
        key == CustomerNavKey.Faqs -> nav.push(key)
        !signedIn -> nav.push(CustomerNavKey.SignIn(returnTo = key))
        key == CustomerNavKey.Orders -> nav.openOrders()
        else -> nav.push(key)
    }
}

/**
 * Where a link in a customer document goes (128): another document, the list or (128 A) one of the shopper's own pages
 * inside the app, anything else to the phone. A link the phone cannot open is let go - the words are still on screen.
 */
fun openLegalLink(
    target: LegalLinkTarget,
    uriHandler: UriHandler,
    onOpenDocument: (String) -> Unit,
    onOpenList: () -> Unit,
    onOpenPage: (String) -> Unit = {},
) {
    when (target) {
        is LegalLinkTarget.Document -> onOpenDocument(target.slug)
        LegalLinkTarget.DocumentList -> onOpenList()
        is LegalLinkTarget.AppPage -> onOpenPage(target.path)
        is LegalLinkTarget.Browser -> runCatching { uriHandler.openUri(target.url) }
        is LegalLinkTarget.Mail -> runCatching { uriHandler.openUri(target.uri) }
        LegalLinkTarget.None -> Unit
    }
}

/** The test [LegalDocumentBody]'s `isAppPage` takes in the customer app. */
fun isCustomerAppPage(path: String): Boolean = customerAppPage(path) != null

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
