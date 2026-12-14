// `make review-ready ENV=<env> UNTIL=<yyyy-mm-dd> [SET=apple|google|both]`: makes the platform ready for App Store and
// Google Play review in one go (129; amendment B: two review sets that never meet), through the same writers back-office ›
// Settings › Review access uses. For each set asked for:
//
//   1. The set's demo shop (name and street from `REVIEW_SETS`, at the demo postcode).
//   2. Its customer (customer-pool login with a password, then the customer app's own first sign-in and GET
//      /customer/v1/me, which makes the record) and its two drivers (driver-pool login + record, no email), each under the
//      person's name in `REVIEW_ACCOUNTS`.
//   3. All three marked; the set's driver code (both drivers share it) and its phone setup code - each only when it has none
//      (or NEW_CODES=1): replacing a code signs out a reviewer who is using it. The customer's password likewise: set when
//      the login is made (or NEW_PASSWORDS=1).
//   4. The set's access on until UNTIL (at most 30 days ahead); running it again moves the end date.
//   5. The set's own vans (`REVIEW_SETS[set].vans`, through fleet's `createVehicle`), marked as the set's and issued one to
//      each driver. Never a real van.
//   6. One upkeep pass now, daily part included: demo work, the customers' address, points and order history.
//   7. The page's own readiness rows, and the new passwords and codes - shown once, for the store forms. Never written
//      anywhere else.
//
// Needs `make review-seed POSTCODE=…` first (the demo postcode). Run by scripts/review-tools.sh, never by hand.
import { randomInt } from "node:crypto";

import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { pooled, withTransaction } from "@effy/edge-shared";
import { demoPostcode, ensureReviewShop, markReviewVan } from "@effy/edge-shared/review";
import {
  isReviewSet,
  REVIEW_SET_KEYS,
  REVIEW_SETS,
  reviewPersonName,
  setAccounts,
  type ReviewAccount,
  type ReviewSet,
  type ReviewSetView,
  type ReviewVan,
} from "@effy/shared-types";

import { installReviewParts } from "../src/review/parts";
import { view } from "../src/review/repository";
import { markSlot, newCode, newPhoneSetupCode, setAccess } from "../src/review/service";
import { runUpkeep } from "../src/review/upkeep";
import { createVehicle } from "../src/vehicles/service";

import { actorSub, ensureDriver, ensureVan, scope } from "./seed-fleet";
import { api, required, signInCustomer } from "./review-auth";

const cognito = new CognitoIdentityProviderClient({});

function fail(message: string): never {
  console.error(`review-ready: ${message}`);
  process.exit(1);
}

/** 20 characters, every class the pool's policy may ask for, nothing easily misread. */
function newPassword(): string {
  const sets = ["ABCDEFGHJKMNPQRSTUVWXYZ", "abcdefghjkmnpqrstuvwxyz", "23456789"];
  const pick = (s: string) => s[randomInt(0, s.length)]!;
  const groups = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => pick(sets.join(""))).join(""));
  // Each class at least once, then the groups joined by a symbol.
  return `${pick(sets[0]!)}${pick(sets[1]!)}${pick(sets[2]!)}-${groups.join("-")}`;
}

async function customerLoginExists(email: string): Promise<boolean> {
  try {
    await cognito.send(new AdminGetUserCommand({ UserPoolId: required("CUSTOMER_USER_POOL_ID"), Username: email }));
    return true;
  } catch (err) {
    if (err instanceof UserNotFoundException) return false;
    throw err;
  }
}

/** The review customer's login and record. Returns a password when one was set by this run. */
async function ensureCustomer(a: ReviewAccount, forceNewPassword: boolean): Promise<string | null> {
  const pool = required("CUSTOMER_USER_POOL_ID");
  const hasRecord = (await pooled.query(`SELECT 1 FROM public.customer WHERE email = $1::citext AND closure_state <> 'erased'`, [a.address])).rowCount! > 0;
  let password: string | null = null;
  if (!(await customerLoginExists(a.address))) {
    await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: pool,
        Username: a.address,
        MessageAction: "SUPPRESS",
        UserAttributes: [
          { Name: "email", Value: a.address },
          { Name: "email_verified", Value: "true" },
          { Name: "given_name", Value: a.givenName },
          { Name: "family_name", Value: a.familyName },
        ],
      }),
    );
    password = newPassword();
  } else if (forceNewPassword || !hasRecord) {
    // No record yet means this tool must sign in once to make it, and it does not know the old password.
    password = newPassword();
  }
  if (password) {
    await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId: pool, Username: a.address, Password: password, Permanent: true }));
  }
  if (!hasRecord) {
    // The app's own first sign-in: the record is made by /me, `has_password` seeded by the password route.
    const t = await signInCustomer(a.address, password!);
    const me = await api(`/customer/v1/me?route=password`, t.idToken);
    if (me.status !== 200) fail(`${a.slot}: GET /customer/v1/me answered ${me.status} - ${JSON.stringify(me.body)}`);
  }
  return password;
}

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** One of the set's own vans: made through fleet's `createVehicle` when missing, then marked as the set's. */
async function ensureReviewVan(set: ReviewSet, v: ReviewVan, actor: string): Promise<void> {
  const have = await pooled.query<{ id: string; review_set: string | null }>(
    `SELECT id::text AS id, review_set FROM public.vehicle WHERE registration_plate = $1 AND status <> 'retired'`,
    [v.plate],
  );
  let id = have.rows[0]?.id;
  if (have.rows[0] && have.rows[0].review_set !== set) {
    fail(`${v.plate} is already on the register as ${have.rows[0].review_set ? `the ${have.rows[0].review_set} set's van` : "a real van"} - retire or re-plate it first`);
  }
  if (!id) {
    const made = await createVehicle(
      {
        registrationPlate: v.plate,
        make: v.make,
        model: v.model,
        year: v.year,
        bodyType: "van",
        fuelType: "diesel",
        ownership: "effy_owned",
        payloadKg: 1000,
        loadVolumeLitres: 5000,
        crateCapacity: 32,
        canCarryChilled: v.canCarryChilled,
        canCarryFrozen: false,
        registrationExpiresOn: inDays(330),
        insuranceExpiresOn: inDays(330),
        roadworthyExpiresOn: inDays(330),
        insurancePolicyReference: `FICTIONAL-${v.plate}`,
      },
      actor,
      scope,
    );
    id = made.id;
  }
  await withTransaction((tx) => markReviewVan(tx, id!, set));
}

async function upkeepNow(): Promise<Record<string, number | string>> {
  // A pass claims the upkeep for 50 seconds (the scheduled one, or this tool's own last run): wait it out.
  for (let i = 0; i < 7; i += 1) {
    const out = await runUpkeep(new Date(), { forceDaily: true });
    if (out.skipped !== "pass_in_progress") return out;
    if (i === 0) console.log("  another pass ran under a minute ago - waiting for it (up to a minute)");
    await new Promise((r) => setTimeout(r, 10_000));
  }
  fail("the scheduled upkeep held its lock for a minute; run this again");
}

const setView = async (set: ReviewSet): Promise<ReviewSetView> => (await view(pooled, true)).sets.find((s) => s.set === set)!;

interface Secrets {
  passwords: Map<string, string>;
  driverCode: string | null;
  phoneCode: string | null;
}

async function readySet(set: ReviewSet, until: string, newCodes: boolean, newPasswords: boolean, actor: string): Promise<Secrets> {
  const f = REVIEW_SETS[set];
  const out: Secrets = { passwords: new Map(), driverCode: null, phoneCode: null };
  console.log(`\n######## ${f.store} set`);

  console.log("== demo shop");
  const shop = await withTransaction((tx) => ensureReviewShop(tx, set));
  if (!shop) fail("there is no demo postcode - run `make review-seed ENV=… POSTCODE=<four digits>` first");
  console.log(`  ${f.shop.name} (${f.shop.code}) ${shop.made ? "made" : "already there"}`);

  console.log("== accounts");
  const driverIds: string[] = [];
  for (const a of setAccounts(set)) {
    if (a.audience === "driver") {
      const d = await ensureDriver({ name: reviewPersonName(a), email: a.address }, actor);
      driverIds.push(d.id);
      console.log(`  ${a.slot.padEnd(16)} ${reviewPersonName(a)} - ${d.created ? "made" : "already there"}`);
    } else {
      const p = await ensureCustomer(a, newPasswords);
      if (p) out.passwords.set(a.slot, p);
      console.log(`  ${a.slot.padEnd(16)} ${reviewPersonName(a)} - ${p ? "ready, new password" : "already there"}`);
    }
  }

  console.log("== marks and codes");
  let page = await setView(set);
  for (const row of page.accounts) {
    if (!row.marked) {
      await markSlot(row.slot, actor);
      console.log(`  ${row.slot.padEnd(16)} marked`);
    }
  }
  page = await setView(set);
  if (page.driverCode.set && !newCodes) {
    console.log(`  driver code kept (set ${page.driverCode.setAt?.slice(0, 10)}; NEW_CODES=1 replaces it)`);
  } else {
    out.driverCode = (await newCode(set, actor)).code;
    console.log(`  driver code ${page.driverCode.set ? "replaced" : "set"} (both drivers)`);
  }
  if (page.phoneCode.set && !newCodes) {
    console.log(`  phone setup code kept (set ${page.phoneCode.setAt?.slice(0, 10)}); ${page.phoneCode.phones} review phone(s) now`);
  } else {
    out.phoneCode = (await newPhoneSetupCode(set, actor)).code;
    console.log(`  phone setup code ${page.phoneCode.set ? "replaced" : "made"}`);
  }

  console.log("== review access");
  await setAccess(set, { on: true, endsOn: until }, actor);
  page = await setView(set);
  console.log(`  on until ${page.endsAt}`);

  console.log("== vans");
  for (const v of f.vans) await ensureReviewVan(set, v, actor);
  for (let i = 0; i < driverIds.length; i += 1) {
    const plate = f.vans[i]?.plate;
    const held = plate ? await ensureVan(driverIds[i]!, actor, plate) : null;
    console.log(`  ${setAccounts(set).filter((a) => a.audience === "driver")[i]!.slot.padEnd(16)} ${held ? `holds ${held}` : "no van of its own set"}`);
  }
  return out;
}

async function main(): Promise<void> {
  const until = process.env.UNTIL ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) fail("UNTIL=<yyyy-mm-dd> is required - the last day reviewers may sign in (at most 30 days ahead)");
  const which = process.env.SET || "both";
  if (which !== "both" && !isReviewSet(which)) fail("SET must be apple, google or both");
  const sets: ReviewSet[] = which === "both" ? [...REVIEW_SET_KEYS] : [which as ReviewSet];
  const newCodes = process.env.NEW_CODES === "1";
  const newPasswords = process.env.NEW_PASSWORDS === "1";

  if (!(await demoPostcode(pooled))) fail("there is no demo postcode - run `make review-seed ENV=… POSTCODE=<four digits>` first");

  installReviewParts();
  const actor = await actorSub();
  const secrets = new Map<ReviewSet, Secrets>();
  for (const set of sets) secrets.set(set, await readySet(set, until, newCodes, newPasswords, actor));

  console.log("\n== upkeep pass");
  console.log(`  ${JSON.stringify(await upkeepNow())}`);

  const page = await view(pooled, true);
  console.log("== readiness (back-office › Settings › Review access)");
  let notReady = 0;
  for (const s of page.sets.filter((x) => sets.includes(x.set))) {
    for (const row of s.accounts) {
      const missing = Object.entries(row.checks).filter(([k, v]) => v === false && k !== "notClosing").map(([k]) => k);
      if (row.checks.notClosing === false) missing.push("closing");
      if (!row.ready) notReady += 1;
      console.log(`  ${row.slot.padEnd(16)} ${row.ready ? "Ready" : `NOT READY - ${missing.join(", ") || "see the page"}`}`);
    }
  }

  const anySecret = [...secrets.values()].some((x) => x.passwords.size > 0 || x.driverCode || x.phoneCode);
  if (anySecret) {
    console.log("\n== shown once - copy into the store forms now; never into the repository");
    for (const [set, x] of secrets) {
      const f = REVIEW_SETS[set];
      const accounts = setAccounts(set);
      console.log(`  ${f.store} (${f.form}):`);
      for (const a of accounts) {
        const p = x.passwords.get(a.slot);
        if (p) console.log(`    customer app  ${a.address}  password: ${p}`);
      }
      if (x.driverCode) {
        console.log(`    driver app    ${accounts.filter((a) => a.audience === "driver").map((a) => a.address).join(" and ")}  code: ${x.driverCode}`);
      }
      if (x.phoneCode) console.log(`    driver app    phone setup code (goes in the review notes): ${x.phoneCode}`);
    }
  }
  const total = sets.length * 3;
  console.log(notReady === 0 ? `\nAll ${total} ready. Next: make review-check.` : `\n${notReady} not ready yet - the upkeep runs every minute; run make review-check in a few minutes.`);
  process.exit(0);
}

main().catch((err) => fail(`failed - ${err instanceof Error ? err.message : String(err)}`));
