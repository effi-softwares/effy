import { useState } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { isDomainError } from "@effy/api-client"
import { OPERATING_TZ, SHOP_OPENING_WORDS, type ShopOpeningDTO, type ShopOpeningRequest } from "@effy/shared-types"
import { Button, DateField, Input, Label, toast } from "@effy/design-system/ui"
import { Panel } from "@effy/web-kit/patterns"

import { api } from "@/lib/api"

/**
 * Pilot fix 29: when this warehouse is selling, as Effy sees it - its own pause and closed days, and Effy's. Effy can set or lift
 * either; what Effy sets the warehouse cannot lift.
 */
const effyDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: OPERATING_TZ }).format(d)
const DAY_WORDS = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
const dayWords = (day: string) => DAY_WORDS.format(new Date(`${day}T12:00:00Z`))
const TIME_WORDS = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: OPERATING_TZ })
const WHO = { shop: "the warehouse", effy: "Effy" } as const

export function ShopOpeningPanel({ shopId, canManage }: { shopId: string; canManage: boolean }) {
  const qc = useQueryClient()
  const key = ["shops", shopId, "opening"] as const
  const opening = useQuery({ queryKey: key, queryFn: () => api.get<ShopOpeningDTO>(`/admin/v1/shops/${shopId}/opening`) })
  const save = useMutation({
    mutationFn: (body: ShopOpeningRequest) => api.put<ShopOpeningDTO>(`/admin/v1/shops/${shopId}/opening`, body),
    onSuccess: (data) => qc.setQueryData(key, data),
  })
  const [note, setNote] = useState("")
  const [adding, setAdding] = useState("")
  const o = opening.data
  if (!o) return null
  const today = effyDay(new Date())
  const days = o.closedDays.map((d) => ({ day: d.day, note: d.note }))
  const pause = o.pause ? { until: o.pause.until, note: o.pause.note } : null
  const send = (body: ShopOpeningRequest, done: string) =>
    save.mutate(body, {
      onSuccess: () => toast.success(done),
      onError: (err) => toast.error(isDomainError(err) && err.status === 400 ? "Check the dates and try again." : "That didn't save. Try again."),
    })

  return (
    <Panel tour="warehouse.opening" title="Opening" description="When this warehouse is selling. While it isn't, its products are hidden; while paused or closed, no driver is sent.">
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted-foreground">Now</dt>
        <dd>{o.sellingNow ? "Selling" : o.status !== "active" ? "Not selling - the warehouse isn't active" : o.pause ? "Paused" : "Closed today"}</dd>
        {o.pause ? (
          <>
            <dt className="text-muted-foreground">Paused</dt>
            <dd>
              By {WHO[o.pause.by]} · {o.pause.until ? `until ${TIME_WORDS.format(new Date(o.pause.until))}` : "until reopened"}
              {o.pause.note ? ` · ${o.pause.note}` : ""}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Closed days</dt>
        <dd>{o.closedDays.length === 0 ? "None" : o.closedDays.map((d) => `${dayWords(d.day)}${d.by === "effy" ? " (Effy)" : ""}`).join(", ")}</dd>
      </dl>
      {canManage ? (
        <div className="mt-4 space-y-3">
          {o.pause ? (
            <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => send({ pause: null, closedDays: days }, "Reopened.")}>
              Reopen
            </Button>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="bo-pause-note">Pause - why</Label>
                <Input id="bo-pause-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="w-72" placeholder={SHOP_OPENING_WORDS.setByEffy} />
              </div>
              <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => send({ pause: { until: null, note: note.trim() || null }, closedDays: days }, "Paused.")}>
                Pause until reopened
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="bo-closed-day">Close on a day</Label>
              <DateField id="bo-closed-day" value={adding} min={today} onChange={(v) => setAdding(v || "")} className="w-44" />
            </div>
            <Button variant="outline" size="sm" disabled={!adding || save.isPending} onClick={() => { send({ pause, closedDays: [...days, { day: adding, note: null }] }, "Closed day added."); setAdding("") }}>
              Add
            </Button>
            {o.closedDays.length > 0 ? (
              <Button variant="ghost" size="sm" disabled={save.isPending} onClick={() => send({ pause, closedDays: [] }, "Closed days cleared.")}>
                Clear closed days
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </Panel>
  )
}
