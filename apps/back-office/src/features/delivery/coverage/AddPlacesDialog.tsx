import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { useDebouncedValue } from "@effy/web-kit"

import type { AddCoveragePostcodesResult, CoveragePlaceResultDTO } from "@effy/shared-types"
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from "@effy/design-system/ui"

import { coverageError } from "../errorText"
import { coveragePlacesQuery, useAddCoveragePostcodes } from "../queries"

/** "3121, 3141 and 2 more" - what an import could not add, and why, in a line each. */
function importSummary(r: AddCoveragePostcodesResult): string[] {
  const list = (codes: string[]) => (codes.length > 6 ? `${codes.slice(0, 6).join(", ")} and ${codes.length - 6} more` : codes.join(", "))
  const malformed = r.refused.filter((x) => x.why === "malformed").map((x) => x.postcode || "(blank)")
  const noDistance = r.refused.filter((x) => x.why === "no_distance").map((x) => x.postcode)
  const noLocation = r.refused.filter((x) => x.why === "no_location").map((x) => x.postcode)
  return [
    `${r.added.length} added.`,
    ...(r.alreadyListed.length ? [`Already on the list: ${list(r.alreadyListed)}.`] : []),
    ...(malformed.length ? [`Not a known postcode: ${list(malformed)}.`] : []),
    ...(noDistance.length ? [`No known location, so add these one by one with a distance: ${list(noDistance)}.`] : []),
    ...(noLocation.length ? [`No location for drivers' routes, so these can't be listed: ${list(noLocation)}.`] : []),
  ]
}

export function AddPlacesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const add = useAddCoveragePostcodes()
  const [q, setQ] = useState("")
  const term = useDebouncedValue(q.trim())
  const search = useQuery({ ...coveragePlacesQuery(term), enabled: open && term.length >= 2 })
  const results = term.length >= 2 ? (search.data?.results ?? null) : null
  const [picked, setPicked] = useState<Map<string, CoveragePlaceResultDTO>>(new Map())
  const [manual, setManual] = useState<Record<string, string>>({})
  const [pasted, setPasted] = useState("")
  const [imported, setImported] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const exact = /^[0-9]{4}$/.test(term) ? search.data?.results.find((r) => r.postcode === term && !r.listed) : undefined
  useEffect(() => {
    if (!exact) return
    setPicked((m) => (m.has(exact.postcode) ? m : new Map(m).set(exact.postcode, exact)))
  }, [exact])

  function reset() {
    setQ("")
    setPicked(new Map())
    setManual({})
    setPasted("")
    setImported(null)
    setError(null)
  }

  function toggle(r: CoveragePlaceResultDTO) {
    setPicked((m) => {
      const next = new Map(m)
      if (next.has(r.postcode)) next.delete(r.postcode)
      else next.set(r.postcode, r)
      return next
    })
  }

  const chosen = [...picked.values()]
  const missingDistance = chosen.some((r) => r.computedDistanceKm === null && !(manual[r.postcode] ?? "").trim())

  async function submit() {
    setError(null)
    try {
      await add.mutateAsync({
        postcodes: chosen.map((r) => ({
          postcode: r.postcode,
          manualDistanceKm: r.computedDistanceKm === null ? (manual[r.postcode] ?? "").trim() : null,
        })),
      })
      reset()
      onOpenChange(false)
    } catch (err) {
      setError(coverageError(err))
    }
  }

  const pastedCodes = [...new Set(pasted.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean))]

  /** A pasted list goes in one request; what can be listed is listed and the rest is reported. */
  async function importList() {
    setError(null)
    setImported(null)
    try {
      const result = await add.mutateAsync({ postcodes: pastedCodes.map((postcode) => ({ postcode })) })
      setPasted("")
      setImported(importSummary(result))
    } catch (err) {
      setError(coverageError(err))
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset()
        onOpenChange(o)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add places Effy delivers to</DialogTitle>
          <DialogDescription>
            Search a suburb or town. Delivery is decided by postcode, so every place sharing it is added with it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="add-place">Place or postcode</Label>
            <Input
              id="add-place"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Richmond or 3121"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault()
              }}
            />
          </div>

          {search.isError ? (
            <p className="text-sm text-destructive" role="alert">
              {coverageError(search.error)}
            </p>
          ) : null}
          {results ? (
            results.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="add-none">
                {/^[0-9]+$/.test(term) ? "No place has that postcode." : "No place by that name."}
              </p>
            ) : (
              <ul className="max-h-64 divide-y overflow-y-auto rounded-md border text-sm" data-testid="add-results">
                {results.map((r) => (
                  <li key={r.postcode} className="px-3 py-2">
                    <label className="flex items-start gap-3">
                      <Checkbox
                        className="mt-0.5"
                        disabled={r.listed}
                        checked={picked.has(r.postcode)}
                        onCheckedChange={() => toggle(r)}
                        aria-label={`${r.matched} ${r.state ?? ""} ${r.postcode}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{r.matched}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          · {r.state ?? "-"} · <span className="font-mono">{r.postcode}</span>
                        </span>
                        {r.listed ? <span className="ml-2 text-muted-foreground">Already on the list</span> : null}
                        <span className="block text-muted-foreground">
                          {r.places.length > 1
                            ? `Also brings ${r.places
                              .filter((p) => p !== r.matched)
                              .slice(0, 6)
                              .join(", ")}${r.places.length > 7 ? "…" : ""}. `
                            : ""}
                          {r.computedDistanceKm !== null
                            ? `${r.computedDistanceKm} km from the pricing point.`
                            : "No known location - its distance must be entered."}
                        </span>
                      </span>
                    </label>
                    {picked.has(r.postcode) && r.computedDistanceKm === null ? (
                      <div className="ml-7 mt-2 flex items-center gap-2">
                        <Label htmlFor={`km-${r.postcode}`}>Distance from the pricing point (km)</Label>
                        <Input
                          id={`km-${r.postcode}`}
                          className="w-28"
                          inputMode="decimal"
                          value={manual[r.postcode] ?? ""}
                          onChange={(e) => setManual((m) => ({ ...m, [r.postcode]: e.target.value }))}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )
          ) : null}

          <div className="space-y-2 border-t pt-4">
            <Label htmlFor="add-paste">Or paste a list of postcodes</Label>
            <Textarea
              id="add-paste"
              rows={3}
              placeholder="3121, 3141, 3181"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <Button variant="outline" size="sm" disabled={add.isPending || pastedCodes.length === 0} onClick={() => void importList()}>
              Add {pastedCodes.length > 0 ? `${pastedCodes.length} from the list` : "the list"}
            </Button>
            {imported ? (
              <ul role="status" className="space-y-1 text-sm" data-testid="add-imported">
                {imported.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>

          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          {results && results.length > 0 && chosen.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="add-hint">
              Tick the postcodes to add.
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              reset()
              onOpenChange(false)
            }}
          >
            Cancel
          </Button>
          <Button disabled={add.isPending || chosen.length === 0 || missingDistance} onClick={() => void submit()}>
            Add {chosen.length > 0 ? `${chosen.length} postcode${chosen.length === 1 ? "" : "s"}` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
