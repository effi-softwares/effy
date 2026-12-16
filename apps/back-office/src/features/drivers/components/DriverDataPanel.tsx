import { useState } from "react"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Archive, Eraser } from "lucide-react"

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
  Input,
  Label,
  Textarea,
  toast,
} from "@effy/design-system/ui"
import { DRIVER_PERSONAL_ITEMS, OPERATING_TZ, type AdminDriverProfile } from "@effy/shared-types"
import { DetailRows, Panel } from "@effy/web-kit/patterns"

import { driverKeys } from "../queries"
import { erasePersonal, holdErasure, releaseErasureHold } from "../repo"

const DAY = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: OPERATING_TZ })
const day = (d: string) => DAY.format(new Date(d.length === 10 ? `${d}T12:00:00Z` : d))

/**
 * 131: what happens to a departed driver's data - when their personal details go, when their work record stops naming
 * them, any hold. Administrators can erase now or keep it for now; everyone else reads the dates.
 */
export function DriverDataPanel({ driver, isAdmin }: { driver: AdminDriverProfile; isAdmin: boolean }) {
  const r = driver.retention
  const qc = useQueryClient()
  const [erasing, setErasing] = useState(false)
  const [holding, setHolding] = useState(false)
  const [typed, setTyped] = useState("")
  const [reason, setReason] = useState("")
  const done = (msg: string) => () => {
    void qc.invalidateQueries({ queryKey: driverKeys.all })
    toast.success(msg)
  }
  const failed = () => toast.error("That didn't work. Reload the page and try again.")
  const erase = useMutation({ mutationFn: () => erasePersonal(driver.id, typed), onSuccess: done("Personal details erased."), onError: failed })
  const hold = useMutation({ mutationFn: () => holdErasure(driver.id, reason), onSuccess: done("Their data will be kept until you release it."), onError: failed })
  const release = useMutation({ mutationFn: () => releaseErasureHold(driver.id), onSuccess: done("Hold released."), onError: failed })
  if (!r) return null

  const personal = r.personalErasedAt
    ? `Erased on ${day(r.personalErasedAt)}${r.erasing ? " (sign-in and app data still being removed)" : ""}`
    : r.hold
      ? "Held - not erased while the hold stands"
      : `Will be erased on ${day(r.personalEraseOn)}`
  const work = r.anonymisedAt ? `No longer names them since ${day(r.anonymisedAt)}` : `Kept until ${day(r.anonymiseOn)}`

  return (
    <Panel tour="driver.data" title="Their data" icon={<Archive aria-hidden="true" />}>
      <div className="space-y-4">
        <DetailRows
          tight
          rows={[
            { label: "Left on", value: day(r.leftOn) },
            { label: "Personal details", value: personal },
            { label: "Work record", value: work },
            ...(r.hold ? [{ label: "Held because", value: r.hold.reason }] : []),
          ]}
        />
        {isAdmin && !r.personalErasedAt ? (
          <div className="grid gap-2">
            {r.hold ? (
              <Button variant="outline" onClick={() => release.mutate()} disabled={release.isPending}>
                Release the hold
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setHolding(true)}>
                  Keep for now…
                </Button>
                <Button variant="destructive" onClick={() => setErasing(true)}>
                  <Eraser aria-hidden="true" />
                  Erase personal details now…
                </Button>
              </>
            )}
          </div>
        ) : null}
      </div>

      <AlertDialog open={erasing} onOpenChange={(o) => { setErasing(o); setTyped("") }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Erase ${driver.name}'s personal details?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {`Their ${DRIVER_PERSONAL_ITEMS.replace(/^your /, "").replaceAll("your ", "")} are erased now, and their sign-in account is deleted. Their work record stays. This can't be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="erase-confirm">Type their name to confirm</Label>
            <Input id="erase-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction disabled={typed.trim() !== driver.name.trim() || erase.isPending} onClick={() => erase.mutate()}>
              Erase
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={holding} onOpenChange={(o) => { setHolding(o); setReason("") }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Keep ${driver.name}'s data for now?`}</AlertDialogTitle>
            <AlertDialogDescription>
              Nothing is erased while the hold stands - for an accident claim or a dispute, for example. You'll be reminded once a
              year.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="hold-reason">Why</Label>
            <Textarea id="hold-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={reason.trim() === "" || hold.isPending} onClick={() => hold.mutate()}>
              Keep their data
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  )
}
