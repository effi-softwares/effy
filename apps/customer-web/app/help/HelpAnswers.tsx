"use client"

import { useMemo, useState, type ReactNode } from "react"
import { ChevronDown, Search } from "lucide-react"

/** One topic of the `help` document, drawn on the server (page.tsx). */
export interface HelpTopic {
  title: string
  answers: { id: string; question: string; /** The answer's plain words, for the search. */ words: string; answer: ReactNode }[]
}

/**
 * The answers, grouped by topic, with a search that narrows them on the page.
 *
 * No request is made: the answers are content shipped with the page, so searching is filtering.
 * Each answer is a native `<details>` - it opens without script, and every answer is in the HTML for
 * a crawler and for find-in-page.
 *
 * A search with no match says so and points at the message form, which is always below.
 */
export function HelpAnswers({ topics }: { topics: HelpTopic[] }) {
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()

  const matches = useMemo(
    () =>
      topics.map((t) => ({
        ...t,
        answers: q ? t.answers.filter((a) => `${a.question} ${a.words} ${t.title}`.toLowerCase().includes(q)) : t.answers,
      })),
    [q, topics],
  )
  const count = matches.reduce((n, t) => n + t.answers.length, 0)

  return (
    <div>
      <label className="sf-field flex h-12 max-w-xl items-center gap-2 border border-input bg-background px-4 shadow-xs focus-within:border-ring md:h-11">
        <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="sr-only">Search help</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help"
          className="h-full min-w-0 flex-1 border-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
        />
      </label>

      <p role="status" aria-live="polite" className="sr-only">
        {q ? `${count} ${count === 1 ? "answer" : "answers"}` : ""}
      </p>

      {count === 0 ? (
        <p className="mt-8 rounded-lg bg-muted p-4 text-sm">
          No answer matches “{query.trim()}”.{" "}
          <a href="#message" className="font-medium text-primary underline underline-offset-4">
            Send us a message
          </a>{" "}
          and we&rsquo;ll reply by email.
        </p>
      ) : (
        <div className="mt-8 grid gap-x-12 gap-y-8 lg:grid-cols-2">
          {matches.map(({ title, answers }) => {
            if (answers.length === 0) return null
            return (
              <section key={title}>
                <h2 className="text-lg font-semibold">{title}</h2>
                <div className="mt-2 divide-y border-y">
                  {answers.map((a) => (
                    <details key={a.id} className="group" open={q ? true : undefined}>
                      <summary className="flex min-h-12 list-none items-center justify-between gap-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                        {a.question}
                        <ChevronDown
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                        />
                      </summary>
                      <div className="pb-4 text-sm leading-relaxed text-muted-foreground">{a.answer}</div>
                    </details>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
