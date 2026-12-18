import { useState } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarX, CirclePause, CirclePlay } from "lucide-react"

import { isDomainError } from "@effy/api-client"
import { OPERATING_TZ, SHOP_OPENING_WORDS, type ShopOpeningDTO, type ShopOpeningRequest } from "@effy/shared-types"
import {
  Button,
  DateField,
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

import { api } from "@/lib/api"

/** Pilot fix 29: when this shop is selling - a pause, and days it is closed. Changing it needs a shop manager. */
const KEY = ["shop", "opening"] as const

const effyDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: OPERATING_TZ }).format(d)
const DAY_WORDS = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
const dayWords = (day: string) => DAY_WORDS.format(new Date(`${day}T12:00:00Z`))
const TIME_WORDS = new Intl.DateTimeFormat("en-AU", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: OPERATING_TZ })

function refusalWords(err: unknown): string {
  if (isDomainError(err) && err.code === "set_by_effy") return SHOP_OPENING_WORDS.setByEffy
  if (isDomainError(err) && err.kind === "forbidden") return "Only a warehouse manager can change when the warehouse is open."
  return "Couldn't save that. Try again."
}

export function ShopOpening() {
  const qc = useQueryClient()
  const opening = useQuery({ queryKey: KEY, queryFn: () => api.get<ShopOpeningDTO>("/shop/v1/opening") })
  const save = useMutation({
    mutationFn: (body: ShopOpeningRequest) => api.put<ShopOpeningDTO>("/shop/v1/opening", body),
    onSuccess: (data) => qc.setQueryData(KEY, data),
  })
  const [pausing, setPausing] = useState(false)
  const [closing, setClosing] = useState(false)
  const o = opening.data
  if (!o) return null

  const today = effyDay(new Date())
  const closedToday = o.closedDays.some((d) => d.day === today)
  const status = o.status !== "active" ? SHOP_OPENING_WORDS.notActive : o.pause ? SHOP_OPENING_WORDS.paused : closedToday ? SHOP_OPENING_WORDS.closedToday : SHOP_OPENING_WORDS.sellingNow
  const keepDays = o.closedDays.map((d) => ({ day: d.day, note: d.note }))
  const send = (body: ShopOpeningRequest, done: string) =>
    save.mutate(body, { onSuccess: () => toast.success(done), onError: (err) => toast.error(refusalWords(err)) })

  return (
    <section aria-label="Opening" data-tour="availability.opening" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{status}</p>
        <p className="text-sm text-muted-foreground">
          {o.pause
            ? `${o.pause.until ? `Until ${TIME_WORDS.format(new Date(o.pause.until))}` : "Until you reopen"}${o.pause.note ? ` · ${o.pause.note}` : ""}${o.pause.by === "effy" ? ` · ${SHOP_OPENING_WORDS.setByEffy}` : ""}`
            : o.closedDays.length > 0
              ? `Closed ${o.closedDays.slice(0, 3).map((d) => dayWords(d.day)).join(", ")}${o.closedDays.length > 3 ? ` and ${o.closedDays.length - 3} more` : ""}`
              : "No closed days set."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {o.pause ? (
          <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => send({ pause: null, closedDays: keepDays }, "Reopened. Your products are on sale.")}>
            <CirclePlay /> Reopen
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => setPausing(true)}>
            <CirclePause /> Pause sales
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => setClosing(true)}>
          <CalendarX /> Closed days
        </Button>
      </div>
      {pausing ? <PauseDialog onClose={() => setPausing(false)} onPause={(pause) => { send({ pause, closedDays: keepDays }, "Paused. Your products are hidden."); setPausing(false) }} /> : null}
      {closing ? (
        <ClosedDaysDialog
          opening={o}
          today={today}
          onClose={() => setClosing(false)}
          onSave={(closedDays) => {
            send({ pause: o.pause ? { until: o.pause.until, note: o.pause.note } : null, closedDays }, "Closed days saved.")
            setClosing(false)
          }}
        />
      ) : null}
    </section>
  )
}

function PauseDialog({ onClose, onPause }: { onClose: () => void; onPause: (p: { until: string | null; note: string | null }) => void }) {
  const [note, setNote] = useState("")
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
  const pause = (until: string | null) => onPause({ until, note: note.trim() || null })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pause sales</DialogTitle>
          <DialogDescription>Your products are hidden from shoppers and no driver is sent to collect. Orders you already have stay yours.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="pause-note">Why (optional)</Label>
          <Input id="pause-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Fridge broke down" />
        </div>
        <DialogFooter className="flex-wrap">
          <Button variant="outline" onClick={() => pause(at(1))}>For an hour</Button>
          <Button variant="outline" onClick={() => pause(at(4))}>For 4 hours</Button>
          <Button onClick={() => pause(null)}>Until I reopen</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ClosedDaysDialog({ opening, today, onClose, onSave }: {
  opening: ShopOpeningDTO
  today: string
  onClose: () => void
  onSave: (days: { day: string; note: string | null }[]) => void
}) {
  const [days, setDays] = useState(opening.closedDays.map((d) => ({ day: d.day, note: d.note, by: d.by })))
  const [adding, setAdding] = useState<string | null>(null)
  const add = () => {
    if (!adding || days.some((d) => d.day === adding)) return
    setDays([...days, { day: adding, note: null, by: "shop" as const }].sort((a, b) => a.day.localeCompare(b.day)))
    setAdding(null)
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Closed days</DialogTitle>
          <DialogDescription>On these days your products are hidden and no driver is sent.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border">
          {days.length === 0 ? <li className="py-2 text-sm text-muted-foreground">No closed days.</li> : null}
          {days.map((d) => (
            <li key={d.day} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span>
                {dayWords(d.day)}
                {d.by === "effy" ? <span className="text-muted-foreground"> · set by Effy</span> : null}
              </span>
              {d.by === "shop" ? (
                <Button variant="ghost" size="sm" onClick={() => setDays(days.filter((x) => x.day !== d.day))}>Remove</Button>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="flex items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor="closed-day">Add a day</Label>
            <DateField id="closed-day" value={adding ?? ""} min={today} onChange={(v) => setAdding(v || null)} className="w-44" />
          </div>
          <Button variant="outline" disabled={!adding} onClick={add}>Add</Button>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => onSave(days.map((d) => ({ day: d.day, note: d.note })))}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
