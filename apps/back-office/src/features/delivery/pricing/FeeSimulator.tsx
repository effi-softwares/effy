import { useState } from "react"

import { DELIVERY_FEE_LINE_LABEL, type FeePlanKind, type FeePlanDTO, type FeeSimulationDTO } from "@effy/shared-types"
import { Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@effy/design-system/ui"

import { useSimulateFee } from "../queries"
import { pricingError } from "./gapText"

const signed = (amount: string) => (amount.startsWith("-") ? `−$${amount.slice(1)}` : `$${amount}`)

/**
 * Try a plan with the engine checkout uses. Effy: a listed postcode (its distance) or a distance typed in, and the whole
 * order's weight; courier: one weight per warehouse. Beside an Effy fee, the cost per drop and the margin (F5).
 */
export function FeeSimulator({ plans, kind }: { plans: FeePlanDTO[]; kind: FeePlanKind }) {
  const simulate = useSimulateFee()
  const [planId, setPlanId] = useState("")
  const [where, setWhere] = useState("")
  const [kg, setKg] = useState("1")
  const [basket, setBasket] = useState("50.00")
  const [result, setResult] = useState<FeeSimulationDTO | null>(null)
  const [error, setError] = useState<string | null>(null)

  const isPostcode = /^\d{4}$/.test(where.trim())
  const weights = kg
    .split(",")
    .map((w) => w.trim())
    .filter(Boolean)
    .map((w) => Math.round(Number(w) * 1000))
  const canRun = kind === "effy" ? where.trim() !== "" : weights.length > 0 && weights.every((g) => g > 0)

  async function run(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setResult(null)
    try {
      setResult(
        await simulate.mutateAsync(
          kind === "effy"
            ? {
                kind,
                planId: planId || null,
                ...(isPostcode ? { postcode: where.trim() } : { km: where.trim() }),
                grams: weights[0] ?? 0,
                basketAmount: Number(basket || "0").toFixed(2),
              }
            : { kind, planId: planId || null, warehouseGrams: weights, basketAmount: Number(basket || "0").toFixed(2) },
        ),
      )
    } catch (err) {
      setError(pricingError(err))
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={run} className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="sim-plan">Plan</Label>
          <Select
            value={planId || "__none"}
            onValueChange={(raw) => {
              const next = raw === "__none" ? "" : raw
              setPlanId(next)
            }}
          >
            <SelectTrigger id="sim-plan" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">The one in force</SelectItem>
              {plans.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} ({p.state})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {kind === "effy" ? (
            <div className="space-y-2">
              <Label htmlFor="sim-where">Postcode or km</Label>
              <Input id="sim-where" inputMode="decimal" value={where} onChange={(e) => setWhere(e.target.value)} />
            </div>
          ) : null}
          <div className={kind === "effy" ? "space-y-2" : "col-span-2 space-y-2"}>
            <Label htmlFor="sim-kg">{kind === "effy" ? "Weight (kg)" : "Each warehouse's weight (kg, comma separated)"}</Label>
            <Input id="sim-kg" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sim-basket">Basket ($)</Label>
            <Input id="sim-basket" inputMode="decimal" value={basket} onChange={(e) => setBasket(e.target.value)} />
          </div>
        </div>
        <Button type="submit" variant="outline" disabled={simulate.isPending || !canRun}>
          Work it out
        </Button>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </form>

      <div aria-live="polite" className="space-y-3 text-sm">
        {result ? (
          <>
            {result.note ? <p>{result.note}</p> : null}
            {result.fee ? (
              <>
                <div>
                  <p className="font-medium">What the customer sees</p>
                  <dl className="mt-1 divide-y border-y">
                    {result.fee.lines.map((l, i) => (
                      <div key={`${l.kind}-${i}`} className="flex justify-between py-2">
                        <dt>{DELIVERY_FEE_LINE_LABEL[l.kind]}</dt>
                        <dd className="tabular-nums">
                          {signed(l.amount)}
                        </dd>
                      </div>
                    ))}
                    <div className="flex justify-between py-2 font-semibold">
                      <dt>Delivery total</dt>
                      <dd className="tabular-nums">${result.fee.totalAmount}</dd>
                    </div>
                  </dl>
                </div>
                <div>
                  <p className="font-medium">How it was built{result.plan ? ` - ${result.plan.name}` : ""}</p>
                  <dl className="mt-1 divide-y border-y">
                    {result.steps.map((s, i) => (
                      <div key={`${s.label}-${i}`} className="grid grid-cols-[8rem_1fr_auto] gap-2 py-2">
                        <dt className="text-muted-foreground">{s.label}</dt>
                        <dd>{s.detail}</dd>
                        <dd className="tabular-nums">
                          {signed(s.amount)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
                {result.parcels !== null ? (
                  <p className="text-muted-foreground">
                    {result.parcels} {result.parcels === 1 ? "parcel" : "parcels"} - a customer sees one Courier delivery line.
                  </p>
                ) : null}
                {result.costPerDrop !== null && result.margin !== null ? (
                  <dl className="divide-y border-y">
                    <div className="flex justify-between py-2">
                      <dt className="text-muted-foreground">Cost per drop</dt>
                      <dd className="tabular-nums">${result.costPerDrop}</dd>
                    </div>
                    <div className="flex justify-between py-2">
                      <dt className="text-muted-foreground">Fee less the cost</dt>
                      <dd className="tabular-nums">{signed(result.margin)}</dd>
                    </div>
                  </dl>
                ) : null}
              </>
            ) : null}
          </>
        ) : (
          <p className="text-muted-foreground">
            {kind === "effy"
              ? "Enter a listed postcode or a distance to see the fee and every step that built it."
              : "Enter each warehouse's weight to see the parcels, the fee and every step."}
          </p>
        )}
      </div>
    </div>
  )
}
