// `make review-check ENV=<env>`: a robot reviewer, run before every store submission. For each review account it signs in
// exactly as a reviewer would (no email, from anywhere) and reads what the reviewer will see first:
//
//   customer - password sign-in; /customer/v1/me; points to pay with; a saved address Effy delivers to.
//   driver   - code sign-in; /driver/v1/me; /driver/v1/today has work, and it is open now.
//   phone    - (129 A) "Set up as an Effy phone" with the review setup code, from a new key, as the app does; its
//              "Who's driving?" offers exactly the review drivers. Then that test phone is removed again (as back-office's
//              Remove would), so checks never fill the ten review phones.
//
// Plus review access itself: on, and not ending within REVIEW_CHECK_MIN_DAYS (default 7). Exits non-zero on any failure.
// The passwords and codes come from scripts/review-check.sh (asked for, never stored); an account left blank is skipped.
// Each driver check is one code sign-in: it shows in Settings › Review access › Code sign-ins and counts towards the
// code's limit (6 an hour).
import { pooled, withTransaction } from "@effy/edge-shared";
import { removePhone } from "@effy/edge-shared/phones";
import { REVIEW_ACCOUNTS, type AddressDTO, type CustomerPointsDTO, type RosterResponse, type TodayDTO } from "@effy/shared-types";

import { view } from "../src/review/repository";

import { api, signInCustomer, signInDriver, TestPhone } from "./review-auth";
import { actorSub } from "./seed-fleet";

let failures = 0;
function ok(slot: string, what: string): void {
  console.log(`  ok    ${slot.padEnd(16)} ${what}`);
}
function bad(slot: string, what: string): void {
  failures += 1;
  console.log(`  FAIL  ${slot.padEnd(16)} ${what}`);
}

function secretFor(slot: string): string {
  return (process.env[`REVIEW_SECRET_${slot.replace("-", "_").toUpperCase()}`] ?? "").trim();
}

async function checkCustomer(slot: string, email: string, password: string): Promise<void> {
  const t = await signInCustomer(email, password);
  ok(slot, "signed in with the password");
  const me = await api(`/customer/v1/me`, t.idToken);
  if (me.status !== 200) return bad(slot, `GET /customer/v1/me answered ${me.status}`);
  ok(slot, "account opens");
  const points = await api<CustomerPointsDTO>(`/customer/v1/points`, t.idToken);
  if (points.status !== 200) bad(slot, `GET /customer/v1/points answered ${points.status}`);
  else if (points.body.points <= 0) bad(slot, "no points to pay with");
  else ok(slot, `${points.body.points} points (A$${points.body.valueAmount}) to pay with`);
  const list = await api<AddressDTO[] | { items?: AddressDTO[]; addresses?: AddressDTO[] }>(`/customer/v1/addresses`, t.idToken);
  const addresses = Array.isArray(list.body) ? list.body : (list.body.items ?? list.body.addresses ?? []);
  const served = addresses.find((a) => a.coverage === "effy");
  if (list.status !== 200) bad(slot, `GET /customer/v1/addresses answered ${list.status}`);
  else if (!served) bad(slot, "no saved address Effy delivers to (the demo address is made by the upkeep's daily part)");
  else ok(slot, `delivers to ${served.line1}, ${served.postalCode}`);
}

async function checkDriver(slot: string, email: string, code: string): Promise<void> {
  const t = await signInDriver(email, code);
  ok(slot, "signed in with the code (no email sent)");
  const me = await api(`/driver/v1/me`, t.accessToken);
  if (me.status !== 200) return bad(slot, `GET /driver/v1/me answered ${me.status}`);
  ok(slot, "account opens");
  const today = await api<TodayDTO>(`/driver/v1/today`, t.accessToken);
  if (today.status !== 200) return bad(slot, `GET /driver/v1/today answered ${today.status}`);
  const d = today.body;
  if (d.phase === "idle") return bad(slot, "Today has no work (the upkeep builds a demo set within a minute; try again)");
  if (d.opening) return bad(slot, `work is there but not open until ${d.opening.label}`);
  const what = d.stageLabel ?? d.active?.title ?? (d.loadStep ? "load the van" : "work");
  ok(slot, `${d.phase} work open now - ${what}${d.dueLabel ? `, due ${d.dueLabel}` : ""}`);
}

async function checkPhone(code: string): Promise<void> {
  const slot = "review-phone";
  const phone = new TestPhone();
  const reg = await phone.register(code);
  if (reg.status !== 201) return bad(slot, `the setup code was refused (${reg.status} ${JSON.stringify(reg.body)})`);
  ok(slot, `set up as "${reg.body.name}"`);
  try {
    const roster = await phone.request<RosterResponse>("GET", "/driver/v1/phone/roster");
    if (roster.status !== 200) return bad(slot, `"Who's driving?" answered ${roster.status}`);
    const offered = roster.body.people.map((p) => p.driverId).sort();
    const expected = (
      await pooled.query<{ id: string }>(
        `SELECT d.id::text AS id FROM public.review_account ra JOIN public.driver d ON d.id = ra.driver_id WHERE d.status = 'active'`,
      )
    ).rows.map((r) => r.id).sort();
    if (offered.length === 0) bad(slot, `"Who's driving?" is empty`);
    else if (JSON.stringify(offered) !== JSON.stringify(expected)) bad(slot, `"Who's driving?" offers ${offered.length}, expected the ${expected.length} review driver(s)`);
    else ok(slot, `"Who's driving?" offers the ${offered.length} review driver(s) and no one else`);
  } finally {
    const actor = await actorSub();
    await withTransaction((tx) => removePhone(tx, { phoneId: phone.id, reason: "other", actorSub: actor }));
    console.log(`  tidy  ${slot.padEnd(16)} removed the test phone again`);
  }
}

async function main(): Promise<void> {
  const minDays = Number(process.env.REVIEW_CHECK_MIN_DAYS ?? "7");
  const page = await view(pooled, false);
  console.log("== review access");
  if (!page.on || !page.endsAt) {
    bad("access", "review access is OFF - run make review-ready UNTIL=<date>");
  } else {
    const days = (Date.parse(page.endsAt) - Date.now()) / 86_400_000;
    if (days < minDays) bad("access", `ends ${page.endsAt} (${days.toFixed(1)} days) - extend it: make review-ready UNTIL=<date>`);
    else ok("access", `on until ${page.endsAt} (${Math.floor(days)} days)`);
  }
  for (const row of page.accounts) {
    if (!row.ready) bad(row.slot, "not Ready on the Review access page");
  }

  console.log("== signing in as the reviewers");
  for (const a of REVIEW_ACCOUNTS) {
    const secret = secretFor(a.slot);
    if (!secret) {
      console.log(`  skip  ${a.slot.padEnd(16)} no ${a.audience === "driver" ? "code" : "password"} given`);
      continue;
    }
    try {
      if (a.audience === "customer") await checkCustomer(a.slot, a.address, secret);
      else await checkDriver(a.slot, a.address, secret);
    } catch (err) {
      bad(a.slot, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    }
  }

  const phoneCode = (process.env.REVIEW_SECRET_PHONE_CODE ?? "").trim();
  if (!page.phoneCode.set) bad("review-phone", "no review phone setup code - run make review-ready");
  else if (!phoneCode) console.log(`  skip  ${"review-phone".padEnd(16)} no setup code given`);
  else {
    try {
      await checkPhone(phoneCode);
    } catch (err) {
      bad("review-phone", err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    }
  }

  console.log(failures === 0 ? "\nReady for review." : `\n${failures} problem(s) - not ready for review.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("review-check: failed -", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
