"use client"

import { Check, ChevronRight, Coins, Lock, Newspaper, Package, Tag, type LucideIcon } from "lucide-react"
import { useState } from "react"

import { MARKETING_CONSENT, MARKETING_EMAIL_CONSENT } from "@effy/legal-content/consent"
import {
  answerChanges,
  answerNeedsEmailWords,
  categoriesFor,
  PREFERENCE_ANSWER_WORDS,
  PREFERENCE_ANSWERS,
  preferenceAnswer,
  type NotificationCategoryPolicy,
  type NotificationPreferencesChange,
  type NotificationPreferencesDTO,
  type PreferenceAnswer,
} from "@effy/shared-types"

import { btnClass } from "@/components/storefront/actions"
import { Dialog } from "@/components/ui/dialog"
import { capture } from "@/lib/telemetry"
import { toast } from "@effy/design-system/toast"

type Marketing = "offers" | "news"
const ICONS: Record<string, LucideIcon> = { orders: Package, points: Coins, offers: Tag, news: Newspaper }

/** What the sheet says under the answers: the agreement where one is given, else where the messages still are. */
export const OFF_NOTE = "If you choose Off, they still appear in Notifications."

/**
 * Notification settings on the website (123 US2), at parity with the app: a row per kind saying how Effy reaches them,
 * and one answer of four when it is opened - no switches. For Offers and News the answer is the yes or the no, in
 * Effy's words; email for them still needs Effy's email words (115). A row changes at once and comes back if refused.
 */
export function NotificationSettingsForm({ initial, email }: { initial: NotificationPreferencesDTO; email: string | null }) {
  const [prefs, setPrefs] = useState(initial)
  const [open, setOpen] = useState<NotificationCategoryPolicy | null>(null)
  /** An answer waiting for the yes to email. */
  const [emailAsk, setEmailAsk] = useState<PreferenceAnswer | null>(null)

  const choiceOf = (category: string) => prefs.categories.find((c) => c.category === category)
  const grantedOf = (category: string) => category === "offers" || category === "news" ? prefs.consent[category].granted : false
  const policies = categoriesFor("customer").filter((p) => choiceOf(p.category))
  const fixed = policies.filter((p) => p.required)

  function close() {
    setOpen(null)
    setEmailAsk(null)
  }

  function choose(policy: NotificationCategoryPolicy, answer: PreferenceAnswer) {
    const choice = choiceOf(policy.category)!
    if (answerNeedsEmailWords(choice, grantedOf(policy.category), answer)) return setEmailAsk(answer)
    close()
    void save(policy, answer)
  }

  async function save(policy: NotificationCategoryPolicy, answer: PreferenceAnswer) {
    const choice = choiceOf(policy.category)!
    const { changes, consent } = answerChanges(choice, grantedOf(policy.category), answer)
    if (changes.length === 0 && consent === null) return
    const before = prefs
    const after = { ...choice }
    for (const c of changes) after[c.channel] = c.enabled
    setPrefs({
      ...prefs,
      categories: prefs.categories.map((c) => (c.category === policy.category ? after : c)),
      ...(consent === null
        ? {}
        : { askForOffers: false, consent: { ...prefs.consent, [policy.category]: { ...prefs.consent[policy.category as Marketing], granted: consent } } }),
    })
    capture({ name: "notification_answer_chosen", props: { category: policy.category, answer, surface: "web" } })
    // The server names the surface.
    const change: Omit<NotificationPreferencesChange, "surface"> = {
      ...(changes.length > 0 ? { changes } : {}),
      ...(consent === null ? {} : { consent: { [policy.category]: consent }, wordingVersion: MARKETING_CONSENT.version }),
      ...(policy.marketing ? { via: "settings" as const } : {}),
      ...(policy.marketing && changes.some((c) => c.channel === "email" && c.enabled) ? { emailWordingVersion: MARKETING_EMAIL_CONSENT.version } : {}),
    }
    const res = await fetch("/api/notification-preferences", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(change),
    }).catch(() => null)
    if (res?.ok) return setPrefs((await res.json()) as NotificationPreferencesDTO)
    setPrefs(before)
    toast.error(
      res?.status === 409
        ? "Our wording has changed. Refresh the page to see it, then try again."
        : "We couldn't save that. Check your connection and try again.",
    )
  }

  const current = open ? preferenceAnswer(choiceOf(open.category)!, grantedOf(open.category)) : null

  return (
    <div>
      <ul className="divide-y border-y">
        {policies
          .filter((p) => !p.required)
          .map((policy) => {
            const Icon = ICONS[policy.category] ?? Package
            const answer = PREFERENCE_ANSWER_WORDS[preferenceAnswer(choiceOf(policy.category)!, grantedOf(policy.category))]
            return (
              <li key={policy.category}>
                <button
                  type="button"
                  onClick={() => setOpen(policy)}
                  aria-haspopup="dialog"
                  className="flex min-h-15 w-full items-center gap-4 py-3 text-left hover:bg-muted/50"
                >
                  <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 font-medium">{policy.label}</span>
                  <span className="text-sm text-muted-foreground">{answer}</span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            )
          })}
        {fixed.length > 0 ? (
          <li className="flex min-h-15 items-center gap-4 py-3">
            <Lock aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 font-medium">{fixed.map((p) => p.label).join(", ")}</span>
            <span className="text-sm text-muted-foreground">Always on</span>
          </li>
        ) : null}
      </ul>
      {email ? <p className="pt-3 text-sm text-muted-foreground">Email goes to {email}.</p> : null}

      <Dialog
        open={open !== null}
        onOpenChange={(o) => !o && close()}
        title={emailAsk ? MARKETING_EMAIL_CONSENT.heading : (open?.label ?? "")}
        description={emailAsk ? MARKETING_EMAIL_CONSENT.body : open?.description}
      >
        {open && emailAsk ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className={btnClass("outline", "md", "flex-1")}
              onClick={() => {
                // "Not now" to email keeps the phone half of "Phone and email"; "Email" alone changes nothing.
                const answer = emailAsk
                close()
                if (answer === "both") void save(open, "push")
              }}
            >
              {MARKETING_EMAIL_CONSENT.no}
            </button>
            <button
              type="button"
              className={btnClass("outline", "md", "flex-1")}
              onClick={() => {
                const answer = emailAsk
                close()
                void save(open, answer)
              }}
            >
              {MARKETING_EMAIL_CONSENT.yes}
            </button>
          </div>
        ) : open ? (
          <>
            <div role="radiogroup" aria-label={open.label} className="divide-y border-y">
              {PREFERENCE_ANSWERS.map((answer) => (
                <button
                  key={answer}
                  type="button"
                  role="radio"
                  aria-checked={current === answer}
                  onClick={() => choose(open, answer)}
                  className="flex min-h-12 w-full items-center justify-between gap-3 text-left hover:bg-muted/50"
                >
                  <span className={current === answer ? "font-semibold" : undefined}>{PREFERENCE_ANSWER_WORDS[answer]}</span>
                  {current === answer ? <Check aria-hidden="true" className="size-5 text-primary" /> : null}
                </button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">{open.marketing ? MARKETING_CONSENT.footnote : OFF_NOTE}</p>
          </>
        ) : null}
      </Dialog>
    </div>
  )
}
