package com.effyshopping.driver.mobile.features.account

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.effyshopping.driver.mobile.core.presentation.DriverGroup
import com.effyshopping.driver.mobile.core.presentation.DriverIcon
import com.effyshopping.driver.mobile.core.presentation.DriverInlineBar
import com.effyshopping.driver.mobile.core.presentation.DriverLoading
import com.effyshopping.driver.mobile.core.presentation.DriverSkeletonText
import com.effyshopping.driver.mobile.core.presentation.DriverRow
import com.effyshopping.driver.mobile.core.presentation.DriverSectionLabel
import com.effyshopping.driver.mobile.core.presentation.DriverSize
import com.effyshopping.driver.mobile.features.documents.driverLegalLook
import com.effyshopping.driver.mobile.features.documents.openDriverLegalLink
import com.effyshopping.driver.mobile.features.driver.domain.Driver
import com.effyshopping.driver.mobile.resources.Res
import com.effyshopping.driver.mobile.resources.lucide_chevron_down
import com.effyshopping.driver.mobile.resources.lucide_chevron_up
import com.effyshopping.driver.mobile.resources.lucide_file_text
import com.effyshopping.driver.mobile.resources.lucide_map_pin
import com.effyshopping.driver.mobile.resources.lucide_phone
import com.effyshopping.mobile.kit.legal.LegalDocsState
import com.effyshopping.mobile.kit.legal.LegalDocumentBody
import com.effyshopping.mobile.kit.legal.LegalQuestion
import com.effyshopping.mobile.kit.legal.legalQuestionGroups

/** 128 A: the handbook section whose questions Help shows - one place for the wording, readable offline. */
internal const val HANDBOOK_QUESTIONS_SECTION = "Common questions"

/** The handbook's common questions, or null while the phone's documents are read. Empty when the section is missing. */
internal fun handbookQuestions(state: LegalDocsState): List<LegalQuestion>? = when (state) {
    LegalDocsState.Loading -> null
    is LegalDocsState.Ready -> state.documents.firstOrNull { it.slug == "driver-handbook" }
        ?.let { doc -> legalQuestionGroups(doc.body).firstOrNull { it.title == HANDBOOK_QUESTIONS_SECTION }?.questions }
        .orEmpty()
}

/**
 * Help (canvas `Help`). The contacts are operator-supplied at build time and never sample content: a
 * number a driver would dial is a real-world identifier. One that has not been supplied says so.
 */
@Composable
fun HelpScreen(
    driver: Driver,
    onBack: () -> Unit,
    dispatchPhone: String?,
    hubDeskPhone: String?,
    onDial: (String) -> Unit,
    /** 128: opens one of the driver's documents in the app. */
    onOpenDocument: (String) -> Unit,
    /** 128 A: the phone's documents - the common questions are the handbook's. */
    documents: LegalDocsState,
    webSiteHost: String,
) {
    val questions = handbookQuestions(documents)
    val slugs = (documents as? LegalDocsState.Ready)?.documents?.map { it.slug }?.toSet().orEmpty()
    val uriHandler = LocalUriHandler.current
    Column(Modifier.fillMaxSize()) {
        DriverInlineBar("Help", backLabel = "Account", onBack = onBack)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DriverSize.gutter, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            Column {
                DriverSectionLabel("Talk to someone")
                DriverGroup {
                    DriverRow(
                        "Call dispatch",
                        meta = dispatchPhone?.let { "$it · anything about today's work" } ?: "Not set up yet - ask your manager",
                        onClick = dispatchPhone?.let { { onDial(it) } },
                        leading = { DriverIcon(Res.drawable.lucide_phone, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                    )
                    DriverRow(
                        "Call the hub desk",
                        meta = hubDeskPhone?.let { listOfNotNull(it, driver.hub?.takeIf { h -> h.isNotBlank() }).joinToString(" · ") }
                            ?: "Not set up yet - ask your manager",
                        onClick = hubDeskPhone?.let { { onDial(it) } },
                        leading = { DriverIcon(Res.drawable.lucide_map_pin, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                    )
                    DriverRow(
                        "Driver handbook",
                        onClick = { onOpenDocument("driver-handbook") },
                        leading = { DriverIcon(Res.drawable.lucide_file_text, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                    )
                }
            }
            if (questions == null || questions.isNotEmpty()) {
                Column {
                    DriverSectionLabel("Common questions")
                    DriverGroup {
                        if (questions == null) {
                            QuestionsSkeleton()
                        } else {
                            questions.forEachIndexed { i, q ->
                                Question(q.question, startOpen = i == 0) {
                                    LegalDocumentBody(
                                        body = q.answer,
                                        look = driverLegalLook(),
                                        slugsInSet = slugs,
                                        webSiteHost = webSiteHost,
                                        hasDocumentList = false,
                                        onLink = { openDriverLegalLink(it, uriHandler, onOpenDocument) },
                                        modifier = Modifier.padding(bottom = 16.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Question(question: String, startOpen: Boolean, answer: @Composable () -> Unit) {
    var open by rememberSaveable(question) { mutableStateOf(startOpen) }
    Column(Modifier.fillMaxWidth().animateContentSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(role = Role.Button) { open = !open }
                .semantics { stateDescription = if (open) "Expanded" else "Collapsed" }
                .heightIn(min = 56.dp)
                .padding(vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(question, style = MaterialTheme.typography.labelLarge, modifier = Modifier.weight(1f))
            DriverIcon(if (open) Res.drawable.lucide_chevron_up else Res.drawable.lucide_chevron_down, size = 18.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (open) answer()
    }
}

/** The questions' own shape while the phone's documents are read: question rows, the first one open. */
@Composable
private fun QuestionsSkeleton() {
    val type = MaterialTheme.typography
    DriverLoading(label = "Loading the questions") {
        Column(Modifier.fillMaxWidth()) {
            repeat(4) { i ->
                Column(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    DriverSkeletonText(type.labelLarge, Modifier.fillMaxWidth(), widthFraction = 0.7f)
                    if (i == 0) {
                        DriverSkeletonText(type.bodyMedium, Modifier.fillMaxWidth())
                        DriverSkeletonText(type.bodyMedium, Modifier.fillMaxWidth(), widthFraction = 0.6f)
                    }
                }
            }
        }
    }
}
