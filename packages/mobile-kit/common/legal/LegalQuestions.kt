package com.effyshopping.mobile.kit.legal

/** One question inside a document and its answer, still Markdown (drawn by [LegalDocumentBody]). */
data class LegalQuestion(val question: String, val answer: String)

data class LegalQuestionGroup(val title: String, val questions: List<LegalQuestion>)

private val H2 = Regex("^## (.+)$")
private val H3 = Regex("^### (.+)$")

/**
 * 128 (amendment A) - the questions in a document: the customer help answers (`help`) and the driver handbook's "Common
 * questions". `## Topic` starts a group, `### Question` a question, and everything up to the next heading is its answer.
 * Text before a group's first question is the group's own; a group with no question is left out.
 *
 * ONE rule, written twice: this and `questionGroups` in `packages/legal-content/src/questions.ts`, both held to the
 * `questions` cases in markdown.fixtures.json.
 */
fun legalQuestionGroups(body: String): List<LegalQuestionGroup> {
    val groups = mutableListOf<Pair<String, MutableList<LegalQuestion>>>()
    var question: String? = null
    var answer: MutableList<String>? = null

    fun close() {
        val q = question
        val a = answer
        if (q != null && a != null && groups.isNotEmpty()) groups.last().second.add(LegalQuestion(q, a.joinToString("\n").trim()))
        question = null
        answer = null
    }

    for (line in body.replace("\r\n", "\n").split("\n")) {
        val h2 = H2.matchEntire(line)
        val h3 = H3.matchEntire(line)
        when {
            h2 != null -> {
                close()
                groups.add(h2.groupValues[1].trim() to mutableListOf())
            }
            h3 != null -> {
                close()
                if (groups.isEmpty()) groups.add("" to mutableListOf())
                question = h3.groupValues[1].trim()
                answer = mutableListOf()
            }
            line.startsWith("# ") -> close()
            else -> answer?.add(line)
        }
    }
    close()
    return groups.filter { it.second.isNotEmpty() }.map { (title, questions) -> LegalQuestionGroup(title, questions) }
}
