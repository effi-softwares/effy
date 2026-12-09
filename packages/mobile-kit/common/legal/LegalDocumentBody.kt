package com.effyshopping.mobile.kit.legal

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.LinkInteractionListener
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp

/**
 * How a document is spaced and ruled in one app (128). Each app passes its own kit's values - the customer app its
 * `EffySpacing` and `EffyHairline`, the driver app its spacing and the `DriverLines` hairline - so this file holds no
 * colour, divider or spacing of its own. Type and colour come from the app's generated `MaterialTheme`.
 */
data class LegalDocumentLook(
    /** Below a paragraph, a list and a table. */
    val blockGap: Dp,
    val headingTop: Dp,
    val headingBottom: Dp,
    /** Between a table's cells, and above and below each row. */
    val tableCellGap: Dp,
    /** The line between a table's rows - the app's own hairline, never a raw divider. */
    val hairline: @Composable () -> Unit,
)

/**
 * A document's body, drawn natively in both apps (128). Every link is decided by [legalLinkTarget]: a document this app
 * holds ([slugsInSet]) comes back as [LegalLinkTarget.Document]; [onLink] opens it, or hands a browser or mail link to the
 * platform. A [LegalLinkTarget.None] is shown as plain words. [isAppPage] names the app's own pages a link may open.
 */
@Composable
fun LegalDocumentBody(
    body: String,
    look: LegalDocumentLook,
    slugsInSet: Set<String>,
    webSiteHost: String,
    hasDocumentList: Boolean,
    onLink: (LegalLinkTarget) -> Unit,
    modifier: Modifier = Modifier,
    isAppPage: (String) -> Boolean = { false },
) {
    val blocks = remember(body) { parseLegalMarkdown(body) }
    val resolve: (String) -> LegalLinkTarget = { legalLinkTarget(it, slugsInSet, webSiteHost, hasDocumentList, isAppPage) }
    Column(modifier) {
        blocks.forEach { block -> LegalBlockView(block, look, resolve, onLink) }
    }
}

/**
 * One line of inline Markdown with working document links - for words at a point of decision (sign-up, checkout, a
 * product's allergen note). Links follow the same rule as [LegalDocumentBody].
 */
@Composable
fun LegalLinksText(
    markdown: String,
    slugsInSet: Set<String>,
    webSiteHost: String,
    hasDocumentList: Boolean,
    onLink: (LegalLinkTarget) -> Unit,
    modifier: Modifier = Modifier,
    style: TextStyle = MaterialTheme.typography.bodySmall,
    color: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    isAppPage: (String) -> Boolean = { false },
) {
    val runs = remember(markdown) { parseLegalInline(markdown) }
    val resolve: (String) -> LegalLinkTarget = { legalLinkTarget(it, slugsInSet, webSiteHost, hasDocumentList, isAppPage) }
    Text(inline(runs, resolve, onLink), style = style, color = color, modifier = modifier)
}

@Composable
private fun LegalBlockView(
    block: LegalBlock,
    look: LegalDocumentLook,
    resolve: (String) -> LegalLinkTarget,
    onLink: (LegalLinkTarget) -> Unit,
) {
    val body = MaterialTheme.typography.bodyMedium
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    when (block) {
        is LegalBlock.Heading -> Text(
            inline(block.runs, resolve, onLink),
            style = when (block.level) {
                1 -> MaterialTheme.typography.titleLarge
                2 -> MaterialTheme.typography.titleMedium
                else -> MaterialTheme.typography.titleSmall
            },
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.padding(top = look.headingTop, bottom = look.headingBottom),
        )
        is LegalBlock.Paragraph -> Text(
            inline(block.runs, resolve, onLink),
            style = body,
            color = muted,
            modifier = Modifier.padding(bottom = look.blockGap),
        )
        is LegalBlock.ListBlock -> Column(Modifier.padding(bottom = look.blockGap)) {
            block.items.forEachIndexed { index, item ->
                Row(Modifier.padding(vertical = look.tableCellGap / 4)) {
                    Text(if (block.ordered) "${index + 1}. " else "•  ", style = body, color = muted)
                    Text(inline(item, resolve, onLink), style = body, color = muted)
                }
            }
        }
        is LegalBlock.Table -> Column(Modifier.padding(bottom = look.blockGap)) {
            TableRow(block.header, look, resolve, onLink, header = true)
            look.hairline()
            block.rows.forEach { row ->
                TableRow(row, look, resolve, onLink, header = false)
                look.hairline()
            }
        }
    }
}

@Composable
private fun TableRow(
    cells: List<List<LegalRun>>,
    look: LegalDocumentLook,
    resolve: (String) -> LegalLinkTarget,
    onLink: (LegalLinkTarget) -> Unit,
    header: Boolean,
) {
    Row(Modifier.padding(vertical = look.tableCellGap)) {
        cells.forEach { cell ->
            Text(
                inline(cell, resolve, onLink),
                style = if (header) MaterialTheme.typography.labelMedium else MaterialTheme.typography.bodySmall,
                color = if (header) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f).padding(end = look.tableCellGap),
            )
        }
    }
}

private fun inline(runs: List<LegalRun>, resolve: (String) -> LegalLinkTarget, onLink: (LegalLinkTarget) -> Unit): AnnotatedString =
    buildAnnotatedString {
        val linkStyles = TextLinkStyles(SpanStyle(textDecoration = TextDecoration.Underline, fontWeight = FontWeight.Medium))
        runs.forEach { run ->
            val target = run.href?.let(resolve)
            when {
                target != null && target != LegalLinkTarget.None -> withLink(
                    LinkAnnotation.Clickable(
                        tag = run.href,
                        styles = linkStyles,
                        linkInteractionListener = LinkInteractionListener { onLink(target) },
                    ),
                ) { append(run.text) }
                run.bold -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(run.text) }
                run.italic -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(run.text) }
                else -> append(run.text)
            }
        }
    }
