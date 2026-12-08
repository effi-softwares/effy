package com.effyshopping.mobile.kit.legal

/**
 * The documents' constrained Markdown (128), parsed for drawing in both apps. A twin of
 * `packages/legal-content/src/markdown.ts`, which the website uses: both are pinned to the same cases in
 * `packages/legal-content/src/markdown.fixtures.json` (here through the generated `LegalMarkdownFixture.kt`).
 *
 * The subset: `#`–`###` headings, paragraphs (lines joined with a space), `-`/`*` and `1.` lists, pipe tables with a
 * `---` row, and inline `**bold**`, `*italic*` and `[label](href)`. A document outside it is refused by `legal:check`
 * and by `make legal-docs`, so this parser stays small and never sees one.
 */

/** A piece of a line: plain, bold, italic or a link. */
data class LegalRun(val text: String, val bold: Boolean = false, val italic: Boolean = false, val href: String? = null)

sealed interface LegalBlock {
    data class Heading(val level: Int, val runs: List<LegalRun>) : LegalBlock
    data class Paragraph(val runs: List<LegalRun>) : LegalBlock
    data class ListBlock(val ordered: Boolean, val items: List<List<LegalRun>>) : LegalBlock
    data class Table(val header: List<List<LegalRun>>, val rows: List<List<List<LegalRun>>>) : LegalBlock
}

private val HEADING = Regex("^(#{1,3})\\s+(.*)$")
private val UL = Regex("^[-*]\\s+(.*)$")
private val OL = Regex("^\\d+\\.\\s+(.*)$")
private val TABLE_ROW = Regex("^\\|(.+)\\|\\s*$")
private val TABLE_SEP = Regex("^\\|[\\s:|-]+\\|\\s*$")
private val INLINE = Regex("(\\*\\*[^*]+\\*\\*|\\*[^*]+\\*|\\[[^\\]]+\\]\\([^)]+\\))")
private val LINK = Regex("^\\[([^\\]]+)\\]\\(([^)]+)\\)$")

fun parseLegalMarkdown(src: String): List<LegalBlock> {
    val lines = src.replace("\r\n", "\n").split("\n")
    val blocks = mutableListOf<LegalBlock>()
    val para = mutableListOf<String>()

    fun flushParagraph() {
        if (para.isEmpty()) return
        blocks += LegalBlock.Paragraph(parseLegalInline(para.joinToString(" ").trim()))
        para.clear()
    }

    var i = 0
    while (i < lines.size) {
        val trimmed = lines[i].trim()

        if (trimmed.isEmpty()) {
            flushParagraph()
            i++
            continue
        }

        val h = HEADING.find(trimmed)
        if (h != null) {
            flushParagraph()
            blocks += LegalBlock.Heading(h.groupValues[1].length, parseLegalInline(h.groupValues[2].trim()))
            i++
            continue
        }

        // A table: a row line immediately followed by a separator row.
        if (TABLE_ROW.matches(trimmed) && i + 1 < lines.size && TABLE_SEP.matches(lines[i + 1].trim())) {
            flushParagraph()
            val header = splitRow(trimmed)
            val rows = mutableListOf<List<List<LegalRun>>>()
            i += 2
            while (i < lines.size && TABLE_ROW.matches(lines[i].trim())) {
                rows += splitRow(lines[i].trim())
                i++
            }
            blocks += LegalBlock.Table(header, rows)
            continue
        }

        if (UL.matches(trimmed) || OL.matches(trimmed)) {
            flushParagraph()
            val ordered = OL.matches(trimmed)
            val items = mutableListOf<List<LegalRun>>()
            while (i < lines.size) {
                val t = lines[i].trim()
                val m = (if (ordered) OL else UL).find(t) ?: break
                items += parseLegalInline(m.groupValues[1].trim())
                i++
            }
            blocks += LegalBlock.ListBlock(ordered, items)
            continue
        }

        para += trimmed
        i++
    }
    flushParagraph()
    return blocks
}

private fun splitRow(line: String): List<List<LegalRun>> {
    val inner = line.removePrefix("|").trimEnd().removeSuffix("|")
    return inner.split("|").map { parseLegalInline(it.trim()) }
}

fun parseLegalInline(text: String): List<LegalRun> {
    val runs = mutableListOf<LegalRun>()
    var last = 0
    for (m in INLINE.findAll(text)) {
        if (m.range.first > last) runs += LegalRun(text.substring(last, m.range.first))
        val tok = m.value
        runs += when {
            tok.startsWith("**") -> LegalRun(tok.substring(2, tok.length - 2), bold = true)
            tok.startsWith("*") -> LegalRun(tok.substring(1, tok.length - 1), italic = true)
            else -> LINK.find(tok)?.let { LegalRun(it.groupValues[1], href = it.groupValues[2]) } ?: LegalRun(tok)
        }
        last = m.range.last + 1
    }
    if (last < text.length) runs += LegalRun(text.substring(last))
    return if (runs.isEmpty()) listOf(LegalRun(text)) else runs
}
