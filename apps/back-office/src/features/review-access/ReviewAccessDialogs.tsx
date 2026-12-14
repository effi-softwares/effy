import { useState } from "react"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  toast,
} from "@effy/design-system/ui"
import type { ReviewAccessView, ReviewAccountRow, ReviewSet } from "@effy/shared-types"

import { REVIEW_ACCESS_ROOT } from "./queries"
import { newDriverCode, newPhoneSetupCode, setReviewAccess, unmarkAccount } from "./repo"
import { endDateBounds, phoneCodeDialog, reviewErrorText, setCodeWords, turnOffWords, turnOnWords, unmarkWords } from "./words"

function ErrorLine({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-sm font-medium text-destructive">
      {reviewErrorText(error)}
    </p>
  )
}

/** Turn one set on, or change its end date: a date at most 30 days ahead, ending that day (129 FR-001, amendment B). */
export function TurnOnDialog({
  set,
  on,
  open,
  onOpenChange,
  onDone,
}: {
  set: ReviewSet
  /** Whether the set is on now (the dialog then changes its end date). */
  on: boolean
  open: boolean
  onOpenChange: (o: boolean) => void
  onDone: (next: ReviewAccessView) => void
}) {
  const TURN_ON = turnOnWords(set)
  const bounds = endDateBounds()
  const [endsOn, setEndsOn] = useState("")
  const save = useMutation({
    mutationFn: (day: string) => setReviewAccess(set, { on: true, endsOn: day }),
    onSuccess: (next) => {
      onDone(next)
      onOpenChange(false)
      toast(on ? "End date changed." : "The set is on.")
    },
  })
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        setEndsOn("")
        save.reset()
      }}
    >
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate(endsOn)
          }}
        >
          <DialogHeader>
            <DialogTitle>{on ? "Change the end date" : TURN_ON.title}</DialogTitle>
            <DialogDescription>{TURN_ON.explain}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="review-ends-on">{TURN_ON.label}</Label>
            <Input
              id="review-ends-on"
              type="date"
              required
              min={bounds.min}
              max={bounds.max}
              value={endsOn}
              onChange={(e) => setEndsOn(e.target.value)}
            />
            <p className="text-sm text-muted-foreground">{TURN_ON.hint}</p>
          </div>
          {save.isError ? <ErrorLine error={save.error} /> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || endsOn === ""}>
              {save.isPending ? "Saving…" : on ? "Save" : "Turn on"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function TurnOffDialog({
  set,
  open,
  onOpenChange,
  onDone,
}: {
  set: ReviewSet
  open: boolean
  onOpenChange: (o: boolean) => void
  onDone: (next: ReviewAccessView) => void
}) {
  const TURN_OFF = turnOffWords(set)
  const off = useMutation({
    mutationFn: () => setReviewAccess(set, { on: false }),
    onSuccess: (next) => {
      onDone(next)
      onOpenChange(false)
      toast("The set is off.")
    },
  })
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        off.reset()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{TURN_OFF.title}</AlertDialogTitle>
          <AlertDialogDescription>{TURN_OFF.explain}</AlertDialogDescription>
        </AlertDialogHeader>
        {off.isError ? <ErrorLine error={off.error} /> : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault()
              off.mutate()
            }}
            disabled={off.isPending}
          >
            Turn off
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * A set's driver code (FR-011; amendment B: both of its drivers share it): asked for, then shown ONCE, large, with Copy.
 * Closing the dialog forgets it - the page re-reads and shows only that a code is set.
 */
export function SetCodeDialog({
  set,
  replacing,
  open,
  onOpenChange,
}: {
  set: ReviewSet
  replacing: boolean
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const words = setCodeWords(set)
  return (
    <ShownOnceCodeDialog
      title={words.title}
      explain={words.explain}
      replacing={replacing}
      replacingText="The current code stops working at once, and both of this set's drivers are signed out."
      spaced
      make={() => newDriverCode(set)}
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

/** 129 A: a set's review phone setup code, shown once. */
export function PhoneCodeDialog({
  set,
  replacing,
  open,
  onOpenChange,
}: {
  set: ReviewSet
  replacing: boolean
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const words = phoneCodeDialog(set)
  return (
    <ShownOnceCodeDialog
      title={words.title}
      explain={words.explain}
      replacing={replacing}
      replacingText="The current setup code stops working at once. Phones already set up with it stay until the set is turned off."
      make={() => newPhoneSetupCode(set)}
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

/** Makes a code on request and shows it this once, with Copy. Nothing keeps it. */
function ShownOnceCodeDialog({
  title,
  explain,
  replacing,
  replacingText,
  spaced = false,
  make: makeCode,
  open,
  onOpenChange,
}: {
  title: string
  explain: string
  replacing: boolean
  replacingText: string
  /** Six digits are read out spaced; a nine-character setup code is not. */
  spaced?: boolean
  make: () => Promise<{ code: string }>
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const qc = useQueryClient()
  const make = useMutation({
    mutationFn: makeCode,
    onSettled: () => void qc.invalidateQueries({ queryKey: REVIEW_ACCESS_ROOT }),
  })
  const code = make.data?.code ?? null
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) make.reset()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{code ? explain : replacing ? replacingText : explain}</DialogDescription>
        </DialogHeader>
        {code ? (
          <div className="flex items-center justify-between gap-4 rounded-md border px-4 py-3">
            <span
              className={spaced ? "font-mono text-3xl tracking-[0.3em]" : "font-mono text-2xl tracking-[0.15em]"}
              aria-label={`Code ${code.split("").join(" ")}`}
            >
              {code}
            </span>
            <Button
              variant="outline"
              onClick={() =>
                void navigator.clipboard.writeText(code).then(
                  () => toast("Code copied."),
                  () => toast("Couldn't copy. Select the code and copy it."),
                )
              }
            >
              Copy
            </Button>
          </div>
        ) : null}
        {make.isError ? <ErrorLine error={make.error} /> : null}
        <DialogFooter>
          {code ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button onClick={() => make.mutate()} disabled={make.isPending}>
                {make.isPending ? "Making…" : replacing ? "Replace code" : "Make code"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function UnmarkDialog({
  row,
  open,
  onOpenChange,
  onDone,
}: {
  row: ReviewAccountRow
  open: boolean
  onOpenChange: (o: boolean) => void
  onDone: (next: ReviewAccessView) => void
}) {
  const words = unmarkWords(row.address)
  const unmark = useMutation({
    mutationFn: () => unmarkAccount(row.slot),
    onSuccess: (next) => {
      onDone(next)
      onOpenChange(false)
      toast("Unmarked.")
    },
  })
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        unmark.reset()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{words.title}</AlertDialogTitle>
          <AlertDialogDescription>{words.explain}</AlertDialogDescription>
        </AlertDialogHeader>
        {unmark.isError ? <ErrorLine error={unmark.error} /> : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault()
              unmark.mutate()
            }}
            disabled={unmark.isPending}
          >
            Unmark
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
