import { useState } from "react"

import { isDomainError } from "@effy/api-client"
import { DELIVERY_NOTE_MAX, HANDOVER_LABEL, phoneProblem, phoneProblemWords, type HandoverPreference } from "@effy/shared-types"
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from "@effy/design-system/ui"

import { useChangeDeliveryDetails } from "../queries"

/** Pilot fix 25: what each refusal means, in back-office's own words (the server's are never shown). */
const REFUSAL: Record<string, string> = {
  not_paid: "Only a paid order's delivery details can be corrected.",
  out_for_delivery: "It's already out for delivery or with the courier, so the address can't be changed here. Call the driver or the courier.",
  coverage_changed: "That postcode isn't delivered the way this order is. For an Effy order outside Effy's area, send it by courier first.",
}

type Draft = {
  recipientName: string
  line1: string
  line2: string
  city: string
  region: string
  postalCode: string
  phone: string
  handover: HandoverPreference | ""
  note: string
  reason: string
}

const str = (v: unknown) => (typeof v === "string" ? v : "")

/** Field problems before anything is sent, by the same rules the server applies. */
function problemsOf(d: Draft): Record<string, string> {
  const out: Record<string, string> = {}
  if (!d.recipientName.trim()) out.recipientName = "Enter the recipient's name."
  if (!d.line1.trim()) out.line1 = "Enter the street address."
  if (!d.city.trim()) out.city = "Enter the suburb."
  if (!d.region.trim()) out.region = "Enter the state."
  if (!/^\d{4}$/.test(d.postalCode.trim())) out.postalCode = "A postcode is four digits."
  const phone = phoneProblem(d.phone)
  if (phone) out.phone = phoneProblemWords(phone)
  if (Array.from(d.note).length > DELIVERY_NOTE_MAX) out.note = `Keep the note to ${DELIVERY_NOTE_MAX} characters.`
  if (!d.reason.trim()) out.reason = "Say why the details are changing."
  return out
}

interface Props {
  orderId: string
  address: Record<string, unknown>
  instructions: { handover: HandoverPreference | null; note: string | null } | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Correct where and how a paid order is delivered, until it is out for delivery. The server re-checks the postcode against
 * how the order is delivered and keeps the before, the after and the reason (shown in the order's activity).
 */
export function ChangeDeliveryDetailsDialog({ orderId, address, instructions, open, onOpenChange }: Props) {
  const change = useChangeDeliveryDetails(orderId)
  const initial: Draft = {
    recipientName: str(address.recipientName),
    line1: str(address.line1),
    line2: str(address.line2),
    city: str(address.city),
    region: str(address.region),
    postalCode: str(address.postalCode),
    phone: str(address.phone),
    handover: instructions?.handover ?? "",
    note: instructions?.note ?? "",
    reason: "",
  }
  const [d, setD] = useState<Draft>(initial)
  const [shown, setShown] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD({ ...d, [k]: e.target.value })

  function save() {
    const problems = problemsOf(d)
    setShown(problems)
    setError(null)
    if (Object.keys(problems).length > 0) return
    change.mutate(
      {
        address: {
          recipientName: d.recipientName.trim(), line1: d.line1.trim(), line2: d.line2.trim() || null, city: d.city.trim(),
          region: d.region.trim(), postalCode: d.postalCode.trim(), phone: d.phone.trim(),
        },
        instructions: { handover: d.handover || null, note: d.note.trim() || null },
        reason: d.reason.trim(),
      },
      {
        onSuccess: () => {
          toast.success("Saved. The driver and the customer see the new details.")
          onOpenChange(false)
        },
        onError: (err) => {
          setError(isDomainError(err) && err.code && REFUSAL[err.code] ? REFUSAL[err.code]! : "Couldn't save the details. Check them and try again.")
        },
      },
    )
  }

  const field = (k: keyof Draft, label: string, props: Record<string, unknown> = {}) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`dd-${k}`}>{label}</Label>
      <Input id={`dd-${k}`} value={d[k]} onChange={set(k)} aria-invalid={Boolean(shown[k])} {...props} />
      {shown[k] ? <p className="text-xs text-destructive">{shown[k]}</p> : null}
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Correct delivery details</DialogTitle>
          <DialogDescription>
            Until it's out for delivery. Labels already printed show the old address - ask the shop to reprint them.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("recipientName", "Recipient")}
          {field("phone", "Phone", { type: "tel", autoComplete: "tel" })}
          <div className="sm:col-span-2">{field("line1", "Street address")}</div>
          <div className="sm:col-span-2">{field("line2", "Unit, building (optional)")}</div>
          {field("city", "Suburb")}
          <div className="grid grid-cols-2 gap-3">
            {field("region", "State")}
            {field("postalCode", "Postcode", { inputMode: "numeric" })}
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="dd-handover">Hand-over</Label>
            <Select value={d.handover || "none"} onValueChange={(v) => setD({ ...d, handover: v === "none" ? "" : (v as HandoverPreference) })}>
              <SelectTrigger id="dd-handover" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No preference</SelectItem>
                {Object.entries(HANDOVER_LABEL).map(([k, w]) => (
                  <SelectItem key={k} value={k}>
                    {w}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="dd-note">Note for the driver (optional)</Label>
            <Textarea id="dd-note" value={d.note} onChange={set("note")} rows={2} />
            {shown.note ? <p className="text-xs text-destructive">{shown.note}</p> : null}
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="dd-reason">Why</Label>
            <Textarea id="dd-reason" value={d.reason} onChange={set("reason")} rows={2} placeholder="The customer rang: wrong street number" />
            {shown.reason ? <p className="text-xs text-destructive">{shown.reason}</p> : null}
          </div>
        </div>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={change.isPending} onClick={save}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
