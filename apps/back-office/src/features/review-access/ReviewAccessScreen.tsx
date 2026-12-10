import { useState, type ReactNode } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  firstMissing,
  REVIEW_NOT_READY_WORDS,
  REVIEW_PHONES_MAX,
  type ReviewAccessView,
  type ReviewAccountRow,
  type ReviewOrderRow,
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
  ACCOUNTS_SECTION,
  endsSoonWords,
  OFF_WORDS,
  onUntil,
  ORDERS_SECTION,
  PHONES_SECTION,
  phoneCodeWords,
  reviewPhonesWords,
  reviewErrorText,
  SIGN_INS_SECTION,
  SLOT_WORDS,
  STATUS_SECTION,
  whenWords,
} from "./words"

type Dialog =
  | { kind: "on" }
  | { kind: "off" }
  | { kind: "code"; row: ReviewAccountRow }
  | { kind: "unmark"; row: ReviewAccountRow }
  | { kind: "phoneCode" }
  | null

/** Settings › Review access (129): store reviewers' sign-in, the four review accounts, and what they did. */
export function ReviewAccessScreen() {
  const q = useQuery(reviewAccessQuery)
  useTourPage("review-access", { status: tourStatus(q) })

  return (
    <>
      <PageHeader
        title="Review access"
        description="Sign-in for App Store and Google Play reviewers, and the demo work and orders they see."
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
        description="Every time review access was turned on or off, every account marked or unmarked, every new code and every reset."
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
      toast(slot.endsWith("-driver") ? "New demo work is being made." : "History, saved address and points restored.")
    },
    onError: (err) => toast(reviewErrorText(err)),
  })

  const columns = accountColumns(value.on, value.mayEdit ? accountActions : null)

  function accountActions(row: ReviewAccountRow) {
    if (!row.marked) {
      return (
        <Button
          size="sm"
          variant="outline"
          disabled={!row.account || markIt.isPending}
          onClick={() => markIt.mutate(row.slot)}
        >
          Mark
        </Button>
      )
    }
    const driver = row.audience === "driver"
    return (
      <div className="flex flex-wrap justify-end gap-2">
        {driver ? (
          <Button size="sm" variant="outline" data-tour="reviewAccess.code" onClick={() => setDialog({ kind: "code", row })}>
            {row.checks.codeSet ? "Replace code…" : "Set code…"}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" disabled={resetIt.isPending} onClick={() => resetIt.mutate(row.slot)}>
          {driver ? "Reset demo work" : "Reset history"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "unmark", row })}>
          Unmark…
        </Button>
      </div>
    )
  }

  return (
    <SettingsPage>
      <SettingsSection tour="reviewAccess.status" title={STATUS_SECTION.title} description={STATUS_SECTION.description}>
        {value.mayEdit ? null : <SettingsReadOnly>Only an administrator can change review access.</SettingsReadOnly>}
        <SettingsList>
          <SettingsRow label="Now" hint={value.lastUpkeepAt ? `Last checked ${whenWords(value.lastUpkeepAt)}.` : undefined}>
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
        </SettingsList>
        {value.mayEdit ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => setDialog({ kind: "on" })}>{value.on ? "Change end date…" : "Turn on…"}</Button>
            {value.on ? (
              <Button variant="outline" onClick={() => setDialog({ kind: "off" })}>
                Turn off
              </Button>
            ) : null}
          </div>
        ) : null}
      </SettingsSection>

      <SettingsSection tour="reviewAccess.accounts" title={ACCOUNTS_SECTION.title} description={ACCOUNTS_SECTION.description}>
        <StaticTable label="Review accounts" columns={columns} rows={value.accounts} getRowId={(r) => r.slot} />
      </SettingsSection>

      <SettingsSection title={PHONES_SECTION.title} description={PHONES_SECTION.description}>
        <SettingsList>
          <SettingsRow label="Setup code">
            <span className="text-sm">{phoneCodeWords(value.phoneCode.set, value.phoneCode.setAt)}</span>
          </SettingsRow>
          <SettingsRow label="Review phones">
            <span className="text-sm">{reviewPhonesWords(value.phoneCode.phones, REVIEW_PHONES_MAX)}</span>
          </SettingsRow>
        </SettingsList>
        {value.mayEdit ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setDialog({ kind: "phoneCode" })}>
              {value.phoneCode.set ? "Replace setup code…" : "Make setup code…"}
            </Button>
          </div>
        ) : null}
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

      <TurnOnDialog open={dialog?.kind === "on"} value={value} onOpenChange={(o) => setDialog(o ? { kind: "on" } : null)} onDone={update} />
      <TurnOffDialog open={dialog?.kind === "off"} onOpenChange={(o) => setDialog(o ? { kind: "off" } : null)} onDone={update} />
      {dialog?.kind === "code" ? (
        <SetCodeDialog row={dialog.row} open onOpenChange={(o) => (o ? null : setDialog(null))} />
      ) : null}
      {dialog?.kind === "phoneCode" ? (
        <PhoneCodeDialog replacing={value.phoneCode.set} open onOpenChange={(o) => (o ? null : setDialog(null))} />
      ) : null}
      {dialog?.kind === "unmark" ? (
        <UnmarkDialog row={dialog.row} open onOpenChange={(o) => (o ? null : setDialog(null))} onDone={update} />
      ) : null}
    </SettingsPage>
  )
}

/** The accounts table; `actions` is null for a reader who may not change anything (and for the skeleton). */
function accountColumns(accessOn: boolean, actions: ((row: ReviewAccountRow) => ReactNode) | null): EffyColumnDef<ReviewAccountRow>[] {
  return [
    {
      id: "account",
      header: "Account",
      cell: ({ row }) => (
        <>
          {SLOT_WORDS[row.original.slot]}
          <span className="mt-0.5 block text-sm font-normal text-muted-foreground">
            {row.original.address}
            {row.original.account ? ` · ${row.original.account.name}` : ""}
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
  { id: "slot", header: "Account", cell: ({ row }) => SLOT_WORDS[row.original.slot], meta: { label: "Account" } },
]

const ORDER_COLUMNS: EffyColumnDef<ReviewOrderRow>[] = [
  { id: "order", header: "Order", cell: ({ row }) => row.original.orderNumber, meta: { label: "Order", identifying: true, phone: "primary" } },
  { id: "slot", header: "Account", cell: ({ row }) => SLOT_WORDS[row.original.slot], meta: { label: "Account" } },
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
        <SettingsSection title={STATUS_SECTION.title} description={STATUS_SECTION.description}>
          <SettingsList>
            <SettingsRow label="Now">
              <Bone kind="control" className="w-48" />
            </SettingsRow>
          </SettingsList>
        </SettingsSection>
        <SettingsSection title={ACCOUNTS_SECTION.title} description={ACCOUNTS_SECTION.description}>
          <StaticTable label="Review accounts" columns={accountColumns(false, null)} rows={[]} getRowId={(r) => r.slot} loading loadingRows={4} />
        </SettingsSection>
        <SettingsSection title={PHONES_SECTION.title} description={PHONES_SECTION.description}>
          <SettingsList>
            <SettingsRow label="Setup code">
              <Bone className="w-56" />
            </SettingsRow>
            <SettingsRow label="Review phones">
              <Bone className="w-32" />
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
