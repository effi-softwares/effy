import { useState } from "react"

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  RadioGroup,
  RadioGroupItem,
  Textarea,
} from "@effy/design-system/ui"
import { EXCEPTION_OUTCOMES, MAX_DELIVERY_ATTEMPTS, type DeliveryExceptionDTO, type ExceptionOutcome } from "@effy/shared-types"
import { Link } from "@tanstack/react-router"

import { Callout } from "@effy/web-kit/patterns"

import { exceptionMutationError } from "./errorText"
import { reasonLabel } from "./model"
import { useResolveException } from "./queries"

/**
 * Pilot fix 32: each outcome must already be done - the server checks it. Redeliver: a new day or time on the order
 * (at most two attempts). By courier: the order's "Send by courier…". Refunded: a refund on the order; never sent again.
 */
export const OUTCOME_WORDS: Record<ExceptionOutcome, { label: string; hint: string }> = {
  redelivered: { label: "Redeliver", hint: "Choose a new day or time on the order first" },
  courier: { label: "Send by courier", hint: "Use “Send by courier…” on the order first" },
  refunded: { label: "Refund and return to the shop", hint: "Refund on the order first; it isn't sent again" },
  collected: { label: "Customer collected", hint: "Picked up from the hub" },
  other: { label: "Other", hint: "Say what happened below" },
}

export function ResolveDialog({ exception: e, disabled }: { exception: DeliveryExceptionDTO; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [outcome, setOutcome] = useState<ExceptionOutcome | null>(null)
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const resolve = useResolveException()

  const ready = outcome !== null && (outcome !== "other" || note.trim().length > 0)

  async function confirm() {
    setError(null)
    try {
      await resolve.mutateAsync({ id: e.exceptionId, note: note.trim() || null, outcome })
      setOpen(false)
    } catch (err) {
      setError(exceptionMutationError(err))
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => {
          setOutcome(null)
          setNote("")
          setError(null)
          setOpen(true)
        }}
      >
        Mark dealt with
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-140">
          <DialogHeader>
            <DialogTitle>Mark {e.orderNumber} dealt with</DialogTitle>
            <DialogDescription>
              {reasonLabel(e.reason)} · {e.driverName} · attempt {e.attempt} of {MAX_DELIVERY_ATTEMPTS} · the parcel is at
              the hub. Do the next step on the{" "}
              <Link to="/orders/$orderId" params={{ orderId: e.orderId }} className="underline underline-offset-2">
                order
              </Link>
              , then say how it ended here.
            </DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Outcome</legend>
            <RadioGroup
              className="grid gap-2 sm:grid-cols-2"
              value={outcome}
              onValueChange={(v) => setOutcome(v as typeof outcome)}
            >
              {EXCEPTION_OUTCOMES.filter((o) => o !== "redelivered" || e.attempt < MAX_DELIVERY_ATTEMPTS).map((o) => (
                <Label
                  key={o}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border bg-background p-3 text-sm font-normal transition-colors hover:bg-accent/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary-muted/40"
                >
                  <RadioGroupItem value={o} className="mt-0.5" />
                  <span className="grid gap-1">
                    <span className="font-medium">{OUTCOME_WORDS[o].label}</span>
                    <span className="text-xs text-muted-foreground">{OUTCOME_WORDS[o].hint}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor="resolve-note">{outcome === "other" ? "What happened" : "Note (optional)"}</Label>
            <Textarea
              id="resolve-note"
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
              maxLength={500}
              rows={3}
            />
          </div>
          {error ? <Callout tone="destructive" title={error} /> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={resolve.isPending}>
              Cancel
            </Button>
            <Button onClick={() => void confirm()} disabled={!ready || resolve.isPending}>
              {resolve.isPending ? "Saving…" : "Mark dealt with"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
