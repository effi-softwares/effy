// `make reset-shops`: creates the dev shops listed in db/seeds/shops_dev.json, through the same steps back-office ›
// Shops › Create shop takes - the manager's login in the shop pool first (`ensureShopUser`: confirmed, no password, the
// invite suppressed; their sub is the record's key), then the shop and its manager in one transaction with its audit row
// (`createShopWithManager`), then the address through `editShop`'s own checks. No welcome email is sent: a shop person
// signs in at the shop console with an emailed code, which needs nothing from that email.
//
// Safe to run again: a code that exists is updated in place, and an existing login is reused.
//
// Run by scripts/reset-shops.sh (which supplies the database and the pool from SSM), never by hand.
import { readFileSync } from "node:fs";

import { pooled } from "@effy/edge-shared";

import { ensureShopUser } from "../src/shops/cognito";
import { createShopWithManager } from "../src/shops/repository";
import { editShop, locationPatch } from "../src/shops/service";

interface ShopSeed {
  group: string;
  code: string;
  name: string;
  contactPhone: string | null;
  notes: string | null;
  manager: { name: string; email: string };
  address: { addressLine1: string; addressLine2: string | null; suburb: string; postcode: string; state: string };
  /** 134: required for an active warehouse. */
  location: { latitude: number; longitude: number };
}

function fail(message: string): never {
  console.error(`create-shops: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const [file] = process.argv.slice(2);
  if (!file) fail("usage: create-shops.ts <shops.json>");
  const { shops } = JSON.parse(readFileSync(file, "utf8")) as { shops: ShopSeed[] };
  if (!Array.isArray(shops) || shops.length === 0) fail(`${file} lists no shops`);

  // Recorded as the creator: the first active back-office person (the break-glass admin).
  const actor = (
    await pooled.query<{ sub: string }>(
      `SELECT cognito_sub AS sub FROM admin.staff WHERE status = 'active' AND removed_at IS NULL ORDER BY created_at LIMIT 1`,
    )
  ).rows[0];
  if (!actor) fail("no active back-office person to record as the creator");

  for (const s of shops) {
    const email = s.manager.email.trim().toLowerCase();
    const sub = await ensureShopUser(email, s.manager.name, "shop_manager");
    const location = locationPatch({ ...s.location }) ?? null;
    if (!location) fail(`${s.code} has no location`);
    const created = await createShopWithManager(
      { code: s.code, name: s.name, contactPhone: s.contactPhone, notes: s.notes, location, primary: { sub, email, name: s.manager.name } },
      actor.sub,
    );
    await editShop(created.id, { ...s.address }, actor.sub);
    console.log(`  ${s.code.padEnd(9)} ${s.name} - ${s.address.suburb} ${s.address.postcode} - manager ${s.manager.name} <${email}>`);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("create-shops: failed -", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
