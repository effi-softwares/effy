package com.effyshopping.customer.mobile.features.help.presentation

import com.effyshopping.customer.mobile.core.presentation.EffyPage
import com.effyshopping.customer.mobile.core.presentation.EffyPageHero
import com.effyshopping.customer.mobile.resources.lucide_circle_help
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.animateFloatAsState
import com.effyshopping.customer.mobile.resources.lucide_mail
import com.effyshopping.customer.mobile.resources.lucide_chevron_down
import com.effyshopping.customer.mobile.core.presentation.effyDuration
import com.effyshopping.customer.mobile.core.presentation.EffyStorefrontMotion
import com.effyshopping.customer.mobile.core.presentation.EffySize
import com.effyshopping.customer.mobile.core.presentation.EffyRowIcon
import com.effyshopping.customer.mobile.core.presentation.EffyGroup
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.unit.dp
import com.effyshopping.customer.mobile.core.presentation.EffyNavRow
import com.effyshopping.customer.mobile.resources.Res
import com.effyshopping.mobile.design.EffySpacing
import org.jetbrains.compose.resources.painterResource
import com.effyshopping.customer.mobile.resources.lucide_package
import com.effyshopping.customer.mobile.app.AppContainer
import com.effyshopping.customer.mobile.core.config.AppConfig
import com.effyshopping.customer.mobile.core.nav.CustomerNavKey
import com.effyshopping.customer.mobile.core.presentation.EffyLoading
import com.effyshopping.customer.mobile.core.presentation.EffySkeletonText
import com.effyshopping.customer.mobile.features.legal.presentation.customerLegalLook
import com.effyshopping.customer.mobile.features.legal.presentation.isCustomerAppPage
import com.effyshopping.customer.mobile.features.legal.presentation.openCustomerAppPage
import com.effyshopping.customer.mobile.features.legal.presentation.openLegalLink
import com.effyshopping.mobile.kit.legal.LegalDocsState
import com.effyshopping.mobile.kit.legal.LegalDocumentBody
import com.effyshopping.mobile.kit.legal.LegalQuestionGroup
import com.effyshopping.mobile.kit.legal.legalQuestionGroups
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState

/** 128 A: the help answers are this customer document - one wording for the website's Help page and this screen. */
internal const val HELP_DOCUMENT = "help"

/** The help answers grouped by topic, or null while the phone's documents are read. Empty when the document is missing. */
internal fun helpTopics(state: LegalDocsState): List<LegalQuestionGroup>? = when (state) {
    LegalDocsState.Loading -> null
    is LegalDocsState.Ready -> state.documents.firstOrNull { it.slug == HELP_DOCUMENT }?.let { legalQuestionGroups(it.body) }.orEmpty()
}

/**
 * Help (087, Help board) - one page: "How can we help?", the answers by topic, how to reach a person, and where to go
 * when something is wrong with an order. The answers are the `help` document the phone holds (128 A): published like
 * any document, readable offline, and the same as the website's. A link in an answer opens the shopper's own page here.
 */
@Composable
fun HelpScreen(container: AppContainer, onOpenOrders: () -> Unit) = EffyPage(title = "Help") {
    val uri = LocalUriHandler.current
    val documents = container.legalDocuments
    val state by documents.documents.collectAsState()
    LaunchedEffect(Unit) { documents.refresh() }
    val topics = helpTopics(state)
    val slugs = (state as? LegalDocsState.Ready)?.documents?.map { it.slug }?.toSet().orEmpty()
    val nav = container.navigator
    EffyPageHero(title = "How can we help?", icon = Res.drawable.lucide_circle_help)
    if (topics == null) {
        HelpSkeleton()
    } else {
        topics.forEach { topic ->
            EffyGroup(caption = topic.title) {
                topic.questions.forEach { q ->
                    FaqRow(q.question) {
                        LegalDocumentBody(
                            body = q.answer,
                            look = customerLegalLook(),
                            slugsInSet = slugs,
                            webSiteHost = AppConfig.webSiteHost,
                            hasDocumentList = true,
                            isAppPage = ::isCustomerAppPage,
                            onLink = { target ->
                                openLegalLink(
                                    target,
                                    uri,
                                    onOpenDocument = { nav.push(CustomerNavKey.LegalDocument(it)) },
                                    onOpenList = { nav.push(CustomerNavKey.LegalIndex) },
                                    onOpenPage = { openCustomerAppPage(container, it) },
                                )
                            },
                            modifier = Modifier.padding(bottom = EffySpacing.md),
                        )
                    }
                }
            }
        }
    }
    EffyGroup(caption = "Send us a message", note = "We'll get back to you as quickly as we can.") {
        EffyNavRow(
            "Email us",
            leading = { EffyRowIcon(Res.drawable.lucide_mail) },
            supporting = SUPPORT_EMAIL,
            onClick = { uri.openUri("mailto:$SUPPORT_EMAIL") },
        )
    }
    EffyGroup(caption = "Something wrong with an order?") {
        EffyNavRow(
            "Your orders",
            leading = { EffyRowIcon(Res.drawable.lucide_package) },
            supporting = "Open the order and choose Report a problem.",
            onClick = onOpenOrders,
        )
    }
}

/** The answers' own shape while the phone's documents are read: two topics of question rows. */
@Composable
private fun HelpSkeleton() {
    val type = MaterialTheme.typography
    EffyLoading(label = "Loading the answers") {
        Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.huge)) {
            repeat(2) {
                Column(verticalArrangement = Arrangement.spacedBy(EffySpacing.md)) {
                    EffySkeletonText(type.labelMedium, Modifier.fillMaxWidth(), widthFraction = 0.35f)
                    repeat(3) { EffySkeletonText(type.labelLarge, Modifier.fillMaxWidth(), widthFraction = 0.75f) }
                }
            }
        }
    }
}

@Composable
private fun FaqRow(question: String, answer: @Composable () -> Unit) {
    var open by remember { mutableStateOf(false) }
    // The chevron rotates (it snapped) - state by orientation and by the answer's presence.
    val rotation by animateFloatAsState(if (open) 180f else 0f, tween(effyDuration(EffyStorefrontMotion.StandardMillis)), label = "faqChevron")
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClickLabel = if (open) "Hide answer" else "Show answer") { open = !open }
            .padding(horizontal = EffySpacing.lg, vertical = EffySpacing.s),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = EffySize.target),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(EffySpacing.md),
        ) {
            Text(question, style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
            Icon(
                painterResource(Res.drawable.lucide_chevron_down),
                contentDescription = null,
                modifier = Modifier.size(20.dp).rotate(rotation),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        AnimatedVisibility(open) { answer() }
    }
}

/** The customer-facing Effy address - the only one a shopper may see (claude.md). */
internal const val SUPPORT_EMAIL = "hello@effyshopping.com"
