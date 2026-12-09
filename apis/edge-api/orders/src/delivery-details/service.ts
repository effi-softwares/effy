// Pilot fix 25: staff correct a paid order's address, phone and delivery instructions until it is out for delivery.
// Checkout was the only writer of `order.delivery_address`, so a typo meant a certain failed delivery. One transaction:
// the order locked, the rules checked, the order changed and the change kept (append-only, read by the activity drawer).

import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { refused, withTransaction, type Queryable, type RequestScope } from "@effy/edge-shared";
import { coverageForPostcode } from "@effy/edge-shared/delivery";
import { announceOrder } from "@effy/edge-shared/live";
import { realOrderSql } from "@effy/edge-shared/review";
import { normaliseDeliveryInstructions, phoneProblemWords, phoneProblem, type DeliveryDetailsRefusal } from "@effy/shared-types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSTCODE = /^\d{4}$/;
const MAX_FIELD = 120;
const MAX_REASON = 500;

export class DeliveryDetailsError extends Error {
  constructor(readonly code: DeliveryDetailsRefusal | "not_found", message: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export class DeliveryDetailsInputError extends Error {
  constructor(readonly fields: { field: string; message: string }[]) {
    super("check the delivery details");
  }
}

export function deliveryDetailsError(err: unknown, scope: RequestScope): APIGatewayProxyStructuredResultV2 | null {
  if (err instanceof DeliveryDetailsError) {
    return refused(scope, err.code === "not_found" ? 404 : 409, err.code, err.message, { code: err.code, ...err.extra });
  }
  if (err instanceof DeliveryDetailsInputError) {
    // `errors`: the problem-details key the clients read as field issues.
    return refused(scope, 400, "validation_failed", err.message, { code: "validation_failed", errors: err.fields });
  }
  return null;
}

interface Parsed {
  address: { recipientName: string; line1: string; line2: string | null; city: string; region: string; postalCode: string; phone: string };
  handover: "leave_at_door" | "meet_at_door" | null;
  note: string | null;
  reason: string;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

/** Every problem at once, named by field. */
export function parseDeliveryDetails(body: Record<string, unknown>): Parsed {
  const fields: { field: string; message: string }[] = [];
  const a = (typeof body.address === "object" && body.address !== null ? body.address : {}) as Record<string, unknown>;
  const need = (key: string, label: string) => {
    const v = text(a[key]);
    if (v === "") fields.push({ field: `address.${key}`, message: `Enter the ${label}.` });
    else if (v.length > MAX_FIELD) fields.push({ field: `address.${key}`, message: `Keep the ${label} to ${MAX_FIELD} characters.` });
    return v;
  };
  const recipientName = need("recipientName", "recipient's name");
  const line1 = need("line1", "street address");
  const line2 = text(a.line2) || null;
  const city = need("city", "suburb");
  const region = need("region", "state");
  const postalCode = need("postalCode", "postcode");
  if (postalCode !== "" && !POSTCODE.test(postalCode)) fields.push({ field: "address.postalCode", message: "A postcode is four digits." });
  const phone = text(a.phone);
  const problem = phoneProblem(phone);
  if (problem) fields.push({ field: "address.phone", message: phoneProblemWords(problem) });
  const instructions = normaliseDeliveryInstructions(body.instructions ?? null);
  if (!instructions.ok) {
    fields.push({ field: `instructions.${instructions.field}`, message: instructions.reason === "too_long" ? "That note is too long." : "Check the delivery instructions." });
  }
  const reason = text(body.reason);
  if (reason === "") fields.push({ field: "reason", message: "Say why the details are changing." });
  else if (reason.length > MAX_REASON) fields.push({ field: "reason", message: `Keep the reason to ${MAX_REASON} characters.` });
  if (fields.length > 0) throw new DeliveryDetailsInputError(fields);
  const value = instructions.ok ? instructions.value : { handover: null, note: null };
  return { address: { recipientName, line1, line2, city, region, postalCode, phone }, handover: value.handover, note: value.note, reason };
}

/** Out for delivery, delivered, or (courier) left for the courier: too late to redirect it here. */
const TOO_LATE = `
SELECT EXISTS (
         SELECT 1 FROM public.round_stop rs
          WHERE rs.order_id = $1 AND rs.kind = 'customer_drop' AND rs.status IN ('out_for_delivery', 'en_route', 'arrived', 'done'))
    OR EXISTS (SELECT 1 FROM public.shop_fulfillment sf JOIN public.package_arrival pa ON pa.shop_fulfillment_id = sf.id WHERE sf.order_id = $1)
    OR EXISTS (SELECT 1 FROM public.shop_fulfillment sf JOIN public.carrier_handoff h ON h.shop_fulfillment_id = sf.id WHERE sf.order_id = $1)
       AS too_late`;

export async function changeDeliveryDetails(orderId: string, body: Record<string, unknown>, actorSub: string, db?: Queryable) {
  if (!UUID.test(orderId)) throw new DeliveryDetailsError("not_found", "that order does not exist");
  const input = parseDeliveryDetails(body);

  const run = async (tx: Queryable) => {
    const order = (
      await tx.query<{ status: string; delivery_type: "effy" | "courier" | null; delivery_address: Record<string, unknown>; delivery_handover: string | null; delivery_note: string | null }>(
        `SELECT status, delivery_type, delivery_address, delivery_handover, delivery_note FROM public."order" o WHERE o.id = $1 AND ${realOrderSql("o")} FOR UPDATE`,
        [orderId],
      )
    ).rows[0];
    if (!order) throw new DeliveryDetailsError("not_found", "that order does not exist");
    if (order.status !== "paid") throw new DeliveryDetailsError("not_paid", "Only a paid order's delivery details can be corrected.");
    if ((await tx.query<{ too_late: boolean }>(TOO_LATE, [orderId])).rows[0]?.too_late) {
      throw new DeliveryDetailsError("out_for_delivery", "It's already out for delivery (or with the courier), so its address can't be changed here.");
    }
    // Who delivers was decided by the address: the new one must still be served the same way.
    const coverage = await coverageForPostcode(tx, input.address.postalCode);
    if (order.delivery_type === "effy" && coverage.kind !== "effy") {
      throw new DeliveryDetailsError("coverage_changed", "Effy doesn't deliver to that postcode. Move the order to courier delivery first, or check the postcode.", { coverage: coverage.kind });
    }
    if (order.delivery_type === "courier" && coverage.kind === "none") {
      throw new DeliveryDetailsError("coverage_changed", "Nobody delivers to that postcode, so the order can't go there.", { coverage: coverage.kind });
    }

    const before = { address: order.delivery_address, handover: order.delivery_handover, note: order.delivery_note };
    // Keys the address may carry that this form does not edit (country, and anything checkout adds later) are kept.
    const address = { ...order.delivery_address, ...input.address };
    if (address.line2 === null) delete (address as Record<string, unknown>).line2;
    await tx.query(
      `UPDATE public."order" SET delivery_address = $2::jsonb, delivery_handover = $3, delivery_note = $4, updated_at = now() WHERE id = $1`,
      [orderId, JSON.stringify(address), input.handover, input.note],
    );
    const change = (
      await tx.query<{ id: string; created_at: Date }>(
        `INSERT INTO public.order_delivery_details_change (order_id, actor_sub, reason, before, after)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb) RETURNING id::text, created_at`,
        [orderId, actorSub, input.reason, JSON.stringify(before), JSON.stringify({ address, handover: input.handover, note: input.note })],
      )
    ).rows[0]!;
    return { changeId: change.id, changedAt: change.created_at.toISOString() };
  };

  const result = db ? await run(db) : await withTransaction(run);
  // The customer's page, back-office and any driver holding it re-read.
  await announceOrder(orderId, { drivers: true, shops: false });
  return result;
}
