import { useState } from "react"

import { useQueryClient } from "@tanstack/react-query"

import { Input, toast } from "@effy/design-system/ui"
import {
  CANT_SUPPLY_NOTE_MAX,
  CANT_SUPPLY_REASONS,
  CANT_SUPPLY_REASON_WORDS,
  WAREHOUSE_WORDS,
  type CantSupplyReason,
} from "@effy/shared-types"

import { ChoiceCards } from "@/components/console/ChoiceCards"
import { DesignSheet, SheetField } from "@/components/console/DesignSheet"
import { track } from "@/lib/telemetry"

import { cantSupplyError } from "../errorText"
import { invalidateOrders } from "../queries"
import { cantSupply } from "../repo"

/**
 * Can't supply (134): the warehouse cannot supply this package, so the WHOLE order is cancelled and refunded in full at
 * once - no back-office step. Managers and staff alike. One package at a time: it moves the customer's money.
 */
export function CantSupplyDialog({
  target,
  open,
  onOpenChange,
  onDone,
}: {
  target: { id: string; orderNumber: string }
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState<CantSupplyReason>("supplier_out")
  const [note, setNote] = useState("")
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const trimmed = note.trim()
  const noteOk = reason === "other" ? trimmed !== "" && trimmed.length <= CANT_SUPPLY_NOTE_MAX : trimmed.length <= CANT_SUPPLY_NOTE_MAX

  async function run() {
    setRunning(true)
    setError(null)
    try {
      const result = await cantSupply(target.id, { reason, note: trimmed === "" ? null : trimmed })
      track({ name: "cant_supply_confirmed", reason })
      toast.success("Order cancelled and refunded", {
        description:
          result.refund.status === "held"
            ? `${target.orderNumber} · the refund is with Effy`
            : target.orderNumber,
      })
      setReason("supplier_out")
      setNote("")
      onOpenChange(false)
      onDone?.()
    } catch (err) {
      setError(cantSupplyError(err))
    } finally {
      setRunning(false)
      invalidateOrders(queryClient)
    }
  }

  return (
    <DesignSheet
      open={open}
      onOpenChange={(o) => {
        if (!o) setError(null)
        onOpenChange(o)
      }}
      title={WAREHOUSE_WORDS.cantSupplyConfirmTitle}
      description={WAREHOUSE_WORDS.cantSupplyConfirmBody}
      cancelLabel="Keep the order"
      saveLabel={WAREHOUSE_WORDS.cantSupplyConfirmAction}
      destructive
      canSave={noteOk}
      saving={running}
      error={error}
      onSave={() => void run()}
    >
      <p className="font-mono text-sm">{target.orderNumber}</p>
      <ChoiceCards
        label="Why can't you supply it?"
        value={reason}
        options={CANT_SUPPLY_REASONS.map((r) => ({ value: r, label: CANT_SUPPLY_REASON_WORDS[r] }))}
        onChange={setReason}
      />
      <SheetField label={reason === "other" ? "What happened?" : "What happened? (optional)"} htmlFor="cant-supply-note">
        <Input
          id="cant-supply-note"
          value={note}
          maxLength={CANT_SUPPLY_NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          placeholder={WAREHOUSE_WORDS.cantSupplyNotePlaceholder}
        />
      </SheetField>
    </DesignSheet>
  )
}
