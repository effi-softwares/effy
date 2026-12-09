package com.effyshopping.mobile.kit.legal

import kotlin.test.Test
import kotlin.test.assertEquals

/** 128: one case per row of contracts/in-app-links.md. */
class LegalLinksTest {
    private val driver = setOf("driver-privacy", "driver-terms", "driver-handbook")
    private val customer = setOf("privacy-policy", "terms-of-service", "eula")
    private val host = "dev.effyshopping.com"

    private fun d(href: String) = legalLinkTarget(href, driver, host, hasDocumentList = false)
    private fun c(href: String, host: String = this.host) = legalLinkTarget(href, customer, host, hasDocumentList = true)

    @Test
    fun `a document this app holds opens inside the app`() {
        assertEquals(LegalLinkTarget.Document("driver-terms"), d("/legal/driver-terms"))
        assertEquals(LegalLinkTarget.Document("driver-terms"), d("/legal/driver-terms#licence"))
        assertEquals(LegalLinkTarget.Document("driver-handbook"), d("/driver-handbook"))
        assertEquals(LegalLinkTarget.Document("eula"), c("/legal/eula?x=1"))
    }

    @Test
    fun `the other audience's document opens on the website`() {
        assertEquals(LegalLinkTarget.Browser("https://dev.effyshopping.com/legal/privacy-policy"), d("/legal/privacy-policy"))
        assertEquals(LegalLinkTarget.Browser("https://dev.effyshopping.com/driver-handbook"), c("/driver-handbook"))
        assertEquals(LegalLinkTarget.None, c("/legal/driver-terms", host = ""), "no website to open it on")
    }

    @Test
    fun `the list of documents`() {
        assertEquals(LegalLinkTarget.DocumentList, c("/legal"))
        assertEquals(LegalLinkTarget.DocumentList, c("/legal/"))
        assertEquals(LegalLinkTarget.Browser("https://dev.effyshopping.com/legal"), d("/legal"))
    }

    @Test
    fun `the website's short addresses`() {
        assertEquals(LegalLinkTarget.Document("privacy-policy"), c("/legal/privacy"))
        assertEquals(LegalLinkTarget.Document("terms-of-service"), c("/legal/terms"))
    }

    @Test
    fun `outside addresses, mail and anything else`() {
        assertEquals(LegalLinkTarget.Browser("https://www.oaic.gov.au"), d("https://www.oaic.gov.au"))
        assertEquals(LegalLinkTarget.Browser("http://example.org/x"), d("http://example.org/x"))
        assertEquals(LegalLinkTarget.Mail("mailto:hello@effyshopping.com"), d("mailto:hello@effyshopping.com"))
        assertEquals(LegalLinkTarget.None, d("/account"))
        assertEquals(LegalLinkTarget.None, d("javascript:alert(1)"))
        assertEquals(LegalLinkTarget.None, d("terms"))
    }

    @Test
    fun `the app's own pages - only those the app says it has (128 A)`() {
        val pages = setOf("/orders", "/account/points")
        fun app(href: String) = legalLinkTarget(href, customer, host, hasDocumentList = true, isAppPage = { it in pages })
        assertEquals(LegalLinkTarget.AppPage("/orders"), app("/orders"))
        assertEquals(LegalLinkTarget.AppPage("/orders"), app("/orders/?from=help#top"))
        assertEquals(LegalLinkTarget.AppPage("/account/points"), app("/account/points"))
        assertEquals(LegalLinkTarget.None, app("/sign-in"), "a page the app does not open is not a link")
        assertEquals(LegalLinkTarget.Document("eula"), app("/legal/eula"), "documents keep their own rule")
        assertEquals(LegalLinkTarget.None, c("/orders"), "no pages unless the caller names them")
    }
}
