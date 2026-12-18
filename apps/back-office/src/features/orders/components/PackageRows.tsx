import {
  CANT_SUPPLY_REASON_WORDS,
  DELIVERED_BY_WORDS,
  PARCEL_CUSTODY_WORDS,
  PARCEL_ZONE_WORDS,
  WAREHOUSE_WORDS,
  type AdminParcelDTO,
} from "@effy/shared-types"
import { PackageJourney } from "./PackageJourney"
import { PackageStatusPill } from "@effy/web-kit/console"
import { Box, Snowflake, Store, Thermometer } from "lucide-react"

import { type OrderPackage, journeyOf } from "../model"

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "-"
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso))
}

interface Props {
  packages: OrderPackage[]
  highlight?: { parcelId?: string; packageId?: string }
}

/**
 * Each warehouse's share of the order: its code, bags, journey and arrival (133: read only - the driver engine is its
 * own spec).
 */
export function PackageRows({ packages, highlight }: Props) {
  return (
    <div className="divide-y divide-border [&>*:first-child]:pt-0">
      {packages.map((pkg) => (
        <PackageRow key={pkg.fulfillmentId} pkg={pkg} highlight={highlight} />
      ))}
      {packages.length === 0 ? <p className="text-sm text-muted-foreground">This order has no packages yet.</p> : null}
    </div>
  )
}

function PackageRow({ pkg, highlight }: { pkg: OrderPackage; highlight?: { parcelId?: string; packageId?: string } }) {
  const bags = pkg.parcels ?? []
  const lit = highlight?.packageId === pkg.fulfillmentId || bags.some((b) => b.parcelId === highlight?.parcelId)
  return (
    <div
      id={`package-${pkg.fulfillmentId}`}
      className={`grid scroll-mt-20 gap-6 py-7 ${lit ? "ef-flash" : ""}`}
      data-highlighted={lit || undefined}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="grid size-9 flex-none place-items-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4"
            aria-hidden="true"
          >
            <Store />
          </span>
          <div className="min-w-0">
            <div className="font-semibold">{pkg.shopName}</div>
            <div className="mt-0.5 block text-sm text-muted-foreground">
              {pkg.packageCode ? (
                <>
                  <span className="font-mono" aria-label="Package code">
                    {pkg.packageCode}
                  </span>{" "}
                  ·{" "}
                </>
              ) : null}
              {pkg.itemCount} item{pkg.itemCount === 1 ? "" : "s"} ·{" "}
              {pkg.deliveredBy === "courier" ? DELIVERED_BY_WORDS.courier : DELIVERED_BY_WORDS.effy_driver}
            </div>
          </div>
        </div>
        {pkg.statusView ? <PackageStatusPill view={pkg.statusView} icons /> : null}
      </div>

      <PackageJourney steps={journeyOf(pkg)} />

      {bags.length > 0 ? <BagList bags={bags} highlightParcelId={highlight?.parcelId} /> : null}

      {pkg.cantSupply || pkg.courier ? (
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
          {pkg.cantSupply ? (
            <>
              <dt className="text-muted-foreground">Couldn’t supply</dt>
              <dd>
                {CANT_SUPPLY_REASON_WORDS[pkg.cantSupply.reason]}
                {pkg.cantSupply.note ? ` · “${pkg.cantSupply.note}”` : ""}
                {` · ${pkg.cantSupply.staffName ? `${pkg.cantSupply.staffName}, ` : ""}${formatDate(pkg.cantSupply.at)}`}
              </dd>
            </>
          ) : null}
          {pkg.courier ? (
            <>
              <dt className="text-muted-foreground">{WAREHOUSE_WORDS.sent}</dt>
              <dd className="tabular-nums">
                {formatDate(pkg.courier.sentAt)}
                {" · "}
                {pkg.courier.trackingUrl ? (
                  <a href={pkg.courier.trackingUrl} target="_blank" rel="noreferrer">
                    Tracking link
                  </a>
                ) : (
                  <span className="text-muted-foreground">No tracking link</span>
                )}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}

      {/* Its hand-overs, bag by bag, are in the order's activity (104). */}
      {pkg.arrival ? (
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
          <dt className="text-muted-foreground">Arrived</dt>
          <dd className="tabular-nums">{formatDate(pkg.arrival.arrivedAt)}</dd>
          <dt className="text-muted-foreground">Recorded</dt>
          <dd>
            {pkg.arrival.source === "driver_proof"
              ? "By an Effy driver, with proof"
              : pkg.arrival.source === "staff_recorded"
                ? "By back-office"
                : "Reported by the carrier"}
          </dd>
          {pkg.arrival.proof ? <ProofRows proof={pkg.arrival.proof} /> : null}
        </dl>
      ) : null}
    </div>
  )
}

const ZONE_ICON = { ambient: Box, chilled: Thermometer, frozen: Snowflake } as const

/** Its bags: each with its code, its temperature, whether its label is printed, and where it is. */
function BagList({ bags, highlightParcelId }: { bags: AdminParcelDTO[]; highlightParcelId?: string }) {
  return (
    <ul aria-label="Bags" className="m-0 list-none divide-y divide-border overflow-hidden rounded-lg border p-0">
      {bags.map((b) => {
        const Zone = ZONE_ICON[b.zone]
        const lit = b.parcelId === highlightParcelId
        return (
          <li
            key={b.parcelId}
            id={`parcel-${b.parcelId}`}
            aria-current={lit ? "true" : undefined}
            className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 ${lit ? "bg-primary-muted" : ""} ${b.voided ? "text-muted-foreground" : ""}`}
          >
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4"
            >
              <Zone />
            </span>
            <span className="min-w-0">
              <span className="block font-medium tabular-nums">
                {b.voided ? <s>Bag {b.seq}</s> : `Bag ${b.seq} of ${b.of}`} · {PARCEL_ZONE_WORDS[b.zone]}
              </span>
              <span className="block text-[13px] text-muted-foreground">
                {b.voided
                  ? "Removed"
                  : [
                      b.seq === 1 ? "Carries the package code" : "Its own label",
                      b.printedCount === 0
                        ? "not printed"
                        : b.printedCount === 1
                          ? "printed"
                          : `printed ${b.printedCount}×`,
                    ].join(" · ")}
              </span>
            </span>
            <span className="flex items-center gap-3 text-[13px]">
              <span className="rounded-sm border px-2 py-0.5 font-mono text-xs">
                {b.voided ? <s>{b.code}</s> : b.code}
              </span>
              <span className="min-w-24 text-right text-muted-foreground">
                {b.voided ? "—" : PARCEL_CUSTODY_WORDS[b.custody]}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

const PROOF_METHOD: Record<string, string> = {
  photo: "Photo at the door",
  signature: "Signed for",
  contactless: "Left without contact, with a photo",
}

/** Pilot fix 23: what the driver captured, for support's "I never got it". The picture is a short-lived signed link. */
function ProofRows({ proof }: { proof: NonNullable<NonNullable<OrderPackage["arrival"]>["proof"]> }) {
  return (
    <>
      <dt className="text-muted-foreground">Proof</dt>
      <dd>
        {PROOF_METHOD[proof.method] ?? proof.method}
        {proof.driverName ? ` · ${proof.driverName}` : ""} · <span className="tabular-nums">{formatDate(proof.capturedAt)}</span>
      </dd>
      {proof.note ? (
        <>
          <dt className="text-muted-foreground">Driver's note</dt>
          <dd>{proof.note}</dd>
        </>
      ) : null}
      {proof.imageUrl ? (
        <>
          <dt className="sr-only">Picture</dt>
          <dd className="sm:col-start-2">
            <a href={proof.imageUrl} target="_blank" rel="noreferrer" className="inline-block" data-testid="delivery-proof-image">
              <img
                src={proof.imageUrl}
                alt={proof.method === "signature" ? "The customer's signature" : "Where the order was left"}
                className="mt-1 max-h-48 rounded-md border border-border object-contain"
              />
            </a>
          </dd>
        </>
      ) : proof.method !== "contactless" ? (
        <>
          <dt className="sr-only">Picture</dt>
          <dd className="text-muted-foreground sm:col-start-2">The picture is no longer kept.</dd>
        </>
      ) : null}
    </>
  )
}
