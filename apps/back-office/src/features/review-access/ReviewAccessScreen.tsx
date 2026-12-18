import { useState, type ReactNode } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  firstMissing,
  REVIEW_NOT_READY_WORDS,
  REVIEW_PHONES_MAX,
  REVIEW_SET_KEYS,
  setAccounts,
  type ReviewAccessView,
  type ReviewAccountRow,
  type ReviewOrderRow,
  type ReviewSet,
  type ReviewSetView,
  type ReviewSignInRow,
} from "@effy/shared-types"
import { Button, toast } from "@effy/design-system/ui"
import { ActivityButton, ActivityLogDrawer } from "@effy/web-kit/activity-log"
import { ErrorState } from "@effy/web-kit/console"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import {
  Bone,
  Loading,
  PageHeader,
  SettingsList,
  SettingsPage,
  SettingsReadOnly,
  SettingsRow,
  SettingsSection,
  StatusWord,
} from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { api } from "@/lib/api"

import { PhoneCodeDialog, SetCodeDialog, TurnOffDialog, TurnOnDialog, UnmarkDialog } from "./ReviewAccessDialogs"
import { REVIEW_ACCESS_ROOT, reviewAccessQuery, reviewOrdersQuery, reviewSignInsQuery } from "./queries"
import { markAccount, resetAccount } from "./repo"
import {
  driverCodeWords,
  endsSoonWords,
  OFF_WORDS,
  onUntil,
  ORDERS_SECTION,
  phoneCodeWords,
  reviewPhonesWords,
  reviewErrorText,
  setSection,
  SHARED_SECTION,
  SIGN_INS_SECTION,
  slotRole,
  slotWords,
  whenWords,
} from "./words"

type Dialog =
  | { kind: "on"; set: ReviewSet; on: boolean }
  | { kind: "off"; set: ReviewSet }
  | { kind: "code"; set: ReviewSet; replacing: boolean }
  | { kind: "phoneCode"; set: ReviewSet; replacing: boolean }
  | { kind: "unmark"; row: ReviewAccountRow }
  | null

/** Settings › Review access (129; amendment B): two review sets that never meet, their accounts, and what reviewers did. */
export function ReviewAccessScreen() {
  const q = useQuery(reviewAccessQuery)
  useTourPage("review-access", { status: tourStatus(q) })

  return (
    <>
      <PageHeader
        title="Review access"
        description="Sign-in for App Store and Google Play reviewers, and the demo work and orders they see. Each store has its own set."
        actions={<ActivityButton />}
      />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <ReviewAccessSkeleton />
      ) : (
        <Loaded value={q.data} />
      )}
      <ActivityLogDrawer
        app="back-office"
        log="bo-review-access"
        title="Review access activity"
        description="Every time a set was turned on or off, every account marked or unmarked, every new code and every reset."
        api={api}
        path="/fleet/v1/review-access/activity"
        queryKey={[...REVIEW_ACCESS_ROOT, "activity"]}
        fileName="review-access-activity"
      />
    </>
  )
}

function Loaded({ value }: { value: ReviewAccessView }) {
  const qc = useQueryClient()
  const [dialog, setDialog] = useState<Dialog>(null)
  const signIns = useQuery(reviewSignInsQuery)
  const orders = useQuery(reviewOrdersQuery)
  const update = (next: ReviewAccessView) => qc.setQueryData(REVIEW_ACCESS_ROOT, next)

  const markIt = useMutation({
    mutationFn: markAccount,
    onSuccess: (next) => {
      update(next)
      toast("Marked as a review account.")
    },
    onError: (err) => toast(reviewErrorText(err)),
  })
  const resetIt = useMutation({
    mutationFn: resetAccount,
    onSuccess: (next, slot) => {
      update(next)
      toast(slot.endsWith("-customer") ? "History, saved address and points restored." : "New demo work is being made.")
    },
    onError: (err) => toast(reviewErrorText(err)),
  })

  function accountActions(row: ReviewAccountRow) {
    if (!row.marked) {
      return (
        <Button size="sm" variant="outline" disabled={!row.account || markIt.isPending} onClick={() => markIt.mutate(row.slot)}>
          Mark
        </Button>
      )
    }
    const driver = row.audience === "driver"
    return (
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="outline" disabled={resetIt.isPending} onClick={() => resetIt.mutate(row.slot)}>
          {driver ? "Reset demo work" : "Reset history"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "unmark", row })}>
          Unmark…
        </Button>
      </div>
    )
  }

  const first = REVIEW_SET_KEYS[0]
  return (
    <SettingsPage>
      {value.mayEdit ? null : <SettingsReadOnly>Only an administrator can change review access.</SettingsReadOnly>}
      {value.sets.map((set) => (
        <SetSection
          key={set.set}
          value={set}
          tour={set.set === first}
          mayEdit={value.mayEdit}
          actions={value.mayEdit ? accountActions : null}
          onDialog={setDialog}
        />
      ))}

      <SettingsSection title={SHARED_SECTION.title} description={SHARED_SECTION.description}>
        <SettingsList>
          <SettingsRow label="Demo postcode">
            <span className="text-sm">{value.demoPostcode ?? "None yet. Run make review-seed."}</span>
          </SettingsRow>
          <SettingsRow label="Upkeep">
            <span className="text-sm">{value.lastUpkeepAt ? `Last checked ${whenWords(value.lastUpkeepAt)}.` : "Not run yet."}</span>
          </SettingsRow>
        </SettingsList>
      </SettingsSection>

      <SettingsSection tour="reviewAccess.signIns" title={SIGN_INS_SECTION.title} description={SIGN_INS_SECTION.description}>
        {signIns.isError ? (
          <ErrorState error={signIns.error} onRetry={() => void signIns.refetch()} />
        ) : (
          <StaticTable
            label="Code sign-ins"
            columns={SIGN_IN_COLUMNS}
            rows={signIns.data?.items ?? []}
            getRowId={(r) => `${r.slot}:${r.at}`}
            loading={signIns.isPending}
            empty={SIGN_INS_SECTION.empty}
          />
        )}
      </SettingsSection>

      <SettingsSection tour="reviewAccess.orders" title={ORDERS_SECTION.title} description={ORDERS_SECTION.description}>
        {orders.isError ? (
          <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />
        ) : (
          <StaticTable
            label="Review orders"
            columns={ORDER_COLUMNS}
            rows={orders.data?.items ?? []}
            getRowId={(r) => r.orderId}
            loading={orders.isPending}
            empty={ORDERS_SECTION.empty}
          />
        )}
      </SettingsSection>

      {dialog?.kind === "on" ? (
        <TurnOnDialog set={dialog.set} on={dialog.on} open onOpenChange={(o) => (o ? null : setDialog(null))} onDone={update} />
      ) : null}
      {dialog?.kind === "off" ? (
        <TurnOffDialog set={dialog.set} open onOpenChange={(o) => (o ? null : setDialog(null))} onDone={update} />
      ) : null}
      {dialog?.kind === "code" ? (
        <SetCodeDialog set={dialog.set} replacing={dialog.replacing} open onOpenChange={(o) => (o ? null : setDialog(null))} />
      ) : null}
      {dialog?.kind === "phoneCode" ? (
        <PhoneCodeDialog set={dialog.set} replacing={dialog.replacing} open onOpenChange={(o) => (o ? null : setDialog(null))} />
      ) : null}
      {dialog?.kind === "unmark" ? (
        <UnmarkDialog row={dialog.row} open onOpenChange={(o) => (o ? null : setDialog(null))} onDone={update} />
      ) : null}
    </SettingsPage>
  )
}

/** One review set: its switch, codes, shop and vans, then its three accounts. Tour marks go on the first set only. */
function SetSection({
  value,
  tour,
  mayEdit,
  actions,
  onDialog,
}: {
  value: ReviewSetView
  tour: boolean
  mayEdit: boolean
  actions: ((row: ReviewAccountRow) => ReactNode) | null
  onDialog: (d: Dialog) => void
}) {
  const words = setSection(value.set)
  return (
    <SettingsSection tour={tour ? "reviewAccess.sets" : undefined} title={words.title} description={words.description}>
      <SettingsList>
        <SettingsRow label="Now" tour={tour ? "reviewAccess.status" : undefined}>
          <div className="flex flex-wrap items-center gap-3">
            <StatusWord tone={value.on ? "moving" : "muted"}>{value.on ? "On" : "Off"}</StatusWord>
            <span className="text-sm">{value.on && value.endsAt ? onUntil(value.endsAt) : OFF_WORDS}</span>
          </div>
        </SettingsRow>
        {value.on && value.endsSoon && value.endsAt ? (
          <SettingsRow label="Ending soon">
            <StatusWord tone="waiting">{endsSoonWords(value.endsAt)}</StatusWord>
          </SettingsRow>
        ) : null}
        <SettingsRow label="Driver code">
          <span className="text-sm">{driverCodeWords(value.driverCode.set, value.driverCode.setAt)}</span>
        </SettingsRow>
        <SettingsRow label="Phone setup code">
          <span className="text-sm">
            {phoneCodeWords(value.phoneCode.set, value.phoneCode.setAt)} {reviewPhonesWords(value.phoneCode.phones, REVIEW_PHONES_MAX)}
          </span>
        </SettingsRow>
        <SettingsRow label="Demo warehouse">
          <span className="text-sm">{value.shop ? value.shop.name : "Not made yet. Run make review-ready."}</span>
        </SettingsRow>
        <SettingsRow label="Vans">
          <span className="text-sm">{value.vans.length > 0 ? value.vans.join(", ") : "None yet. Run make review-ready."}</span>
        </SettingsRow>
      </SettingsList>
      {mayEdit ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => onDialog({ kind: "on", set: value.set, on: value.on })}>{value.on ? "Change end date…" : "Turn on…"}</Button>
          {value.on ? (
            <Button variant="outline" onClick={() => onDialog({ kind: "off", set: value.set })}>
              Turn off
            </Button>
          ) : null}
          <Button
            variant="outline"
            data-tour={tour ? "reviewAccess.code" : undefined}
            onClick={() => onDialog({ kind: "code", set: value.set, replacing: value.driverCode.set })}
          >
            {value.driverCode.set ? "Replace driver code…" : "Set driver code…"}
          </Button>
          <Button variant="outline" onClick={() => onDialog({ kind: "phoneCode", set: value.set, replacing: value.phoneCode.set })}>
            {value.phoneCode.set ? "Replace phone setup code…" : "Make phone setup code…"}
          </Button>
        </div>
      ) : null}
      <div className="mt-6">
        <StaticTable label={`${words.title} accounts`} columns={accountColumns(value.on, actions)} rows={value.accounts} getRowId={(r) => r.slot} />
      </div>
    </SettingsSection>
  )
}

/** A set's accounts table; `actions` is null for a reader who may not change anything (and for the skeleton). */
function accountColumns(accessOn: boolean, actions: ((row: ReviewAccountRow) => ReactNode) | null): EffyColumnDef<ReviewAccountRow>[] {
  return [
    {
      id: "account",
      header: "Account",
      cell: ({ row }) => (
        <>
          {row.original.person}
          <span className="mt-0.5 block text-sm font-normal text-muted-foreground">
            {slotRole(row.original.slot)} · {row.original.address}
          </span>
        </>
      ),
      meta: { label: "Account", identifying: true, phone: "primary" },
    },
    {
      id: "ready",
      header: "Ready",
      cell: ({ row }) => {
        const missing = firstMissing(row.original, accessOn)
        return missing ? (
          <StatusWord tone="waiting">{REVIEW_NOT_READY_WORDS[missing]}</StatusWord>
        ) : (
          <StatusWord tone="done">Ready</StatusWord>
        )
      },
      meta: { label: "Ready", phone: "badge" },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (actions ? actions(row.original) : null),
      meta: { label: "Actions" },
    },
  ]
}

const SIGN_IN_COLUMNS: EffyColumnDef<ReviewSignInRow>[] = [
  { id: "at", header: "When", cell: ({ row }) => whenWords(row.original.at), meta: { label: "When", identifying: true, phone: "primary" } },
  { id: "slot", header: "Account", cell: ({ row }) => slotWords(row.original.slot), meta: { label: "Account" } },
]

const ORDER_COLUMNS: EffyColumnDef<ReviewOrderRow>[] = [
  { id: "order", header: "Order", cell: ({ row }) => row.original.orderNumber, meta: { label: "Order", identifying: true, phone: "primary" } },
  { id: "slot", header: "Account", cell: ({ row }) => slotWords(row.original.slot), meta: { label: "Account" } },
  { id: "placed", header: "Placed", cell: ({ row }) => whenWords(row.original.placedAt), meta: { label: "Placed", priority: 2 } },
  { id: "total", header: "Total", cell: ({ row }) => `$${row.original.total}`, meta: { label: "Total", priority: 3 } },
  {
    id: "state",
    header: "State",
    cell: ({ row }) =>
      row.original.state === "placed" && row.original.cancelsAt ? (
        <StatusWord tone="moving">{`Placed - cancels ${whenWords(row.original.cancelsAt)}`}</StatusWord>
      ) : (
        <StatusWord tone="muted">Cancelled, points returned</StatusWord>
      ),
    meta: { label: "State", phone: "badge" },
  },
]

function ReviewAccessSkeleton() {
  return (
    <Loading label="Loading review access">
      <SettingsPage>
        {REVIEW_SET_KEYS.map((set) => {
          const words = setSection(set)
          return (
            <SettingsSection key={set} title={words.title} description={words.description}>
              <SettingsList>
                {["Now", "Driver code", "Phone setup code", "Demo warehouse", "Vans"].map((label) => (
                  <SettingsRow key={label} label={label}>
                    <Bone className="w-48" />
                  </SettingsRow>
                ))}
              </SettingsList>
              <div className="mt-6">
                <StaticTable
                  label={`${words.title} accounts`}
                  columns={accountColumns(false, null)}
                  rows={[]}
                  getRowId={(r) => r.slot}
                  loading
                  loadingRows={setAccounts(set).length}
                />
              </div>
            </SettingsSection>
          )
        })}
        <SettingsSection title={SHARED_SECTION.title} description={SHARED_SECTION.description}>
          <SettingsList>
            <SettingsRow label="Demo postcode">
              <Bone className="w-16" />
            </SettingsRow>
            <SettingsRow label="Upkeep">
              <Bone className="w-40" />
            </SettingsRow>
          </SettingsList>
        </SettingsSection>
        <SettingsSection title={SIGN_INS_SECTION.title} description={SIGN_INS_SECTION.description}>
          <StaticTable label="Code sign-ins" columns={SIGN_IN_COLUMNS} rows={[]} getRowId={() => ""} loading loadingRows={3} />
        </SettingsSection>
        <SettingsSection title={ORDERS_SECTION.title} description={ORDERS_SECTION.description}>
          <StaticTable label="Review orders" columns={ORDER_COLUMNS} rows={[]} getRowId={() => ""} loading loadingRows={3} />
        </SettingsSection>
      </SettingsPage>
    </Loading>
  )
}
