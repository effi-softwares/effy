import { useEffect, useState } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"

import {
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
import { formatPhoneCode, type PhoneCodeCreated } from "@effy/shared-types"

import { track } from "@/lib/telemetry"

import { codeQuery, phoneErrorText, PHONES_ROOT } from "../queries"
import { cancelCode, createCode } from "../repo"
import { QrCode } from "./QrCode"

/** Name the phone, then scan one code with it (124). It closes by itself when the phone has used the code. */
export function AddPhoneDialog() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [code, setCode] = useState<PhoneCodeCreated | null>(null)
  const qc = useQueryClient()
  const create = useMutation({ mutationFn: createCode, onSuccess: setCode })

  function close(cancel: boolean) {
    // Leaving an unused code open would let anyone who saw it use it: it is cancelled.
    if (cancel && code) void cancelCode(code.codeId).catch(() => undefined)
    setOpen(false)
    setName("")
    setCode(null)
    create.reset()
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close(true))}>
      <Button data-tour="phones.add" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        Add a phone
      </Button>
      <DialogContent>
        {code ? (
          <ScanStep
            key={code.codeId}
            code={code}
            name={name.trim()}
            onUsed={() => {
              toast.success(`${name.trim()} is now an Effy phone`)
              track({ name: "phone_registered" })
              void qc.invalidateQueries({ queryKey: PHONES_ROOT })
              close(false)
            }}
            onAgain={() => {
              setCode(null)
              create.mutate(name)
            }}
            onCancel={() => close(true)}
          />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              create.mutate(name)
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Add a phone</DialogTitle>
              <DialogDescription>
                Name the phone, then scan a code with it. From then on drivers sign in on it with their own PIN.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="phone-name">Phone name</Label>
              <Input
                id="phone-name"
                value={name}
                maxLength={40}
                required
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
              />
              <p className="text-sm text-muted-foreground">
                Shown on the phone and in this list. Use something written on the phone or its van.
              </p>
            </div>
            {create.isError ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {phoneErrorText(create.error)}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending || name.trim() === ""}>
                {create.isPending ? "Creating…" : "Create code"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

const STEPS = [
  <>On the phone, open the Effy Driver app.</>,
  <>
    Tap <strong>Set up as an Effy phone</strong>.
  </>,
  <>Point the camera at this code.</>,
]

function ScanStep({
  code,
  name,
  onUsed,
  onAgain,
  onCancel,
}: {
  code: PhoneCodeCreated
  name: string
  onUsed: () => void
  onAgain: () => void
  onCancel: () => void
}) {
  const state = useQuery(codeQuery(code.codeId)).data?.state ?? "waiting"
  const left = useSecondsLeft(code.expiresAt)
  const ended = state === "expired" || state === "cancelled" || left === 0

  useEffect(() => {
    if (state === "used") onUsed()
    // Once: the dialog closes on it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle>Set up {name}</DialogTitle>
        <DialogDescription>Scan this code with the phone. It works once.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-6">
        <QrCode value={code.qr} label="Registration code for the phone to scan" />
        <div className="min-w-48 flex-1 space-y-4">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            {STEPS.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <div className="border-t pt-3">
            <p className="text-sm text-muted-foreground">No camera? Type this code on the phone</p>
            <p className="mt-1 font-mono text-xl font-semibold tracking-wider">{formatPhoneCode(code.code)}</p>
          </div>
        </div>
      </div>
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-4 py-3 text-sm"
      >
        <span className="font-medium">{ended ? "This code no longer works." : "Waiting for the phone…"}</span>
        {ended ? null : (
          <span className="tabular-nums text-muted-foreground">
            Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </span>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          {ended ? "Close" : "Cancel this code"}
        </Button>
        {ended ? <Button onClick={onAgain}>Create a new code</Button> : null}
      </DialogFooter>
    </div>
  )
}

/** A clock on the screen, not a read: nothing is fetched by it. */
function useSecondsLeft(until: string): number {
  const read = () => Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000))
  const [left, setLeft] = useState(read)
  useEffect(() => {
    const t = setInterval(() => setLeft(read()), 1000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until])
  return left
}
