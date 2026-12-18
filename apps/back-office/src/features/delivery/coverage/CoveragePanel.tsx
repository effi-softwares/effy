import { useEffect, useMemo, useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { MapPin, Plus } from "lucide-react"

import type { CoveragePostcodeDTO } from "@effy/shared-types"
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
} from "@effy/design-system/ui"
import {
  DataTable,
  Facet,
  isFiltered,
  listQueryOptions,
  ResetFilters,
  SearchBox,
  useListState,
  type EffyColumnDef,
} from "@effy/web-kit/data-table"
import { PageHeader, StatusWord } from "@effy/web-kit/patterns"

import { coverageError } from "../errorText"
import { COVERAGE_KEY, useRemoveCoveragePostcode } from "../queries"
import { listCoverage } from "../repo"

import { AddPlacesDialog } from "./AddPlacesDialog"
import { DistanceDialog } from "./DistanceDialog"
import { coverageList } from "./list"
import { PostcodeChecker } from "./PostcodeChecker"

export function CoveragePanel({ canManage }: { canManage: boolean }) {
  const state = useListState(coverageList, useSearch({ strict: false }))
  const filters = state.view.filters
  const [addOpen, setAddOpen] = useState(false)
  const [distanceOf, setDistanceOf] = useState<CoveragePostcodeDTO | null>(null)
  const [removing, setRemoving] = useState<CoveragePostcodeDTO | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const input = { key: COVERAGE_KEY, list: coverageList, view: state.view, fetch: listCoverage }
  const coverage = useQuery(listQueryOptions(input))
  const remove = useRemoveCoveragePostcode()

  const first = coverage.data
  // A note is about what is listed: a new search or filter clears it.
  const filterKey = JSON.stringify([state.view.q, filters])
  useEffect(() => setNote(null), [filterKey])

  async function confirmRemove() {
    if (!removing) return
    setNote(null)
    try {
      await remove.mutateAsync(removing.postcode)
    } catch (err) {
      setNote(coverageError(err))
    } finally {
      setRemoving(null)
    }
  }

  const distanceFacet = filters.review ? "review" : (filters.source ?? null)
  const columns = useMemo(
    () => coverageColumns(canManage ? { onDistance: setDistanceOf, onRemove: setRemoving } : null),
    [canManage],
  )

  return (
    <>
      <PageHeader
        title="Where Effy delivers"
        description="The postcodes Effy's own drivers deliver to, each with its distance from the pricing point. Anywhere else is courier delivery while it is on."
        actions={
          canManage ? (
            <Button data-tour="delivery.add" onClick={() => setAddOpen(true)}>
              <Plus aria-hidden="true" />
              Add places
            </Button>
          ) : undefined
        }
      />

      {first ? (
        <p className="mb-3 text-sm text-muted-foreground" data-testid="coverage-counts">
          {first.counts.listed} postcode{first.counts.listed === 1 ? "" : "s"} listed
          {first.counts.manualDistance > 0 ? ` · ${first.counts.manualDistance} with a distance entered by hand` : ""}
          {first.counts.needsReview > 0 ? ` · ${first.counts.needsReview} to review` : ""}
        </p>
      ) : null}

          <DataTable
            app="back-office"
            label="Postcodes Effy delivers to"
            list={coverageList}
            state={state}
            columns={columns}
            query={coverage}
            queryInput={input}
            rowId={(r) => r.postcode}
            empty={{ icon: MapPin, title: "No postcodes yet", description: "Effy delivers nowhere until a place is added." }}
            above={
              note ? (
                <p className="text-sm font-medium" role="alert">
                  {note}
                </p>
              ) : null
            }
            toolbar={
              <>
                <Facet
                  label="Distance"
                  value={distanceFacet}
                  onChange={(v) =>
                    state.setFilters({ review: v === "review" ? true : undefined, source: v === "manual" || v === "computed" ? v : undefined })
                  }
                  options={[
                    { value: "computed", label: "Worked out" },
                    { value: "manual", label: "Entered by hand" },
                    { value: "review", label: "To review" },
                  ]}
                />
                <Facet
                  label="Farther than"
                  value={filters.minKm ?? null}
                  onChange={(v) => state.setFilter("minKm", v ?? undefined)}
                  options={[
                    { value: "10" as const, label: "10 km" },
                    { value: "25" as const, label: "25 km" },
                    { value: "50" as const, label: "50 km" },
                  ]}
                />
                {isFiltered(state.view) ? <ResetFilters onReset={state.reset} /> : null}
                <SearchBox label="Find in the list" placeholder="Place or postcode" value={state.draftQ} onChange={state.setQ} />
              </>
            }
          />


          <PostcodeChecker />

      <AddPlacesDialog open={addOpen} onOpenChange={setAddOpen} />
      {distanceOf ? <DistanceDialog postcode={distanceOf} onClose={() => setDistanceOf(null)} /> : null}

      <AlertDialog
        open={removing != null}
        onOpenChange={(o) => {
          if (!o) setRemoving(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop delivering to {removing?.postcode}?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.places.length ? `${removing.places.join(", ")} will no longer be Delivered by Effy. ` : ""}
              Orders already placed there are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmRemove()}>Remove from the list</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </>
  )
}

type RowActions = { onDistance: (r: CoveragePostcodeDTO) => void; onRemove: (r: CoveragePostcodeDTO) => void }

function coverageColumns(actions: RowActions | null): EffyColumnDef<CoveragePostcodeDTO>[] {
  return [
    {
      id: "postcode",
      header: "Postcode",
      cell: ({ row }) => (
        <>
          <span className="font-mono font-medium">{row.original.postcode}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground md:hidden">{row.original.places.slice(0, 3).join(", ")}</span>
        </>
      ),
      meta: { label: "Postcode", identifying: true, phone: "primary", sortKey: "postcode" },
    },
    {
      id: "places",
      header: "Places",
      cell: ({ row }) => {
        const r = row.original
        return (
          <>
            {r.places.slice(0, 3).join(", ") || "-"}
            {r.places.length > 3 ? <span className="text-muted-foreground"> +{r.places.length - 3} more</span> : null}
            {r.state ? <span className="text-muted-foreground"> · {r.state}</span> : null}
          </>
        )
      },
      meta: { label: "Places", priority: 2, phone: "hide" },
    },
    {
      id: "distance",
      header: "Distance",
      cell: ({ row }) => {
        const r = row.original
        return (
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">{r.distanceKm} km</span>
            <span className="text-sm text-muted-foreground">{r.distanceSource === "manual" ? "entered by hand" : "worked out"}</span>
            {r.needsReview ? <StatusWord tone="waiting">Review</StatusWord> : null}
          </span>
        )
      },
      meta: { label: "Distance", sortKey: "distance", phone: "trail" },
    },
    ...(actions
      ? [
        {
          id: "actions",
          header: () => <span className="sr-only">Actions</span>,
          cell: ({ row }) => (
            <span className="flex justify-end gap-1">
              <Button variant="outline" size="sm" onClick={() => actions.onDistance(row.original)}>
                Distance
              </Button>
              <Button variant="ghost" size="sm" onClick={() => actions.onRemove(row.original)}>
                Remove
              </Button>
            </span>
          ),
          meta: { label: "Actions", phone: "full", className: "text-right" },
        } satisfies EffyColumnDef<CoveragePostcodeDTO>,
      ]
      : []),
  ]
}
