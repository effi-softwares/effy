/**
 * 128 (amendment A) - questions and answers inside a document: the customer help answers (`help`) and the driver
 * handbook's "Common questions". `## Topic` starts a group, `### Question` a question, and everything up to the next
 * heading is its answer, still Markdown (drawn by the document renderer). Text before a group's first question is the
 * group's own, not an answer; a group with no question is left out.
 *
 * ONE rule, written twice: this and `legalQuestionGroups` in `packages/mobile-kit/common/legal/LegalQuestions.kt`, both
 * held to the `questions` cases in markdown.fixtures.json.
 */
export interface DocumentQuestion {
  question: string
  /** The answer's Markdown, trimmed. */
  answer: string
}

export interface QuestionGroup {
  title: string
  questions: DocumentQuestion[]
}

export function questionGroups(body: string): QuestionGroup[] {
  const groups: QuestionGroup[] = []
  let group: QuestionGroup | null = null
  let answer: string[] | null = null
  let question: string | null = null

  const close = () => {
    if (question !== null && group && answer) group.questions.push({ question, answer: answer.join("\n").trim() })
    question = null
    answer = null
  }

  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    const h2 = /^## (.+)$/.exec(line)
    const h3 = /^### (.+)$/.exec(line)
    if (h2) {
      close()
      group = { title: h2[1]!.trim(), questions: [] }
      groups.push(group)
    } else if (h3) {
      close()
      if (!group) {
        group = { title: "", questions: [] }
        groups.push(group)
      }
      question = h3[1]!.trim()
      answer = []
    } else if (/^# /.test(line)) {
      close()
    } else if (answer) {
      answer.push(line)
    }
  }
  close()
  return groups.filter((g) => g.questions.length > 0)
}
