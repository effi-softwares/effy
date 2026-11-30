import { useState } from "react"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { KeyRound, LockOpen } from "lucide-react"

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
} from "@effy/design-system/ui"
import type { AdminDriverProfile } from "@effy/shared-types"
import { Callout, DetailRows, Panel, StatusWord } from "@effy/web-kit/patterns"

import { formatDate, when } from "@/features/phones/model"
import { phoneErrorText } from "@/features/phones/queries"
import { clearPin, unlockPin } from "@/features/phones/repo"
import { track } from "@/lib/telemetry"

import { driverKeys } from "../queries"

/** A driver's PIN for Effy phones (124): whether there is one, and whether it is locked. Never the PIN. */
export function DriverPinPanel({ driver, canManage }: { driver: AdminDriverProfile; canManage: boolean }) {
  const qc = useQueryClient()
  const [clearing, setClearing] = useState(false)
  const change = useMutation({
    mutationFn: (action: "unlocked" | "cleared") =>
      action === "unlocked" ? unlockPin(driver.id) : clearPin(driver.id),
    onSuccess: (_out, action) => {
      track({ name: "driver_pin_changed", action })
      setClearing(false)
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: driverKeys.detail(driver.id) }),
  })
  const { pin, phoneSession } = driver

  return (
    <Panel
      tour="driver.pin"
      title="Signing in on Effy phones"
      actions={pin.state === "locked" ? <StatusWord tone="problem">PIN locked</StatusWord> : undefined}
    >
      <div className="space-y-4">
        {pin.state === "locked" && pin.lockedAt ? (
          <Callout tone="muted" title="PIN locked">
            After 5 wrong tries{pin.lockedPhone ? ` on ${pin.lockedPhone.name}` : ""}, {when(pin.lockedAt)}. They can
            still sign in with an email code and choose a new PIN.
          </Callout>
        ) : null}
        <DetailRows
          tight
          rows={[
            {
              label: "PIN",
              value:
                pin.state === "none"
                  ? "Not set"
                  : `Set${pin.changedAt ? ` · last changed ${formatDate(pin.changedAt)}` : ""}`,
            },
            {
              label: "Signed in on",
              value: phoneSession ? (
                <>
                  <Link to="/phones/$phoneId" params={{ phoneId: phoneSession.phoneId }} className="link">
                    {phoneSession.phoneName}
                  </Link>{" "}
                  · since {when(phoneSession.since)}
                </>
              ) : (
                "No phone"
              ),
            },
          ]}
        />
        {change.isError && !clearing ? (
          <p role="alert" className="text-sm text-destructive">
            {phoneErrorText(change.error)}
          </p>
        ) : null}
        {canManage && pin.state !== "none" ? (
          <div className="flex flex-wrap gap-2">
            {pin.state === "locked" ? (
              <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate("unlocked")}>
                <LockOpen aria-hidden="true" />
                Unlock PIN
              </Button>
            ) : null}
            <Button variant="outline" disabled={change.isPending} onClick={() => setClearing(true)}>
              <KeyRound aria-hidden="true" />
              Clear PIN…
            </Button>
          </div>
        ) : null}
      </div>

      <AlertDialog
        open={clearing}
        onOpenChange={(o) => {
          setClearing(o)
          change.reset()
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear {driver.name}'s PIN?</AlertDialogTitle>
            <AlertDialogDescription>
              It stops working on every Effy phone straight away. Next time they sign in on one, it's with an email
              code, and they choose a new PIN before reaching their work. They get an email saying it was cleared.
            </AlertDialogDescription>
          </AlertDialogHeader>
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
                change.mutate("cleared")
              }}
            >
              {change.isPending ? "Clearing…" : "Clear PIN"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  )
}
