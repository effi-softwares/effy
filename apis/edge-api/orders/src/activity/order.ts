// An order's activity in back-office (104): ONE log over every record the platform keeps about an order -
// packing (`fulfillment_event`), each bag's hand-overs (`package_handover`), the arrival, the delivery day's changes
// (`order_delivery_day_change`, 133), and refunds. A read-side projection: nothing here is stored as a timeline.
import { DISPUTE_STATUS_WORDS, disputeReasonWords, formatDeliveryDay, isDisputeStatus, REFUND_REASON_WORDS } from "@effy/shared-types";
import { activityFact, activityFactNumber, actionFallback, staffNameSql, type ActivityRow, type ActivitySource } from "@effy/edge-shared";

const STATE_WORDS: Record<string, string> = {
  pending: "New",
  received: "Received by the warehouse",
  picking: "Picking started",
  ready_for_pickup: "Ready",
  returned: "Back at the warehouse after a failed delivery",
  with_driver: "With driver",
  delivered: "Delivered",
  returning: "Returning to the warehouse",
  could_not_deliver: "Could not deliver",
  sent_by_courier: "Sent by courier",
  cant_supply: "Warehouse couldn't supply",
  withdrawn: "Cancelled",
};

const HANDOVER_WORDS: Record<string, string> = {
  pack: "Packed at the warehouse",
  collect: "Collected",
  courier_handover: "Handed to the courier",
  shop_pickup: "Collected from the warehouse",
  checkin: "Checked in at hub",
  load: "Loaded",
  deliver: "Delivered",
  return: "Returned to hub",
};

const METHOD_WORDS: Record<string, string> = { scan: "scanned", typed: "code typed", manual: "by hand" };

const REFUND_STATUS_WORDS: Record<string, string> = {
  submitting: "being sent",
  submitted: "sent - waiting for the bank",
  held: "held - the payment is disputed",
  succeeded: "returned",
  failed: "failed",
  refused: "refused by the provider",
};

/** Every action's words, for search. */
const WORDS: Record<string, string> = {
  "fe.state_changed": Object.values(STATE_WORDS).join(" "),
  "fe.item_gathered": "Item picked",
  "fe.cant_supply": "Couldn't supply",
  "fe.courier_sent": "Sent by courier",
  "fe.tracking_changed": "Tracking link changed",
  "fe.bag_returned": "Bag returned to the warehouse",
  "fe.note_added": "Warehouse added an internal note",
  "fe.tags_changed": "Warehouse changed its tags",
  "arrival.driver_proof": "Delivered by an Effy driver",
  "arrival.staff_recorded": "Arrival recorded by back-office",
  "arrival.carrier_signal": "Arrival reported by carrier",
  ...Object.fromEntries(Object.entries(HANDOVER_WORDS).map(([k, w]) => [`ph.${k}`, w])),
  "day.changed": "Delivery day changed",
  refund: "Refund",
  "details.corrected": "Delivery details corrected",
  "attempt.failed": "Delivery attempt failed",
  "attempt.decided": "Failed delivery decided",
  "dispute.opened": "Card dispute opened",
  "dispute.changed": `Card dispute ${Object.values(DISPUTE_STATUS_WORDS).join(" ")}`,
};

/** Pilot fix 32: a failed attempt's reason, and what staff decided, in the console's words. */
const ATTEMPT_REASON: Record<string, string> = {
  nobody_home: "nobody home", wrong_address: "wrong address", customer_refused: "customer refused",
  access_blocked: "couldn't get in", other: "something else",
};
const ATTEMPT_OUTCOME: Record<string, string> = {
  redelivered: "redeliver", courier: "send by courier", refunded: "refunded, returned to the warehouse", collected: "customer collected", other: "other",
};

const reasonWords = (reason: string | null) =>
  reason ? ((REFUND_REASON_WORDS as Record<string, string>)[reason] ?? reason) : null;

function entry(r: ActivityRow) {
  const shop = activityFact(r, "shop");
  const note = activityFact(r, "note");
  const [source, sub] = r.action.split(".", 2) as [string, string | undefined];
  switch (source) {
    case "fe": {
      const item = activityFact(r, "item");
      const qty = activityFactNumber(r, "quantity");
      switch (sub) {
        case "state_changed": {
          const to = activityFact(r, "to") ?? "";
          return {
            title: STATE_WORDS[to] ?? `Package ${to}`,
            subject: shop,
            tone: to === "cant_supply" || to === "withdrawn" || to === "could_not_deliver" ? ("problem" as const) : to === "ready_for_pickup" ? ("primary" as const) : ("default" as const),
          };
        }
        case "item_gathered":
          return { title: "Item picked", detail: [item, qty !== null ? `× ${qty}` : null, note].filter(Boolean).join(" ") || null, subject: shop };
        case "cant_supply":
          return { title: "Couldn't supply - the order was cancelled and refunded", detail: note, subject: shop, tone: "problem" as const };
        case "courier_sent":
          return { title: "Sent by courier", detail: note, subject: shop };
        case "tracking_changed":
          return { title: "Tracking link changed", detail: note, subject: shop };
        case "bag_returned":
          return { title: "Bag returned to the warehouse", detail: note, subject: shop };
        case "note_added":
          // Never the note's body: a warehouse's notes are its own.
          return { title: "Warehouse added an internal note", subject: shop };
        case "tags_changed":
          return { title: "Warehouse changed its tags", detail: note, subject: shop };
        default:
          return { title: actionFallback(sub ?? r.action), subject: shop };
      }
    }
    case "arrival":
      return { title: WORDS[r.action] ?? "Arrived", detail: note, subject: shop, tone: "done" as const };
    case "ph": {
      const bag = activityFact(r, "bag");
      const method = activityFact(r, "method");
      return {
        title: HANDOVER_WORDS[sub ?? ""] ?? actionFallback(sub ?? r.action),
        detail: method ? (METHOD_WORDS[method] ?? method) : null,
        subject: [shop, bag ? `bag ${bag}` : null].filter(Boolean).join(" · ") || null,
        tone: sub === "deliver" ? ("done" as const) : ("primary" as const),
      };
    }
    case "day": {
      // 133: staff changed the day, or a payment completed after it (checkout).
      const from = activityFact(r, "from");
      const to = activityFact(r, "to");
      return {
        title: `Delivery day changed${from && to ? ` from ${formatDeliveryDay(from)} to ${formatDeliveryDay(to)}` : ""}`,
        detail: activityFact(r, "reason") ?? (r.actor === "Checkout" ? "The payment completed after the day had passed" : null),
        tone: "primary" as const,
      };
    }
    case "attempt": {
      const reason = activityFact(r, "reason");
      const outcome = activityFact(r, "outcome");
      const n = activityFactNumber(r, "attempt");
      if (sub === "failed") {
        return {
          title: n ? `Delivery attempt ${n} failed` : "Delivery attempt failed",
          detail: [reason ? ATTEMPT_REASON[reason] ?? reason : null, activityFact(r, "called") === "true" ? "the driver called the customer" : null, note].filter(Boolean).join(" · ") || null,
          tone: "problem" as const,
        };
      }
      return { title: "Failed delivery decided", detail: [outcome ? ATTEMPT_OUTCOME[outcome] ?? outcome : null, note].filter(Boolean).join(" - ") || null };
    }
    case "details": {
      // Pilot fix 25: where it was going, where it goes now, and why.
      const from = activityFact(r, "from");
      const to = activityFact(r, "to");
      return {
        title: WORDS[r.action] ?? "Delivery details corrected",
        detail: [from && to && from !== to ? `${from} → ${to}` : null, activityFact(r, "reason")].filter(Boolean).join(" - ") || null,
      };
    }
    case "refund": {
      const kind = activityFact(r, "refundKind");
      const status = activityFact(r, "status") ?? "";
      const what = kind === "cancellation" ? "Cancellation refund" : "Refund";
      return {
        title: `${what} of $${activityFact(r, "amount") ?? "0.00"} ${REFUND_STATUS_WORDS[status] ?? status}`,
        detail: [reasonWords(activityFact(r, "reason")), note].filter(Boolean).join(" - ") || null,
        tone: status === "failed" || status === "refused" ? ("problem" as const) : ("primary" as const),
      };
    }
    case "dispute": {
      // 130: the bank's challenge to the card payment, step by step.
      const to = activityFact(r, "to") ?? "";
      const words = isDisputeStatus(to) ? DISPUTE_STATUS_WORDS[to] : to;
      const evidence = activityFact(r, "evidence") === "true";
      const tone = to === "lost" ? ("problem" as const) : to === "won" ? ("done" as const) : ("primary" as const);
      if (sub === "opened") {
        return {
          title: `Card dispute opened - ${words}, $${activityFact(r, "amount") ?? "0.00"}`,
          detail: disputeReasonWords(activityFact(r, "reason") ?? "general"),
          tone: "problem" as const,
        };
      }
      return { title: `Card dispute: ${words}`, detail: evidence ? "Evidence sent" : null, tone };
    }
    default:
      return { title: actionFallback(r.action) };
  }
}

const SHOP_NAME = `(SELECT s.name FROM public.shop s WHERE s.id = sf.shop_id)`;

export function orderActivitySource(orderId: string): ActivitySource {
  return {
    sql: `
      WITH pkg AS (SELECT sf.id, sf.shop_id, ${SHOP_NAME} AS shop FROM public.shop_fulfillment sf WHERE sf.order_id = $1::uuid)
      SELECT 'fe:' || fe.id::text AS id, fe.occurred_at AS at, 'packing'::text AS kind, 'fe.' || fe.event_type AS action,
             ss.name AS actor,
             concat_ws(' ', pkg.shop, oi.product_name, fe.detail, fe.to_status) AS search_text,
             jsonb_build_object('shop', pkg.shop, 'to', fe.to_status, 'item', oi.product_name, 'quantity', fe.quantity,
                                'note', CASE WHEN fe.event_type = 'note_added' THEN NULL ELSE fe.detail END) AS facts
        FROM public.fulfillment_event fe
        JOIN pkg ON pkg.id = fe.shop_fulfillment_id
        LEFT JOIN public.order_item oi ON oi.id = fe.order_item_id
        LEFT JOIN public.shop_staff ss ON ss.id = fe.actor_staff_id
      UNION ALL
      SELECT 'pa:' || pa.id::text, pa.arrived_at, 'delivery', 'arrival.' || pa.source,
             CASE pa.source WHEN 'driver_proof' THEN 'Effy driver' WHEN 'carrier_signal' THEN 'Courier'
                  ELSE ${staffNameSql("pa.recorded_by_sub")} END,
             concat_ws(' ', pkg.shop, pa.note),
             jsonb_build_object('shop', pkg.shop, 'note', pa.note)
        FROM public.package_arrival pa JOIN pkg ON pkg.id = pa.shop_fulfillment_id
      UNION ALL
      SELECT 'ph:' || ph.id::text, ph.recorded_at, 'handover', 'ph.' || ph.step,
             CASE ph.actor_kind WHEN 'driver' THEN d.name WHEN 'shop_staff' THEN ss.name
                  ELSE ${staffNameSql("ph.admin_sub")} END,
             concat_ws(' ', pkg.shop, pp.parcel_code, d.name, ss.name),
             jsonb_build_object('shop', pkg.shop, 'bag', pp.parcel_code, 'method', ph.handover_method)
        FROM public.package_handover ph
        JOIN pkg ON pkg.id = ph.shop_fulfillment_id
        LEFT JOIN public.driver d ON d.id = ph.driver_id
        LEFT JOIN public.shop_staff ss ON ss.id = ph.shop_staff_id
        LEFT JOIN public.package_parcel pp ON pp.id = ph.parcel_id
      UNION ALL
      SELECT 'dy:' || x.id::text, x.created_at, 'delivery', 'day.changed',
             CASE WHEN x.actor_kind = 'checkout' THEN 'Checkout' ELSE ${staffNameSql("x.actor_sub")} END,
             concat_ws(' ', x.reason, x.from_date::text, x.to_date::text),
             jsonb_build_object('from', x.from_date::text, 'to', x.to_date::text, 'reason', x.reason)
        FROM public.order_delivery_day_change x WHERE x.order_id = $1::uuid
      UNION ALL
      SELECT 'rf:' || r.id::text, r.created_at, 'refund', 'refund',
             CASE r.actor_kind WHEN 'customer' THEN 'Customer' WHEN 'system' THEN 'System'
                  WHEN 'shop' THEN COALESCE((SELECT ss.name FROM public.shop_staff ss WHERE ss.cognito_sub = r.actor_sub), 'Shop')
                  ELSE ${staffNameSql("r.actor_sub")} END,
             concat_ws(' ', r.reason, r.note, r.amount::text),
             jsonb_build_object('refundKind', r.kind, 'status', r.status, 'amount', r.amount::text, 'reason', r.reason, 'note', r.note)
        FROM public.refund r WHERE r.order_id = $1::uuid
      UNION ALL
      SELECT 'dd:' || x.id::text, x.created_at, 'delivery', 'details.corrected',
             ${staffNameSql("x.actor_sub")},
             concat_ws(' ', x.reason, x.after #>> '{address,line1}', x.after #>> '{address,city}'),
             jsonb_build_object('reason', x.reason,
                                'from', concat_ws(', ', x.before #>> '{address,line1}', x.before #>> '{address,city}'),
                                'to', concat_ws(', ', x.after #>> '{address,line1}', x.after #>> '{address,city}'))
        FROM public.order_delivery_details_change x WHERE x.order_id = $1::uuid
      UNION ALL
      SELECT 'af:' || f.id::text, f.failed_at, 'delivery', 'attempt.failed', d.name,
             concat_ws(' ', f.reason, f.note),
             jsonb_build_object('reason', f.reason, 'note', f.note, 'called', f.called_customer::text,
                                'attempt', (SELECT count(*) FROM public.delivery_attempt_failure pf JOIN public.round_stop ps ON ps.id = pf.stop_id
                                             WHERE ps.order_id = rs.order_id AND pf.failed_at <= f.failed_at))
        FROM public.delivery_attempt_failure f
        JOIN public.round_stop rs ON rs.id = f.stop_id
        JOIN public.driver d ON d.id = f.driver_id
       WHERE rs.order_id = $1::uuid
      UNION ALL
      SELECT 'ad:' || f.id::text, f.resolved_at, 'delivery', 'attempt.decided', NULL,
             concat_ws(' ', f.resolution_outcome, f.resolution_note),
             jsonb_build_object('outcome', f.resolution_outcome, 'note', f.resolution_note)
        FROM public.delivery_attempt_failure f
        JOIN public.round_stop rs ON rs.id = f.stop_id
       WHERE rs.order_id = $1::uuid AND f.resolved_at IS NOT NULL
      UNION ALL
      SELECT 'pd:' || e.id::text, e.occurred_at, 'dispute',
             CASE WHEN e.from_status IS NULL THEN 'dispute.opened' ELSE 'dispute.changed' END,
             'The bank',
             concat_ws(' ', e.to_status, d.reason),
             jsonb_build_object('to', e.to_status, 'from', e.from_status, 'evidence', e.evidence_submitted::text,
                                'amount', d.amount::text, 'reason', d.reason)
        FROM public.payment_dispute_event e
        JOIN public.payment_dispute d ON d.id = e.dispute_id
       WHERE d.order_id = $1::uuid`,
    args: [orderId],
    actionWords: WORDS,
    entry,
  };
}
