// `make review-ready ENV=<env> UNTIL=<yyyy-mm-dd>`: makes the platform ready for App Store and Google Play review in one go
// (129), through the same writers back-office › Settings › Review access uses:
//
//   1. The two review drivers (driver-pool login + record, no email) and the two review customers (customer-pool login
//      with a password, then the customer app's own first sign-in and GET /customer/v1/me, which makes the record).
//   2. All four marked; each review driver's code set - only when it has none (or NEW_CODES=1): replacing a code signs
//      out a reviewer who is using it. Customer passwords likewise: set when the login is made (or NEW_PASSWORDS=1).
//      The review phone setup code (129 A) likewise: made when there is none (or NEW_CODES=1).
//   3. Review access on until UNTIL (at most 30 days ahead); running it again moves the end date.
//   4. A free van issued to each review driver (`make seed-fleet` makes vans in dev; none is needed for the demo work).
//   5. One upkeep pass now, daily part included: demo work, the customers' address, points and order history.
//   6. The page's own readiness rows, and the new passwords and codes - shown once, for the store forms. Never written
//      anywhere else.
//
// Needs `make review-seed POSTCODE=…` first (the demo shop and postcode). Run by scripts/review-ready.sh, never by hand.
import { randomInt } from "node:crypto";

import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { pooled } from "@effy/edge-shared";
import { REVIEW_ACCOUNTS, type ReviewAccount } from "@effy/shared-types";

import { installReviewParts } from "../src/review/parts";
import { view } from "../src/review/repository";
import { markSlot, newCode, newPhoneSetupCode, setAccess } from "../src/review/service";
import { runUpkeep } from "../src/review/upkeep";

import { actorSub, ensureDriver, ensureVan } from "./seed-fleet";
import { api, required, signInCustomer } from "./review-auth";

const cognito = new CognitoIdentityProviderClient({});
const STORE_WORDS = { apple: "App Store", google: "Google Play" } as const;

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
          { Name: "given_name", Value: STORE_WORDS[a.store] },
          { Name: "family_name", Value: "Reviewer" },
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

async function main(): Promise<void> {
  const until = process.env.UNTIL ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) fail("UNTIL=<yyyy-mm-dd> is required - the last day reviewers may sign in (at most 30 days ahead)");
  const newCodes = process.env.NEW_CODES === "1";
  const newPasswords = process.env.NEW_PASSWORDS === "1";

  const demo = await pooled.query(`SELECT 1 FROM public.shop WHERE is_demo`);
  if (demo.rowCount === 0) fail("there is no demo shop - run `make review-seed ENV=… POSTCODE=<four digits>` first");

  installReviewParts();
  const actor = await actorSub();
  const passwords = new Map<string, string>();
  const codes = new Map<string, string>();

  console.log("== accounts");
  for (const a of REVIEW_ACCOUNTS) {
    if (a.audience === "driver") {
      const d = await ensureDriver({ name: `Review driver (${STORE_WORDS[a.store]})`, email: a.address }, actor);
      console.log(`  ${a.slot.padEnd(16)} ${d.created ? "made" : "already there"}`);
    } else {
      const p = await ensureCustomer(a, newPasswords);
      if (p) passwords.set(a.slot, p);
      console.log(`  ${a.slot.padEnd(16)} ${p ? "ready, new password" : "already there"}`);
    }
  }

  console.log("== marks and codes");
  let page = await view(pooled, true);
  for (const row of page.accounts) {
    if (!row.marked) {
      await markSlot(row.slot, actor);
      console.log(`  ${row.slot.padEnd(16)} marked`);
    }
  }
  page = await view(pooled, true);
  for (const row of page.accounts) {
    if (row.audience !== "driver") continue;
    if (row.checks.codeSet && !newCodes) {
      console.log(`  ${row.slot.padEnd(16)} code kept (set ${row.checks.codeSetAt?.slice(0, 10)}; NEW_CODES=1 replaces it)`);
      continue;
    }
    const c = await newCode(row.slot, actor);
    codes.set(row.slot, c.code);
    console.log(`  ${row.slot.padEnd(16)} ${row.checks.codeSet ? "code replaced" : "code set"}`);
  }

  console.log("== review phone setup code (129 A)");
  let phoneCode: string | null = null;
  if (page.phoneCode.set && !newCodes) {
    console.log(`  kept (set ${page.phoneCode.setAt?.slice(0, 10)}; NEW_CODES=1 replaces it); ${page.phoneCode.phones} review phone(s) now`);
  } else {
    phoneCode = (await newPhoneSetupCode(actor)).code;
    console.log(`  ${page.phoneCode.set ? "replaced" : "made"}`);
  }

  console.log("== review access");
  await setAccess({ on: true, endsOn: until }, actor);
  page = await view(pooled, true);
  console.log(`  on until ${page.endsAt}`);

  console.log("== vans");
  for (const row of page.accounts) {
    if (row.audience !== "driver" || !row.account) continue;
    const plate = await ensureVan(row.account.id, actor);
    console.log(`  ${row.slot.padEnd(16)} ${plate ? `holds ${plate}` : "no free van (fine: demo work needs none; make seed-fleet adds vans in dev)"}`);
  }

  console.log("== upkeep pass");
  console.log(`  ${JSON.stringify(await upkeepNow())}`);

  page = await view(pooled, true);
  console.log("== readiness (back-office › Settings › Review access)");
  let notReady = 0;
  for (const row of page.accounts) {
    const missing = Object.entries(row.checks).filter(([k, v]) => v === false && k !== "notClosing").map(([k]) => k);
    if (row.checks.notClosing === false) missing.push("closing");
    if (!row.ready) notReady += 1;
    console.log(`  ${row.slot.padEnd(16)} ${row.ready ? "Ready" : `NOT READY - ${missing.join(", ") || "see the page"}`}`);
  }

  if (passwords.size + codes.size > 0 || phoneCode) {
    console.log("\n== shown once - copy into the store forms now; never into the repository");
    for (const a of REVIEW_ACCOUNTS) {
      const secret = passwords.get(a.slot) ?? codes.get(a.slot);
      if (secret) console.log(`  ${STORE_WORDS[a.store].padEnd(12)} ${a.audience.padEnd(9)} ${a.address}  ${a.audience === "driver" ? "code" : "password"}: ${secret}`);
    }
    if (phoneCode) console.log(`  Both stores  driver app   review phone setup code (goes in the review notes): ${phoneCode}`);
  }
  console.log(notReady === 0 ? "\nAll four ready. Next: make review-check." : `\n${notReady} not ready yet - the upkeep runs every minute; run make review-check in a few minutes.`);
  process.exit(0);
}

main().catch((err) => fail(`failed - ${err instanceof Error ? err.message : String(err)}`));
