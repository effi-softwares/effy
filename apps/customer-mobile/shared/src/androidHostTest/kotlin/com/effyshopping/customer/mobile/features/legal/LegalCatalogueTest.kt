package com.effyshopping.customer.mobile.features.legal

import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.features.help.presentation.helpTopics
import com.effyshopping.customer.mobile.features.legal.presentation.customerAppPage
import com.effyshopping.customer.mobile.features.legal.presentation.isCustomerAppPage
import com.effyshopping.mobile.kit.legal.DecodedLegalDocuments
import com.effyshopping.mobile.kit.legal.LegalDocsState
import com.effyshopping.mobile.kit.legal.LegalBlock
import com.effyshopping.mobile.kit.legal.LegalDocumentSet
import com.effyshopping.mobile.kit.legal.LegalLinkTarget
import com.effyshopping.mobile.kit.legal.LegalRun
import com.effyshopping.mobile.kit.legal.decodeLegalDocumentSet
import com.effyshopping.mobile.kit.legal.legalLinkTarget
import com.effyshopping.mobile.kit.legal.parseLegalMarkdown
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue

/**
 * 128: the copy built into the customer app (`files/legal-documents.json`, written by `legal:gen`) - every customer
 * document, real prose the app can draw, links that resolve, and no driver document. A host test, because it reads the
 * resource file from the source tree.
 */
class LegalCatalogueTest {

    private val requiredSlugs = listOf(
        "privacy-policy", "terms-of-service", "refunds-returns", "delivery-policy",
        "promotions-terms", "food-safety-allergens", "cookies-tracking", "acceptable-use",
        "eula", "about", "help", "open-source-licences",
    )

    private val set: LegalDocumentSet by lazy {
        val relative = "src/commonMain/composeResources/files/legal-documents.json"
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        var text: String? = null
        while (dir != null && text == null) {
            text = listOf(File(dir, relative), File(dir, "shared/$relative")).firstOrNull { it.isFile }?.readText()
            dir = dir.parentFile
        }
        val decoded = decodeLegalDocumentSet(text ?: error("the customer app's built-in documents ($relative) were not found"), "customer")
        assertIs<DecodedLegalDocuments.Ok>(decoded, "the built-in copy decodes as the customer's")
        decoded.set
    }

    private val docs get() = set.documents

    @Test
    fun theBuiltInCopyIsTheCustomersAtRevisionZero() {
        assertEquals("customer", set.audience)
        assertEquals(0L, set.revision, "the built-in copy is revision 0: any published set replaces it")
        assertTrue(docs.none { it.slug.startsWith("driver-") }, "no driver document is in the customer app")
    }

    @Test
    fun everyRequiredDocumentIsPresent() {
        val slugs = docs.map { it.slug }
        for (slug in requiredSlugs) assertTrue(slugs.contains(slug), "Missing legal document: $slug")
        assertEquals(requiredSlugs.size, docs.size, "Unexpected document count")
    }

    @Test
    fun everyDocumentHasRealProseAndParses() {
        for (doc in docs) {
            assertTrue(doc.title.isNotBlank(), "${doc.slug} has no title")
            assertTrue(doc.version.isNotBlank(), "${doc.slug} has no version")
            assertTrue(doc.effectiveDate.isNotBlank(), "${doc.slug} has no effective date")
            assertTrue(doc.body.length > 200, "${doc.slug} body is too short to be real prose")
            assertTrue(!doc.body.lowercase().contains("document is being prepared"), "${doc.slug} still holds placeholder text")
            assertTrue(parseLegalMarkdown(doc.body).isNotEmpty(), "${doc.slug} parsed to no blocks")
        }
    }

    @Test
    fun termsAndPrivacyAreDistinctDocuments() {
        // Regression: a prior mobile build wired both the Terms and Privacy rows to the Privacy screen.
        val terms = docs.first { it.slug == "terms-of-service" }
        val privacy = docs.first { it.slug == "privacy-policy" }
        assertTrue(terms.body != privacy.body, "Terms and Privacy must be different documents")
        assertTrue(terms.title.contains("Terms"), "Terms document has the wrong title")
    }

    @Test
    fun everyInternalLinkOpensADocumentOrTheList() {
        val slugs = docs.map { it.slug }.toSet()
        for (doc in docs) {
            for (href in collectHrefs(parseLegalMarkdown(doc.body)).filter { it.startsWith("/legal") }) {
                val target = legalLinkTarget(href, slugs, webSiteHost = "", hasDocumentList = true)
                assertTrue(
                    target is LegalLinkTarget.Document || target == LegalLinkTarget.DocumentList,
                    "${doc.slug} links to $href, which the customer app does not hold",
                )
            }
        }
    }

    @Test
    fun theHelpAnswersAreTheHelpDocument_andTheirLinksOpenTheApp() {
        // 128 A: Help draws these topics; a link opens a document or one of the shopper's own pages, and only Sign in
        // (which the app shows by itself when it is needed) is words only.
        val topics = helpTopics(LegalDocsState.Ready(docs))
        assertEquals(listOf("Orders & delivery", "Payments & refunds", "Effy points", "Your account"), topics?.map { it.title })
        assertTrue(topics!!.sumOf { it.questions.size } >= 15)
        val slugs = docs.map { it.slug }.toSet()
        val help = docs.first { it.slug == "help" }
        assertEquals("guide", help.category, "Help is never listed with the documents")
        for (href in collectHrefs(parseLegalMarkdown(help.body)).filter { it.startsWith("/") && it != "/sign-in" }) {
            val target = legalLinkTarget(href, slugs, webSiteHost = "", hasDocumentList = true, isAppPage = ::isCustomerAppPage)
            assertTrue(target is LegalLinkTarget.Document || target is LegalLinkTarget.AppPage, "Help links to $href, which the app cannot open")
        }
        assertEquals(null, helpTopics(LegalDocsState.Loading))
    }

    @Test
    fun theShoppersOwnPagesByTheirWebsiteAddress() {
        assertEquals(CustomerNavKey.Orders, customerAppPage("/orders"))
        assertEquals(CustomerNavKey.OrderDetail("abc"), customerAppPage("/orders/abc"))
        assertEquals(null, customerAppPage("/orders/abc/def"))
        assertEquals(CustomerNavKey.Points, customerAppPage("/account/points"))
        assertEquals(CustomerNavKey.DeleteAccount, customerAppPage("/delete-account"))
        assertEquals(null, customerAppPage("/sign-in"))
        assertEquals(null, customerAppPage("/checkout"))
    }

    private fun collectHrefs(blocks: List<LegalBlock>): List<String> {
        val hrefs = mutableListOf<String>()
        fun addRuns(runs: List<LegalRun>) = runs.forEach { it.href?.let(hrefs::add) }
        for (block in blocks) {
            when (block) {
                is LegalBlock.Heading -> addRuns(block.runs)
                is LegalBlock.Paragraph -> addRuns(block.runs)
                is LegalBlock.ListBlock -> block.items.forEach(::addRuns)
                is LegalBlock.Table -> {
                    block.header.forEach(::addRuns)
                    block.rows.forEach { row -> row.forEach(::addRuns) }
                }
            }
        }
        return hrefs
    }
}
