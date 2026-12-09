package com.effyshopping.mobile.kit.legal

/** Where a link inside a document goes (128, contracts/in-app-links.md). */
sealed interface LegalLinkTarget {
    /** Another document this app holds: opened inside the app. */
    data class Document(val slug: String) : LegalLinkTarget

    /** The list of every document (the customer app's Legal & policies). */
    data object DocumentList : LegalLinkTarget

    data class Browser(val url: String) : LegalLinkTarget

    data class Mail(val uri: String) : LegalLinkTarget

    /**
     * One of the app's own pages, named by its website address (`/orders`, `/account/points`): the app opens its screen
     * for it (128 A - the help answers point at the customer's own pages). Only when the caller says it has that page.
     */
    data class AppPage(val path: String) : LegalLinkTarget

    /** Not a link the app can follow: the words are still shown. */
    data object None : LegalLinkTarget
}

/** The website's short addresses (apps/customer-web/app/legal/privacy, …/terms). */
private val SHORT_ADDRESSES = mapOf("privacy" to "privacy-policy", "terms" to "terms-of-service")

/**
 * The one rule for a document link, in both apps. An Effy document the app holds ([slugsInSet]) opens inside the app; one
 * it does not hold (the other audience's) opens on the website at [webSiteHost]; outside addresses open the browser and
 * `mailto:` the mail app. With no [webSiteHost] (the customer app may be built without one), a page the app does not
 * hold is not a link. Any other address on the site is one of the app's own pages when [isAppPage] says the app has it, and
 * otherwise not a link.
 */
fun legalLinkTarget(
    href: String,
    slugsInSet: Set<String>,
    webSiteHost: String,
    hasDocumentList: Boolean,
    isAppPage: (String) -> Boolean = { false },
): LegalLinkTarget {
    val link = href.trim()
    when {
        link.startsWith("https://") || link.startsWith("http://") -> return LegalLinkTarget.Browser(link)
        link.startsWith("mailto:") -> return LegalLinkTarget.Mail(link)
        !link.startsWith("/") -> return LegalLinkTarget.None
    }
    val path = link.substringBefore('#').substringBefore('?').trimEnd('/')
    val slug = when {
        path == "/legal" -> return if (hasDocumentList) LegalLinkTarget.DocumentList else website(link, webSiteHost)
        path == "/driver-handbook" -> "driver-handbook"
        path.startsWith("/legal/") -> path.removePrefix("/legal/").let { SHORT_ADDRESSES[it] ?: it }
        else -> return if (path.isNotEmpty() && isAppPage(path)) LegalLinkTarget.AppPage(path) else LegalLinkTarget.None
    }
    return if (slug in slugsInSet) LegalLinkTarget.Document(slug) else website(link, webSiteHost)
}

private fun website(path: String, host: String): LegalLinkTarget =
    if (host.isBlank()) LegalLinkTarget.None else LegalLinkTarget.Browser("https://${host.trim()}$path")
