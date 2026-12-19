// An order's activity in back-office (104): ONE log over every record the platform keeps about an order -
// packing (`fulfillment_event`), each bag's hand-overs (`package_handover`), the routes it was planned on and taken off
// (`route_stop`, 135), failed drops (`delivery_attempt`), the delivery day's changes (`order_delivery_day_change`, 133),
// could not deliver, and refunds. A read-side projection: nothing here is stored as a timeline.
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
  pickup: "Picked up by the driver",
  courier_handover: "Handed to the courier",
  deliver: "Delivered",
  return: "Back at the warehouse",
};

/** 135: why a drop came off its route. */
const REMOVED_WORDS: Record<string, string> = {
  reopened: "the warehouse reopened a package",
  cancelled: "the order was cancelled",
  day_changed: "the delivery day changed",
  moved: "moved by dispatch",
  bag_missing: "a bag was missing at pickup",
  route_ended: "the route was ended",
  driver_off_duty: "the driver went off duty",
  day_over: "the day ended before the route started",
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
  ...Object.fromEntries(Object.entries(HANDOVER_WORDS).map(([k, w]) => [`ph.${k}`, w])),
  "day.changed": "Delivery day changed",
  refund: "Refund",
  "details.corrected": "Delivery details corrected",
  "attempt.failed": "Delivery attempt failed",
  "route.planned": "Planned on a route",
  "route.removed": "Taken off its route",
  "order.could_not_deliver": "Could not deliver - items refunded",
  "dispute.opened": "Card dispute opened",
  "dispute.changed": `Card dispute ${Object.values(DISPUTE_STATUS_WORDS).join(" ")}`,
};

/** Pilot fix 32: a failed attempt's reason, and what staff decided, in the console's words. */
const ATTEMPT_REASON: Record<string, string> = {
  nobody_home: "nobody home", wrong_address: "wrong address", customer_refused: "customer refused",
  access_blocked: "couldn't get in", other: "something else",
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
    case "route": {
      // 135: the order's drop on a route, and why it came off.
      const number = activityFactNumber(r, "route");
      const run = activityFact(r, "run");
      if (sub === "planned") {
        return {
          title: number ? `Planned on route ${number}` : "Planned on a route",
          detail: [run ? `run ${run}` : null, activityFact(r, "driver")].filter(Boolean).join(" · ") || null,
          tone: "primary" as const,
        };
      }
      const why = activityFact(r, "why");
      return { title: number ? `Taken off route ${number}` : "Taken off its route", detail: why ? (REMOVED_WORDS[why] ?? why) : null };
    }
    case "order":
      return { title: "Could not deliver - the items are refunded, the delivery fee is kept", tone: "problem" as const };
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
        detail: activityFact(r, "reason")
          ?? (r.actor === "Checkout" ? "The payment completed after the day had passed"
            : r.actor === "Retry" ? "Tried again on the next delivery day after a failed delivery" : null),
        tone: "primary" as const,
      };
    }
    case "attempt": {
      const reason = activityFact(r, "reason");
      const n = activityFactNumber(r, "attempt");
      return {
        title: n ? `Delivery attempt ${n} failed` : "Delivery attempt failed",
        detail: [reason ? ATTEMPT_REASON[reason] ?? reason : null, note].filter(Boolean).join(" · ") || null,
        tone: "problem" as const,
      };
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
      SELECT 'rp:' || rs.id::text, r.created_at, 'delivery', 'route.planned', NULL,
             concat_ws(' ', 'route', r.number::text, d.name),
             jsonb_build_object('route', r.number, 'run', to_char(dr.run_time, 'HH24:MI'), 'driver', d.name)
        FROM public.route_stop rs
        JOIN public.route r ON r.id = rs.route_id
        JOIN public.driver d ON d.id = r.driver_id
        LEFT JOIN public.delivery_run dr ON dr.id = r.run_id
       WHERE rs.order_id = $1::uuid AND rs.kind = 'drop' AND r.review_set IS NULL
      UNION ALL
      SELECT 'rr:' || rs.id::text, rs.finished_at, 'delivery', 'route.removed', NULL,
             concat_ws(' ', 'route', r.number::text, rs.removed_reason),
             jsonb_build_object('route', r.number, 'why', rs.removed_reason)
        FROM public.route_stop rs
        JOIN public.route r ON r.id = rs.route_id
       WHERE rs.order_id = $1::uuid AND rs.kind = 'drop' AND rs.status = 'removed' AND rs.finished_at IS NOT NULL
      UNION ALL
      SELECT 'cnd:' || o.id::text, o.could_not_deliver_at, 'delivery', 'order.could_not_deliver', 'System', 'could not deliver',
             '{}'::jsonb
        FROM public."order" o WHERE o.id = $1::uuid AND o.could_not_deliver_at IS NOT NULL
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
             CASE x.actor_kind WHEN 'checkout' THEN 'Checkout' WHEN 'retry' THEN 'Retry' ELSE ${staffNameSql("x.actor_sub")} END,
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
             jsonb_build_object('reason', f.reason, 'note', f.note,
                                'attempt', (SELECT count(*) FROM public.delivery_attempt pf
                                             WHERE pf.order_id = f.order_id AND pf.failed_at <= f.failed_at))
        FROM public.delivery_attempt f
        JOIN public.driver d ON d.id = f.driver_id
       WHERE f.order_id = $1::uuid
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
