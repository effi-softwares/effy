// `make review-retire ENV=<env> [DRY_RUN=1]` (129 amendment B): retires every marked review account whose address is no
// longer the one `REVIEW_ACCOUNTS` gives its slot - in practice, once, the four `hello+…` accounts of the first version.
// The old addresses are read from the database, so they are written nowhere in the code.
//
//   driver   - its van returned, unmarked (its demo work ends, its grant goes, its sessions end), then offboarded
//              through fleet's own `setStatus` (which disables its login). It can never be offered real work.
//   customer - unmarked, then its login disabled. Its review orders and history stay review orders (the mark on an order
//              is fixed when it is written), so nothing of it reaches a real reader. Delete it from back-office if wanted.
//
// DRY_RUN=1 only lists what it would do. Run by scripts/review-tools.sh, never by hand.
import { AdminDisableUserCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { pooled } from "@effy/edge-shared";
import { reviewAccount, type ReviewSlot } from "@effy/shared-types";

import { setStatus } from "../src/drivers/service";
import { heldByDriver } from "../src/holdings/repository";
import { returnVehicle } from "../src/holdings/service";
import { installReviewParts } from "../src/review/parts";
import { unmarkSlot } from "../src/review/service";

import { actorSub, scope } from "./seed-fleet";
import { required } from "./review-auth";

const cognito = new CognitoIdentityProviderClient({});

interface Stale {
  slot: ReviewSlot;
  kind: "customer" | "driver";
  id: string;
  email: string;
  name: string;
}

async function staleMarks(): Promise<Stale[]> {
  const r = await pooled.query<{ slot: ReviewSlot; customer_id: string | null; driver_id: string | null; email: string; name: string }>(
    `SELECT ra.slot, ra.customer_id::text AS customer_id, ra.driver_id::text AS driver_id,
            COALESCE(c.email::text, d.work_email::text) AS email,
            COALESCE(d.name, NULLIF(TRIM(CONCAT_WS(' ', c.given_name, c.family_name)), ''), c.email::text) AS name
       FROM public.review_account ra
       LEFT JOIN public.customer c ON c.id = ra.customer_id
       LEFT JOIN public.driver d ON d.id = ra.driver_id
      ORDER BY ra.slot`,
  );
  return r.rows
    .filter((x) => x.email.toLowerCase() !== reviewAccount(x.slot)?.address.toLowerCase())
    .map((x) => ({ slot: x.slot, kind: x.driver_id ? "driver" : "customer", id: (x.driver_id ?? x.customer_id)!, email: x.email, name: x.name }));
}

async function main(): Promise<void> {
  const dry = process.env.DRY_RUN === "1";
  const stale = await staleMarks();
  if (stale.length === 0) {
    console.log("review-retire: every marked review account is at its current address - nothing to retire.");
    process.exit(0);
  }
  console.log(`review-retire: ${stale.length} review account(s) at an address no longer in use${dry ? " (DRY_RUN - nothing changes)" : ""}`);
  for (const s of stale) console.log(`  ${s.slot.padEnd(16)} ${s.kind.padEnd(8)} ${s.email} (${s.name})`);
  if (dry) process.exit(0);

  installReviewParts();
  const actor = await actorSub();
  for (const s of stale) {
    if (s.kind === "driver") {
      const held = await heldByDriver(s.id);
      if (held) {
        await returnVehicle(held.vehicleId, { note: "Returned when a store review account was retired" }, actor, scope);
        console.log(`  ${s.slot.padEnd(16)} returned ${held.registrationPlate}`);
      }
      await unmarkSlot(s.slot, actor);
      await setStatus(s.id, "offboarded", "Store review account retired (129 amendment B)", actor, scope);
      console.log(`  ${s.slot.padEnd(16)} unmarked and offboarded (login disabled)`);
    } else {
      await unmarkSlot(s.slot, actor);
      await cognito.send(new AdminDisableUserCommand({ UserPoolId: required("CUSTOMER_USER_POOL_ID"), Username: s.email }));
      console.log(`  ${s.slot.padEnd(16)} unmarked, login disabled`);
    }
  }
  console.log("\nDone. Next: make review-ready ENV=… UNTIL=<date> (makes the new accounts).");
  process.exit(0);
}

main().catch((err) => {
  console.error("review-retire: failed -", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
