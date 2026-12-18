import { useState } from "react"

import { Plus, X } from "lucide-react"

import type { FeePlanKind, FeePlanDTO } from "@effy/shared-types"
import {
  Button,
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@effy/design-system/ui"

import { useSavePlan } from "../queries"
import { GapList } from "./GapList"
import { planFieldErrors, pricingError } from "./gapText"
import { draftFrom, emptyDraft, toInput, type PlanDraft } from "./planDraft"

export function PlanEditor({
  kind,
  source,
  copy,
  canManage,
  onClose,
}: {
  kind: FeePlanKind
  source: FeePlanDTO | null
  copy: boolean
  canManage: boolean
  onClose: () => void
}) {
  const [draft, setDraft] = useState<PlanDraft>(() => (source ? draftFrom(source, copy) : emptyDraft(kind)))
  const [planId, setPlanId] = useState<string | null>(source && !copy ? source.id : null)
  const [saved, setSaved] = useState<FeePlanDTO | null>(source && !copy ? source : null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const save = useSavePlan()

  const editable = canManage && (saved === null || saved.state === "draft")
  const set = (patch: Partial<PlanDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const fieldError = (name: string) =>
    fields[name] ? <p className="text-sm text-destructive">{fields[name]}</p> : null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setFields({})
    try {
      const plan = await save.mutateAsync({ id: planId, body: toInput(kind, draft) })
      setPlanId(plan.id)
      setSaved(plan)
    } catch (err) {
      setFields(planFieldErrors(err))
      setError(pricingError(err))
    }
  }

  const title = saved ? saved.name : kind === "courier" ? "New courier plan" : "New fee plan"
  const amount = (id: keyof PlanDraft, label: string, help?: string) => (
    <div className="space-y-2">
      <Label htmlFor={`plan-${id}`}>{label}</Label>
      <Input
        id={`plan-${id}`}
        inputMode="decimal"
        disabled={!editable}
        value={draft[id] as string}
        onChange={(e) => set({ [id]: e.target.value } as Partial<PlanDraft>)}
      />
      {help ? <p className="text-sm text-muted-foreground">{help}</p> : null}
      {fieldError(id)}
    </div>
  )

  return (
    <Drawer open direction="right" handleOnly onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="overflow-y-auto data-[vaul-drawer-direction=right]:w-[calc(100%-1rem)] data-[vaul-drawer-direction=right]:sm:max-w-2xl">
        <DrawerHeader>
          <DrawerTitle>{title}</DrawerTitle>
          <DrawerDescription>
            {saved?.state === "active"
              ? "In force. A plan that has been active can't be changed - copy it to a new draft."
              : saved?.state === "retired"
                ? "Retired. Kept as the record of what was charged while it was in force."
                : "A draft. Saving does not change any fee; activating does."}
          </DrawerDescription>
        </DrawerHeader>

        <form onSubmit={submit} className="space-y-8 px-4 pb-4">
          {saved && saved.state === "draft" ? <GapList gaps={saved.gaps} /> : null}

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Amounts</h3>
            <div className="space-y-2">
              <Label htmlFor="plan-name">Name</Label>
              <Input
                id="plan-name"
                disabled={!editable}
                value={draft.name}
                onChange={(e) => set({ name: e.target.value })}
              />
              {fieldError("name")}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {amount(
                "baseAmount",
                kind === "courier" ? "Per parcel" : "Base",
                kind === "effy" ? "Every delivery starts here." : "Each parcel starts here; each warehouse's items travel as their own parcels.",
              )}
              {amount("roundingStepAmount", "Round up to", "Every fee is rounded UP to a multiple of this.")}
              {amount("floorAmount", "Minimum fee")}
              {amount("capAmount", "Maximum fee")}
            </div>
          </section>

          {kind === "effy" ? (
            <BandsSection
              title="Distance bands"
              help="From the pricing point, straight line. Leave the last band's limit empty: it prices everything beyond."
              unit="km"
              rows={draft.distanceBands.map((b) => ({ upper: b.upperKm, add: b.addAmount }))}
              editable={editable}
              lastOpenLabel="and beyond"
              error={fields.distanceBands}
              onChange={(rows) => set({ distanceBands: rows.map((r) => ({ upperKm: r.upper, addAmount: r.add })) })}
            />
          ) : null}

          {kind === "courier" ? (
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Parcels</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="plan-maxParcelKg">Heaviest parcel (kg)</Label>
                  <Input
                    id="plan-maxParcelKg"
                    inputMode="decimal"
                    disabled={!editable}
                    value={draft.maxParcelKg}
                    onChange={(e) => set({ maxParcelKg: e.target.value })}
                  />
                  <p className="text-sm text-muted-foreground">
                    A shop's share above it is split evenly into more parcels, each priced on its own.
                  </p>
                  {fieldError("maxParcelGrams")}
                </div>
              </div>
            </section>
          ) : null}

          <BandsSection
            title="Weight bands"
            help={
              kind === "courier"
                ? "Each parcel's weight. The heaviest band must reach the heaviest parcel."
                : "The whole basket's weight. The heaviest band also prices everything above it."
            }
            unit="kg"
            rows={draft.weightBands.map((b) => ({ upper: b.upperKg, add: b.addAmount }))}
            editable={editable}
            lastOpenLabel="and above"
            error={fields.weightBands}
            onChange={(rows) => set({ weightBands: rows.map((r) => ({ upperKg: r.upper, addAmount: r.add })) })}
          />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Basket rules</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {amount(
                "freeOverAmount",
                kind === "courier" ? "Free courier delivery over (optional)" : "Free delivery over (optional)",
                kind === "courier"
                  ? "Off unless set. Effy's free-delivery amount never applies to courier orders."
                  : "Goods after promotions. Waives the whole delivery charge.",
              )}
              {kind === "effy" ? (
                <>
                  {amount("smallOrderUnderAmount", "Small-order fee under (optional)")}
                  {amount("smallOrderFeeAmount", "Small-order fee", "Shown to the customer as its own line.")}
                </>
              ) : null}
            </div>
          </section>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DrawerFooter className="flex-row justify-end gap-2 p-0">
            <Button type="button" variant="ghost" onClick={onClose}>
              Close
            </Button>
            {editable ? (
              <Button type="submit" disabled={save.isPending}>
                {planId ? "Save draft" : "Create draft"}
              </Button>
            ) : null}
          </DrawerFooter>
        </form>
      </DrawerContent>
    </Drawer>
  )
}

function BandsSection({
  title,
  help,
  unit,
  rows,
  editable,
  lastOpenLabel,
  error,
  onChange,
}: {
  title: string
  help: string
  unit: string
  rows: { upper: string; add: string }[]
  editable: boolean
  lastOpenLabel: string
  error?: string
  onChange: (rows: { upper: string; add: string }[]) => void
}) {
  const update = (i: number, patch: Partial<{ upper: string; add: string }>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="text-sm text-muted-foreground">{help}</p>
      <Table className="w-full text-sm">
        <TableHeader>
          <TableRow className="text-left text-muted-foreground">
            <TableHead className="py-1 font-normal">Up to ({unit})</TableHead>
            <TableHead className="py-1 font-normal">Adds</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i} className="border-t">
              <TableCell className="py-2 pr-2">
                <Input
                  aria-label={`${title} ${i + 1} up to`}
                  inputMode="decimal"
                  className="w-32"
                  disabled={!editable}
                  placeholder={i === rows.length - 1 ? lastOpenLabel : ""}
                  value={r.upper}
                  onChange={(e) => update(i, { upper: e.target.value })}
                />
              </TableCell>
              <TableCell className="py-2 pr-2">
                <Input
                  aria-label={`${title} ${i + 1} adds`}
                  inputMode="decimal"
                  className="w-28"
                  disabled={!editable}
                  value={r.add}
                  onChange={(e) => update(i, { add: e.target.value })}
                />
              </TableCell>
              <TableCell className="py-2 text-right">
                {editable ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${title.toLowerCase()} ${i + 1}`}
                    onClick={() => onChange(rows.filter((_, j) => j !== i))}
                  >
                    <X />
                  </Button>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editable ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { upper: "", add: "" }])}>
          <Plus /> Add band
        </Button>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </section>
  )
}
