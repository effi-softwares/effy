"use client"

import { useEffect, useState, useTransition } from "react"
import {
  OTP_LENGTH,
  ResponsiveModal,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
} from "@effy/design-system/ui"

import { useCodeResend } from "@/app/(auth)/_lib/use-code-resend"
import { CodeField } from "@/components/storefront/CodeField"
import { Button } from "@/components/ui/button"
import { capture } from "@/lib/telemetry"

import { closeAccount, requestClosureCode } from "./actions"

/**
 * The code step (board 13), in a {@link ResponsiveModal} so the irreversible commit is a foregrounded act. A wrong code, or
 * a payment still going through, keeps the person here with a way to get another code.
 */
export function CodeDialog({
  destination,
  eraseOn,
  onClose,
  onStale,
}: {
  destination: string | null
  /** "29 December" */
  eraseOn: string
  onClose: () => void
  /** What the page shows is out of date: read it again. */
  onStale: () => void
}) {
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const open = destination !== null

  // `onSend` throws on failure, so no cooldown starts for nothing.
  const resend = useCodeResend({
    onSend: async () => {
      const res = await requestClosureCode()
      if (!res.ok) {
        if (res.stale) onStale()
        else setError(res.error)
        throw new Error(res.error)
      }
      capture({ name: "account_deletion_code_sent", props: { surface: "web", trigger: "resend" } })
      setCode("")
      setError(null)
      setNote("New code sent. Use the most recent email.")
    },
  })
  const { noteSent } = resend

  // The modal stays mounted: an abandoned code is cleared, and opening means one was just sent.
  useEffect(() => {
    if (!open) return
    setCode("")
    setError(null)
    setNote(null)
    noteSent()
  }, [open, noteSent])

  // Digits only, never truncated: a longer value is shown and blocks submission.
  const tooLong = code.length > OTP_LENGTH
  const complete = code.length === OTP_LENGTH

  function submit(e: React.FormEvent) {
    e.preventDefault()
    // No auto-submit: a mistyped last digit would spend one of three attempts on deleting the account.
    if (!complete || pending) return
    setError(null)
    setNote(null)
    start(async () => {
      // On success this redirects (and the closed page says so to analytics).
      const res = await closeAccount(code)
      if (res.ok) return
      if (res.stale) onStale()
      else setError(res.error)
    })
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={(next) => {
        // No dismissal mid-request: the shopper must never be unsure whether the account was deleted.
        if (!next && !pending) onClose()
      }}
    >
      <ResponsiveModalContent data-testid="closure-code-dialog">
        <ResponsiveModalHeader>
          <ResponsiveModalTitle>Enter the code to delete</ResponsiveModalTitle>
          <ResponsiveModalDescription>
            We emailed a 6-digit code to {destination}. You can restore your account until {eraseOn}.
          </ResponsiveModalDescription>
        </ResponsiveModalHeader>

        <form id="closure-code-form" onSubmit={submit} noValidate>
          <label htmlFor="closure-code" className="sr-only">
            Code from your email
          </label>
          <CodeField
            id="closure-code"
            name="code"
            invalid={error !== null}
            aria-describedby={tooLong ? "closure-code-too-long" : undefined}
            autoFocus
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, ""))
              setError(null)
            }}
          />

          {tooLong && (
            <p id="closure-code-too-long" className="mt-2 text-sm text-destructive">
              That&rsquo;s {code.length} digits. An Effy code is always {OTP_LENGTH}.
            </p>
          )}
          {error && (
            <p role="alert" data-testid="closure-error" className="mt-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <p aria-live="polite" className="mt-3 text-sm text-muted-foreground">
            {note ? `${note} ` : "Didn't get it? "}
            {resend.atCeiling ? (
              "We can't send another code right now. Please try again later."
            ) : resend.remaining > 0 ? (
              <span data-testid="closure-resend-countdown">Resend in {resend.remaining}s</span>
            ) : (
              <button
                type="button"
                data-testid="closure-resend"
                disabled={!resend.canResend || pending}
                onClick={() => void resend.resend().catch(() => undefined)}
                className="font-medium text-primary underline underline-offset-2 disabled:opacity-60"
              >
                {resend.sending ? "Sending…" : "Resend code"}
              </button>
            )}
          </p>
        </form>

        <ResponsiveModalFooter className="mt-6 flex flex-row justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending} data-testid="closure-cancel">
            Keep my account
          </Button>
          <Button
            type="submit"
            form="closure-code-form"
            variant="destructive"
            disabled={pending || !complete}
            aria-busy={pending}
            data-testid="closure-confirm"
          >
            {pending ? "Deleting…" : "Delete my account"}
          </Button>
        </ResponsiveModalFooter>
      </ResponsiveModalContent>
    </ResponsiveModal>
  )
}
