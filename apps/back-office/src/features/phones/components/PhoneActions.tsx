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
  buttonVariants,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
} from "@effy/design-system/ui"
import type { PhoneRecord, PhoneRemovedReason } from "@effy/shared-types"

import { track } from "@/lib/telemetry"

import { ago, REMOVED_LABEL } from "../model"
import { phoneErrorText, phoneQuery, PHONES_ROOT } from "../queries"
import { removePhone, renamePhone } from "../repo"

function useChange<V>(phone: PhoneRecord, run: (v: V) => Promise<PhoneRecord>, action: "renamed" | "removed") {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: (out) => {
      qc.setQueryData(phoneQuery(phone.id).queryKey, out)
      void qc.invalidateQueries({ queryKey: PHONES_ROOT })
      track({ name: "phone_changed", action })
    },
    // Somebody else changed it: show theirs.
    onError: () => void qc.invalidateQueries({ queryKey: phoneQuery(phone.id).queryKey }),
  })
}

export function RenamePhoneDialog({
  phone,
  open,
  onOpenChange,
}: {
  phone: PhoneRecord
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const [name, setName] = useState(phone.name)
  const change = useChange(phone, (n: string) => renamePhone(phone.id, n, phone.revision), "renamed")
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        setName(phone.name)
        change.reset()
      }}
    >
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            change.mutate(name, { onSuccess: () => onOpenChange(false) })
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename {phone.name}</DialogTitle>
            <DialogDescription>The phone shows the new name the next time it is opened.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="rename-phone">Phone name</Label>
            <Input
              id="rename-phone"
              value={name}
              maxLength={40}
              required
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          {change.isError ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {phoneErrorText(change.error)}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={change.isPending || name.trim() === ""}>
              {change.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const REASONS = Object.keys(REMOVED_LABEL) as PhoneRemovedReason[]

export function RemovePhoneDialog({
  phone,
  open,
  onOpenChange,
}: {
  phone: PhoneRecord
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const [reason, setReason] = useState<PhoneRemovedReason>("lost")
  const change = useChange(phone, (r: PhoneRemovedReason) => removePhone(phone.id, r, phone.revision), "removed")
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        change.reset()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {phone.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {phone.signedIn
              ? `${phone.signedIn.name} is signed in on it and will be signed out of every phone within a minute. `
              : ""}
            No PIN will work on it again; it goes back to the email code.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="rounded-lg bg-muted px-4 py-3 text-sm">
          It last reached Effy <strong>{ago(phone.lastSeenAt)}</strong>. Anything it has saved and not sent will be
          refused.
        </p>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Why are you removing it?</legend>
          <RadioGroup value={reason} onValueChange={(v) => setReason(v as PhoneRemovedReason)}>
            {REASONS.map((r) => (
              <div key={r} className="flex items-center gap-2">
                <RadioGroupItem id={`remove-${r}`} value={r} />
                <Label htmlFor={`remove-${r}`} className="font-normal">
                  {REMOVED_LABEL[r]}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>
        {change.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {phoneErrorText(change.error)}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: "destructive" })}
            disabled={change.isPending}
            onClick={(e) => {
              e.preventDefault()
              change.mutate(reason, { onSuccess: () => onOpenChange(false) })
            }}
          >
            {change.isPending ? "Removing…" : "Remove phone"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
