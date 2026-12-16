package com.effyshopping.driver.mobile.features.account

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
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.presentation.DriverButton
import com.effyshopping.driver.mobile.core.presentation.DriverButtonStyle
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.core.presentation.DriverSkeletonText
import com.effyshopping.driver.mobile.features.documents.driverLegalLook
import com.effyshopping.driver.mobile.features.documents.openDriverLegalLink
import com.effyshopping.mobile.kit.legal.LegalDocsState
import com.effyshopping.mobile.kit.legal.LegalDocumentBody

/** 131: the privacy notice's section this page shows - one wording, the notice's own, readable offline. */
internal const val YOUR_DATA_SECTION = "Your account and data"

private val H2 = Regex("^## (.+)$")

/**
 * The text of one `## Title` section of a document, up to the next `## `; null when the document has no such section.
 * The notice links to itself in the words, so a section also reads well on its own.
 */
internal fun legalSection(body: String, title: String): String? {
    val lines = body.replace("\r\n", "\n").split("\n")
    val start = lines.indexOfFirst { H2.matchEntire(it)?.groupValues?.get(1)?.trim() == title }
    if (start < 0) return null
    val rest = lines.drop(start + 1)
    val end = rest.indexOfFirst { H2.matches(it) }.let { if (it < 0) rest.size else it }
    return rest.take(end).joinToString("\n").trim().ifEmpty { null }
}

/** The section to draw, or null while the phone's documents are read. Empty when the notice has no such section. */
internal fun yourDataText(state: LegalDocsState): String? = when (state) {
    LegalDocsState.Loading -> null
    is LegalDocsState.Ready -> state.documents.firstOrNull { it.slug == "driver-privacy" }?.let { legalSection(it.body, YOUR_DATA_SECTION) }.orEmpty()
}

/**
 * Account › Privacy and terms › Your account and data (131). Tells a driver (and a store reviewer looking for account
 * deletion) that Effy made the account, that it can't be deleted in the app, what is kept after they leave and for how
 * long, and how to ask for it to go sooner - in the privacy notice's own words.
 */
@Composable
fun YourDataScreen(
    onBack: () -> Unit,
    onOpenDocument: (String) -> Unit,
    documents: LegalDocsState,
    webSiteHost: String,
) {
    val text = yourDataText(documents)
    val slugs = (documents as? LegalDocsState.Ready)?.documents?.map { it.slug }?.toSet().orEmpty()
    val uriHandler = LocalUriHandler.current
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar(YOUR_DATA_SECTION, backLabel = "Account", onBack = onBack)
        when {
            // The page's own shape while the phone's documents are read: a few lines of text.
            text == null -> DriverLoading(label = "Loading") {
                Column(Modifier.fillMaxWidth().padding(DriverSize.gutter), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    repeat(3) { i ->
                        DriverSkeletonText(MaterialTheme.typography.bodyLarge, Modifier.fillMaxWidth())
                        DriverSkeletonText(MaterialTheme.typography.bodyLarge, Modifier.fillMaxWidth(), widthFraction = if (i == 2) 0.4f else 0.85f)
                    }
                }
            }
            text.isEmpty() -> Text(
                "Open the Driver Privacy Notice to read what Effy keeps after you leave.",
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.padding(DriverSize.gutter),
            )
            else -> Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter, vertical = 16.dp)) {
                LegalDocumentBody(
                    body = text,
                    look = driverLegalLook(),
                    slugsInSet = slugs,
                    webSiteHost = webSiteHost,
                    hasDocumentList = false,
                    onLink = { openDriverLegalLink(it, uriHandler, onOpenDocument) },
                )
                DriverButton(
                    "Read the Driver Privacy Notice",
                    onClick = { onOpenDocument("driver-privacy") },
                    style = DriverButtonStyle.Secondary,
                    modifier = Modifier.fillMaxWidth().padding(top = 24.dp),
                )
            }
        }
    }
}
