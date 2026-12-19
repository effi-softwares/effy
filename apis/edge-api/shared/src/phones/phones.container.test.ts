import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { generateKeyPairSync } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { parseListQuery } from "../lib/list-query";
import { transactorFor, type Transactor } from "../lib/db";
import { migrationSql } from "../testing/migrations";
import { phoneActivitySource } from "./activity";
import { PhoneRefusalError } from "./errors";
import { checkPin, clearPin, grantPinSignIn, phonePausedUntil, pinState, setPin, unlockPin } from "./pin";
import { listPhones, listPhoneSessions, openPhoneSession, PHONE_LIST_SPEC, PHONE_SESSION_LIST_SPEC, phoneRecord, phoneViewCounts } from "./read";
import { cancelCode, codeState, createCode, registerPhone, removePhone, removeReviewPhones, renamePhone } from "./registry";
import { offeredDriver, roster } from "./roster";
import { closeOvernight, emailCodeIsFresh, endDriverSessions, endSession, startSession, tokenIsEnded } from "./sessions";
import { purgePhoneTraces } from "./signature";
import { REVIEW_PHONES_MAX, REVIEW_SET_KEYS, reviewAccount, type ReviewSet, type ReviewSlot } from "@effy/shared-types";
import { mark, phoneCodeState, setAccessOff, setAccessOn, setPhoneCode } from "../review/access";

/** 124: phones, codes, PINs, sessions and the roster against the real schema. */
const RUN = process.env.CONTAINER_TESTS === "1";
const d = RUN ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transactor;
let seq = 0;

const PEPPER = async () => "a-test-pepper-that-is-long-enough-0123456789";
const STAFF = "staff-sub-1";
const one = async <T>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0] as T;
const key = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({ format: "der", type: "spki" }) as Buffer;

async function driver(name: string, over: { status?: string; phone?: string } = {}): Promise<{ id: string; sub: string }> {
  const sub = `drv-${++seq}`;
  const row = await one<{ id: string }>(
    `INSERT INTO public.driver (cognito_sub, name, work_email, status, contact_phone) VALUES ($1, $2, $3, $4, $5) RETURNING id::text AS id`,
    [sub, name, `${sub}@example.test`, over.status ?? "active", over.phone ?? null],
  );
  return { id: row.id, sub };
}

async function phone(name: string): Promise<string> {
  const code = await transact((tx) => createCode(tx, { name, actorSub: STAFF }));
  return (await transact((tx) => registerPhone(tx, { code: code.code, publicKey: key(), platform: "android", model: "Test" }))).phoneId;
}

const pin = (driverId: string, value: string) => transact((tx) => setPin(tx, { driverId, pin: value, actorSub: "drv" }, PEPPER));
const check = (driverId: string, value: string, phoneId: string | null) => transact((tx) => checkPin(tx, { driverId, pin: value, phoneId }, PEPPER));
const nowSeconds = () => Math.floor(Date.now() / 1000);
const refusal = (reason: string) => expect.objectContaining({ reason });

d("shared driver phones (124, container)", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 8 });
    await pool.query(`DO $$ BEGIN CREATE ROLE effy_shopper; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    await pool.query(migrationSql());
    transact = transactorFor(pool);
    await pool.query(`INSERT INTO admin.staff (cognito_sub, email, name) VALUES ($1, 'staff@example.test', 'Alex Chen')`, [STAFF]);
  }, 180_000);
  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE public.phone_pin_attempt, public.phone_pin_grant, public.phone_request_nonce, public.phone_session, public.driver_pin,
                               public.phone_registration_code, public.shared_phone, public.driver CASCADE`);
  });

  describe("registering", () => {
    it("one code registers one phone, under the name staff chose", async () => {
      const code = await transact((tx) => createCode(tx, { name: "  Van   3 phone ", actorSub: STAFF }));
      expect(code.qr).toBe(`effy-phone:1:${code.code}`);
      expect((await codeState(pool, code.codeId))?.state).toBe("waiting");
      const made = await transact((tx) => registerPhone(tx, { code: code.code.toLowerCase(), publicKey: key(), platform: "ios" }));
      expect(made.name).toBe("Van 3 phone");
      expect(await codeState(pool, code.codeId)).toEqual({ state: "used", phoneId: made.phoneId });
      await expect(transact((tx) => registerPhone(tx, { code: code.code, publicKey: key(), platform: "ios" }))).rejects.toEqual(refusal("code_invalid"));
    });

    it("two phones racing for one code: one wins", async () => {
      const code = await transact((tx) => createCode(tx, { name: "Race", actorSub: STAFF }));
      const go = () => transact((tx) => registerPhone(tx, { code: code.code, publicKey: key(), platform: "ios" }));
      const results = await Promise.allSettled([go(), go(), go()]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    });

    it("refuses an expired, a cancelled, an unknown and a malformed code alike", async () => {
      const a = await transact((tx) => createCode(tx, { name: "A", actorSub: STAFF }));
      await pool.query(`UPDATE public.phone_registration_code SET expires_at = now() - interval '1 second' WHERE id = $1`, [a.codeId]);
      expect((await codeState(pool, a.codeId))?.state).toBe("expired");
      const b = await transact((tx) => createCode(tx, { name: "B", actorSub: STAFF }));
      await transact((tx) => cancelCode(tx, b.codeId, STAFF));
      expect((await codeState(pool, b.codeId))?.state).toBe("cancelled");
      for (const code of [a.code, b.code, "K7P4QX2MN", "nope"]) {
        await expect(transact((tx) => registerPhone(tx, { code, publicKey: key(), platform: "ios" }))).rejects.toEqual(refusal("code_invalid"));
      }
    });

    it("keeps names unique among registered phones, whatever the case, and frees a removed phone's", async () => {
      const id = await phone("Van 1");
      await expect(transact((tx) => createCode(tx, { name: "van 1", actorSub: STAFF }))).rejects.toEqual(refusal("phone_name_taken"));
      // Taken between the code and its use.
      const x = await transact((tx) => createCode(tx, { name: "Twin", actorSub: STAFF }));
      const y = await transact((tx) => createCode(tx, { name: "Twin", actorSub: STAFF }));
      await transact((tx) => registerPhone(tx, { code: x.code, publicKey: key(), platform: "ios" }));
      await expect(transact((tx) => registerPhone(tx, { code: y.code, publicKey: key(), platform: "ios" }))).rejects.toEqual(refusal("phone_name_taken"));
      await transact((tx) => removePhone(tx, { phoneId: id, reason: "retired", actorSub: STAFF }));
      await expect(phone("Van 1")).resolves.toBeTruthy();
    });

    it("renames under the revision it was read with", async () => {
      const id = await phone("Old");
      await transact((tx) => renamePhone(tx, { phoneId: id, name: "New", revision: 1, actorSub: STAFF }));
      await expect(transact((tx) => renamePhone(tx, { phoneId: id, name: "Newer", revision: 1, actorSub: STAFF }))).rejects.toEqual(refusal("stale"));
      await expect(transact((tx) => renamePhone(tx, { phoneId: id, name: "x".repeat(41), actorSub: STAFF }))).rejects.toEqual(refusal("name_invalid"));
      expect((await phoneRecord(pool, id))?.name).toBe("New");
    });
  });

  describe("PINs", () => {
    it("is stored hashed, with its own salt, and only the right one is accepted", async () => {
      const a = await driver("Priya Sharma");
      const b = await driver("Tom Reid");
      expect(await pin(a.id, "482913")).toEqual({ kind: "set" });
      await pin(b.id, "482913");
      const stored = await pool.query<{ pin_hash: Buffer; pin_salt: Buffer }>(`SELECT pin_hash, pin_salt FROM public.driver_pin`);
      expect(stored.rows[0]!.pin_hash.equals(stored.rows[1]!.pin_hash)).toBe(false);
      expect(await check(a.id, "482913", null)).toEqual({ kind: "ok" });
      expect(await check(a.id, "482914", null)).toEqual({ kind: "wrong", triesLeft: 4 });
      // Another pepper cannot open it: a copied table is useless alone.
      expect((await transact((tx) => checkPin(tx, { driverId: a.id, pin: "482913", phoneId: null }, async () => "x".repeat(40)))).kind).toBe("wrong");
    });

    it("refuses an easy PIN and the driver's own phone number", async () => {
      const a = await driver("Priya Sharma", { phone: "0412 345 002" });
      expect(await pin(a.id, "123456")).toEqual({ kind: "too_easy", problem: "sequence" });
      expect(await pin(a.id, "345002")).toEqual({ kind: "too_easy", problem: "phone" });
      expect((await pinState(pool, a.id)).state).toBe("none");
    });

    it("locks on the fifth miss in a row, on every phone, until unlocked; a right PIN in between starts the count again", async () => {
      const a = await driver("Priya Sharma");
      const p1 = await phone("P1");
      const p2 = await phone("P2");
      await pin(a.id, "482913");
      for (let i = 0; i < 4; i++) expect((await check(a.id, "000001", p1)).kind).toBe("wrong");
      expect((await check(a.id, "482913", p1)).kind).toBe("ok");
      for (let i = 4; i >= 1; i--) expect(await check(a.id, "000001", p1)).toEqual({ kind: "wrong", triesLeft: i });
      expect((await check(a.id, "000001", p2)).kind).toBe("locked");
      expect((await check(a.id, "482913", p2)).kind).toBe("locked");
      expect(await pinState(pool, a.id)).toMatchObject({ state: "locked", lockedPhone: { id: p2, name: "P2" } });
      await transact((tx) => unlockPin(tx, a.id, STAFF));
      expect((await check(a.id, "482913", null)).kind).toBe("ok");
      await expect(transact((tx) => unlockPin(tx, a.id, STAFF))).rejects.toEqual(refusal("pin_not_locked"));
    });

    it("counts parallel guesses one after another: eight at once lock after five", async () => {
      const a = await driver("Priya Sharma");
      await pin(a.id, "482913");
      const kinds = (await Promise.all(Array.from({ length: 8 }, () => check(a.id, "000001", null)))).map((r) => r.kind);
      expect(kinds.filter((k) => k === "wrong")).toHaveLength(4);
      expect(kinds.filter((k) => k === "locked")).toHaveLength(4);
    });

    it("pauses the phone after ten misses, whoever's, and says until when", async () => {
      const p = await phone("P");
      const other = await phone("Other");
      const people = await Promise.all(["A A", "B B", "C C"].map((n) => driver(n)));
      for (const x of people) await pin(x.id, "482913");
      for (let i = 0; i < 10; i++) await check(people[i % 3]!.id, "000001", p);
      const paused = await check(people[0]!.id, "482913", p);
      expect(paused.kind).toBe("paused");
      const until = (await phonePausedUntil(pool, p))!;
      expect(until.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
      // Only there: another phone is not paused, and a paused try counts against nobody.
      expect((await check(people[0]!.id, "482913", other)).kind).toBe("ok");
      await pool.query(`UPDATE public.phone_pin_attempt SET at = at - interval '15 minutes'`);
      expect(await phonePausedUntil(pool, p)).toBeNull();
    });

    it("a new PIN ends a lock; a cleared one is gone", async () => {
      const a = await driver("Priya Sharma");
      await pin(a.id, "482913");
      for (let i = 0; i < 5; i++) await check(a.id, "000001", null);
      expect(await pin(a.id, "719482")).toEqual({ kind: "changed" });
      expect((await check(a.id, "719482", null)).kind).toBe("ok");
      expect(await transact((tx) => clearPin(tx, a.id, STAFF))).toBe(true);
      expect(await transact((tx) => clearPin(tx, a.id, STAFF))).toBe(false);
      expect((await check(a.id, "719482", null)).kind).toBe("not_set");
    });

    it("no PIN, hash or code reaches the audit log", async () => {
      const a = await driver("Priya Sharma");
      await pin(a.id, "482913");
      const code = await transact((tx) => createCode(tx, { name: "X", actorSub: STAFF }));
      const log = JSON.stringify((await pool.query(`SELECT * FROM admin.audit_log`)).rows);
      expect(log).not.toContain("482913");
      expect(log).not.toContain(code.code);
    });
  });

  describe("sessions", () => {
    it("says PIN only when the server granted one on that phone just before the token; anything else is an email code", async () => {
      const a = await driver("Priya Sharma");
      const p = await phone("P");
      const other = await phone("Other");
      await pin(a.id, "482913");
      const start = (phoneId: string, authTime = nowSeconds()) => transact((tx) => startSession(tx, { phoneId, driverId: a.id, authTime }));
      expect(await start(p)).toMatchObject({ method: "email_code", needsPin: "enter" });
      await transact((tx) => grantPinSignIn(tx, a.id, p));
      expect(await start(p)).toMatchObject({ method: "pin", needsPin: null });
      expect((await start(other)).method).toBe("email_code");
      expect((await start(p, nowSeconds() - 600)).method).toBe("email_code");
    });

    it("a PIN sign-in may never choose a new PIN without the old one - not even after the PIN is cleared or used again", async () => {
      const a = await driver("Priya Sharma");
      const p = await phone("P");
      await pin(a.id, "482913");
      await transact((tx) => grantPinSignIn(tx, a.id, p));
      const pinToken = nowSeconds();
      expect(await emailCodeIsFresh(pool, a.id, pinToken)).toBe(false);
      await transact((tx) => clearPin(tx, a.id, STAFF));
      expect(await emailCodeIsFresh(pool, a.id, pinToken)).toBe(false);
      await pool.query(`INSERT INTO public.phone_pin_grant (driver_id, phone_id, at) VALUES ($1, $2, now() + interval '5 minutes')`, [a.id, p]);
      expect(await emailCodeIsFresh(pool, a.id, pinToken)).toBe(false);
      const b = await driver("Tom Reid");
      expect(await emailCodeIsFresh(pool, b.id, nowSeconds())).toBe(true);
      expect(await emailCodeIsFresh(pool, b.id, nowSeconds() - 601)).toBe(false);
    });

    it("ends at the next 03:00 on Effy's clock, and a phone has one driver at a time", async () => {
      const a = await driver("Priya Sharma");
      const b = await driver("Tom Reid");
      const p = await phone("P");
      const s = await transact((tx) => startSession(tx, { phoneId: p, driverId: a.id, authTime: nowSeconds() }));
      const local = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Melbourne", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(s.endsAt));
      expect(local).toBe("03:00");
      const hours = (Date.parse(s.endsAt) - Date.now()) / 3_600_000;
      expect(hours).toBeGreaterThan(0);
      expect(hours).toBeLessThanOrEqual(25);
      expect(s.needsPin).toBe("choose");
      await transact((tx) => startSession(tx, { phoneId: p, driverId: b.id, authTime: nowSeconds() }));
      const rows = await pool.query(`SELECT driver_id::text AS d, end_reason FROM public.phone_session WHERE phone_id = $1 ORDER BY started_at`, [p]);
      expect(rows.rows).toEqual([{ d: a.id, end_reason: "switch_driver" }, { d: b.id, end_reason: null }]);
    });

    it("the app's ending is idempotent and only its own", async () => {
      const a = await driver("Priya Sharma");
      const b = await driver("Tom Reid");
      const p = await phone("P");
      const s = await transact((tx) => startSession(tx, { phoneId: p, driverId: a.id, authTime: nowSeconds() }));
      const end = (driverId: string, reason: "end_shift" | "overnight") => transact((tx) => endSession(tx, { sessionId: s.sessionId, phoneId: p, driverId, reason }));
      await expect(end(b.id, "end_shift")).rejects.toBeInstanceOf(PhoneRefusalError);
      await end(a.id, "end_shift");
      await end(a.id, "overnight");
      expect((await one<{ r: string }>(`SELECT end_reason AS r FROM public.phone_session WHERE id = $1`, [s.sessionId])).r).toBe("end_shift");
    });

    it("removing a phone signs out whoever is on it, everywhere, and takes their push registrations", async () => {
      const a = await driver("Priya Sharma");
      const bystander = await driver("Tom Reid");
      const p = await phone("P");
      const q = await phone("Q");
      await transact((tx) => startSession(tx, { phoneId: p, driverId: a.id, authTime: nowSeconds() }));
      await transact((tx) => startSession(tx, { phoneId: q, driverId: bystander.id, authTime: nowSeconds() }));
      for (const x of [a, bystander]) {
        await pool.query(`INSERT INTO public.device_token (subject_sub, audience, platform, fcm_token) VALUES ($1, 'driver', 'android', $2)`, [x.sub, `t-${x.sub}`]);
      }
      const out = await transact((tx) => removePhone(tx, { phoneId: p, reason: "lost", actorSub: STAFF }));
      expect(out).toEqual([{ driverId: a.id, sub: a.sub }]);
      const before = (await one<{ at: Date }>(`SELECT signed_out_before AS at FROM public.driver WHERE id = $1`, [a.id])).at;
      expect(tokenIsEnded(nowSeconds() - 5, before)).toBe(true);
      expect(tokenIsEnded(nowSeconds() + 5, before)).toBe(false);
      expect((await one<{ at: Date | null }>(`SELECT signed_out_before AS at FROM public.driver WHERE id = $1`, [bystander.id])).at).toBeNull();
      expect((await pool.query(`SELECT subject_sub FROM public.device_token`)).rows).toEqual([{ subject_sub: bystander.sub }]);
      expect((await phoneRecord(pool, p))).toMatchObject({ signedIn: null, removedReason: "lost", removedBy: "Alex Chen" });
      await expect(transact((tx) => removePhone(tx, { phoneId: p, reason: "lost", actorSub: STAFF }))).rejects.toEqual(refusal("phone_already_removed"));
      await expect(transact((tx) => removePhone(tx, { phoneId: q, reason: "bored", actorSub: STAFF }))).rejects.toEqual(refusal("reason_invalid"));
    });

    it("a token with no auth_time is ended once anything was, and none is when nothing was", () => {
      expect(tokenIsEnded(null, new Date())).toBe(true);
      expect(tokenIsEnded(null, null)).toBe(false);
    });

    it("closes what a phone never came back to close", async () => {
      const a = await driver("Priya Sharma");
      const p = await phone("P");
      await transact((tx) => startSession(tx, { phoneId: p, driverId: a.id, authTime: nowSeconds() }));
      expect(await transact((tx) => closeOvernight(tx))).toBe(0);
      await pool.query(`UPDATE public.phone_session SET ends_at = now() - interval '1 minute'`);
      expect(await transact((tx) => closeOvernight(tx))).toBe(1);
      expect(await openPhoneSession(pool, a.id)).toBeNull();
    });

    it("suspending ends nobody when there is nobody", async () => {
      expect(await transact((tx) => endDriverSessions(tx, [], "driver_suspended"))).toEqual([]);
    });
  });

  describe("who's driving", () => {
    async function route(driverId: string, status = "planned"): Promise<void> {
      // Only the columns the roster reads; the van is whatever the schema needs.
      const run = (await pool.query<{ id: string }>(
        `INSERT INTO public.delivery_run (run_date, run_time) VALUES (current_date, '13:00')
         ON CONFLICT (run_date, run_time) DO UPDATE SET run_time = EXCLUDED.run_time RETURNING id`,
      )).rows[0]!.id;
      await pool.query(`SET session_replication_role = replica`);
      await pool.query(
        `INSERT INTO public.route (run_id, number, driver_id, vehicle_id, status, start_kind, start_latitude, start_longitude,
                                   length_km, minutes, grams, started_at, finished_at, ended_at, ended_reason)
         VALUES ($1, (SELECT coalesce(max(number), 0) + 1 FROM public.route WHERE run_id = $1), $2, gen_random_uuid(), $3,
                 'quarters', -37.8, 144.9, 1, 1, 1, now(),
                 CASE WHEN $3 = 'finished' THEN now() END, CASE WHEN $3 = 'ended' THEN now() END, CASE WHEN $3 = 'ended' THEN 'x' END)`,
        [run, driverId, status],
      );
      await pool.query(`SET session_replication_role = DEFAULT`);
    }

    it("is today's drivers, then this phone's recent ones - and nobody else", async () => {
      const single = new Pool({ connectionString: container.getConnectionUri(), max: 1 });
      const saved = pool;
      pool = single;
      try {
        const p = await phone("P");
        const other = await phone("Other");
        const today = await driver("Priya Sharma");
        const recent = await driver("Sam Rowe");
        const elsewhere = await driver("Lee Chen");
        const suspended = await driver("Ana Kovac", { status: "suspended" });
        const tomorrow = await driver("Max Tran");
        const cancelled = await driver("Kim Wu");
        await route(today.id);
        await route(suspended.id);
        await route(tomorrow.id, "finished");
        await route(cancelled.id, "ended");
        for (const [x, ph] of [[recent, p], [elsewhere, other], [suspended, p]] as const) {
          await saved.query(`INSERT INTO public.phone_session (phone_id, driver_id, method, started_at, ends_at, ended_at, end_reason)
                             VALUES ($1, $2, 'pin', now() - interval '2 days', now(), now(), 'end_shift')`, [ph, x.id]);
        }
        await saved.query(`INSERT INTO public.phone_session (phone_id, driver_id, method, started_at, ends_at, ended_at, end_reason)
                           VALUES ($1, $2, 'pin', now() - interval '31 days', now(), now(), 'end_shift')`, [p, tomorrow.id]);
        await saved.query(`UPDATE public.driver SET avatar = 'w07' WHERE id = $1`, [today.id]);
        const r = await roster(single, { id: p, name: "P", reviewSet: null });
        expect(r.people.map((x) => x.avatar)).toEqual(["w07", null]);
        expect(r.people.map((x) => [x.shortName, x.group])).toEqual([["Priya S.", "today"], ["Sam R.", "recent"]]);
        expect(r.people[0]!.line).toBe("Route · 13:00");
        expect(JSON.stringify(r)).not.toMatch(/example\.test|drv-/);
        expect(await offeredDriver(single, { id: p, reviewSet: null }, today.id)).toEqual({ id: today.id, sub: today.sub });
        for (const x of [elsewhere, suspended, tomorrow, cancelled]) expect(await offeredDriver(single, { id: p, reviewSet: null }, x.id)).toBeNull();
      } finally {
        pool = saved;
        await single.end();
      }
    });

    it("offers at most twelve recent drivers", async () => {
      const p = await phone("P");
      for (let i = 0; i < 15; i++) {
        const x = await driver(`Person ${String.fromCharCode(65 + i)}${i}`);
        await pool.query(`INSERT INTO public.phone_session (phone_id, driver_id, method, started_at, ends_at, ended_at, end_reason)
                          VALUES ($1, $2, 'pin', now() - make_interval(hours => $3), now(), now(), 'end_shift')`, [p, x.id, i + 1]);
      }
      expect((await roster(pool, { id: p, name: "P", reviewSet: null })).people).toHaveLength(12);
    });
  });

  it("lists, counts, searches and records phones and sign-ins; the activity log says what happened", async () => {
    const a = await driver("Priya Sharma");
    const p = await phone("Van 3 phone");
    const q = await phone("Spare phone");
    await transact((tx) => startSession(tx, { phoneId: p, driverId: a.id, authTime: nowSeconds() }));
    await pool.query(`UPDATE public.shared_phone SET last_seen_at = now() - interval '8 days' WHERE id = $1`, [q]);
    const list = await listPhones(pool, parseListQuery({}, PHONE_LIST_SPEC));
    expect(list.items.map((x) => [x.name, x.signedIn?.name ?? null, x.stale])).toEqual([["Spare phone", null, true], ["Van 3 phone", "Priya Sharma", false]]);
    expect((await listPhones(pool, parseListQuery({ q: "priya" }, PHONE_LIST_SPEC))).items.map((x) => x.name)).toEqual(["Van 3 phone"]);
    expect((await listPhones(pool, parseListQuery({ signedIn: "no_one" }, PHONE_LIST_SPEC))).items.map((x) => x.name)).toEqual(["Spare phone"]);
    expect((await listPhoneSessions(pool, p, parseListQuery({}, PHONE_SESSION_LIST_SPEC))).items).toMatchObject([{ driver: { initials: "PS" }, endedAt: null }]);
    expect(await openPhoneSession(pool, a.id)).toMatchObject({ phoneName: "Van 3 phone" });
    await transact((tx) => removePhone(tx, { phoneId: q, reason: "retired", actorSub: STAFF }));
    expect(await phoneViewCounts(pool, parseListQuery({}, PHONE_LIST_SPEC))).toEqual({ registered: 1, removed: 1 });
    await pin(a.id, "482913");
    for (let i = 0; i < 5; i++) await check(a.id, "000001", p);
    const src = phoneActivitySource(p);
    const rows = await pool.query(src.sql, src.args);
    expect(rows.rows.map((r) => [r.kind, r.action, r.actor]).sort()).toEqual([["phone", "phone.registered", "Alex Chen"], ["pin", "driver.pin_locked", "Effy"]]);
    expect((await phoneRecord(pool, p))?.wrongPinsToday).toBe(5);
  });

  it("purges traces older than a day and nothing younger", async () => {
    const a = await driver("Priya Sharma");
    const p = await phone("P");
    await pool.query(`INSERT INTO public.phone_pin_attempt (phone_id, driver_id, at) VALUES ($1, $2, now() - interval '25 hours'), ($1, $2, now())`, [p, a.id]);
    await pool.query(`INSERT INTO public.phone_pin_grant (phone_id, driver_id, at) VALUES ($1, $2, now() - interval '25 hours'), ($1, $2, now())`, [p, a.id]);
    await pool.query(`INSERT INTO public.phone_request_nonce (phone_key_digest, nonce, seen_at) VALUES ('\\x00', 'aaaaaaaaaaaaaaaaaa', now() - interval '25 hours')`);
    expect(await purgePhoneTraces(pool)).toEqual({ nonces: 1, attempts: 1, grants: 1 });
  });

  describe("review phones (129 A; amendment B: per review set)", () => {
    const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const reviewPhone = (code: string) => transact((tx) => registerPhone(tx, { code, publicKey: key(), platform: "ios", model: "iPhone" }));
    const onPhone = (id: string, reviewSet: ReviewSet | null) => ({ id, name: "P", reviewSet });

    beforeEach(async () => {
      await pool.query(`TRUNCATE public.review_phone_code, public.review_account, public.review_access_change CASCADE`);
      for (const set of REVIEW_SET_KEYS) await transact((tx) => setAccessOff(tx, set, STAFF).then(() => undefined));
    });

    async function reviewDriver(slot: ReviewSlot): Promise<{ id: string; sub: string }> {
      const a = reviewAccount(slot)!;
      const row = await one<{ id: string }>(
        `INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ($1, $2, $3) RETURNING id::text AS id`,
        [`rev-${slot}`, `${a.givenName} ${a.familyName}`, a.address],
      );
      await transact((tx) => mark(tx, slot, STAFF));
      return { id: row.id, sub: `rev-${slot}` };
    }

    it("a set's setup code works only while that set is on, again and again, as Effy phone 1, 2, …", async () => {
      const { code } = await transact((tx) => setPhoneCode(tx, "apple", STAFF));
      await expect(reviewPhone(code)).rejects.toEqual(refusal("code_invalid"));
      // The other set being on does not open this set's code.
      await transact((tx) => setAccessOn(tx, "google", ahead(5), STAFF));
      await expect(reviewPhone(code)).rejects.toEqual(refusal("code_invalid"));
      await transact((tx) => setAccessOn(tx, "apple", ahead(5), STAFF));
      const a = await reviewPhone(code.toLowerCase());
      const b = await reviewPhone(code);
      expect([a.name, b.name]).toEqual(["Effy phone 1", "Effy phone 2"]);
      expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM public.shared_phone WHERE review_set = 'apple'`)).n).toBe(2);
      expect(await phoneCodeState(pool, "apple")).toEqual(expect.objectContaining({ set: true, phones: 2 }));
      expect(await phoneCodeState(pool, "google")).toEqual(expect.objectContaining({ set: false, phones: 0 }));
      // An ordinary code still registers an ordinary phone.
      expect((await one<{ review: boolean }>(`SELECT review FROM public.shared_phone WHERE id = $1`, [await phone("Van 1")])).review).toBe(false);
    });

    it("at most ten per set; a replaced code stops at once", async () => {
      await transact((tx) => setAccessOn(tx, "apple", ahead(5), STAFF));
      await transact((tx) => setAccessOn(tx, "google", ahead(5), STAFF));
      const { code } = await transact((tx) => setPhoneCode(tx, "apple", STAFF));
      const g = await transact((tx) => setPhoneCode(tx, "google", STAFF));
      for (let i = 0; i < REVIEW_PHONES_MAX; i++) await reviewPhone(code);
      await expect(reviewPhone(code)).rejects.toEqual(refusal("code_invalid"));
      // The other set still has all of its ten.
      expect((await reviewPhone(g.code)).name).toBe(`Effy phone ${REVIEW_PHONES_MAX + 1}`);
      await transact((tx) => removeReviewPhones(tx, "apple"));
      const next = await transact((tx) => setPhoneCode(tx, "apple", STAFF));
      expect(next.replaced).toBe(true);
      await expect(reviewPhone(code)).rejects.toEqual(refusal("code_invalid"));
      expect((await reviewPhone(next.code)).name).toBe("Effy phone 1");
    });

    it("a review phone offers only its own set's drivers; every other phone never offers a review driver", async () => {
      await transact((tx) => setAccessOn(tx, "apple", ahead(5), STAFF));
      await transact((tx) => setAccessOn(tx, "google", ahead(5), STAFF));
      const ap = (await reviewPhone((await transact((tx) => setPhoneCode(tx, "apple", STAFF))).code)).phoneId;
      const gp = (await reviewPhone((await transact((tx) => setPhoneCode(tx, "google", STAFF))).code)).phoneId;
      const real = await phone("Van 2");
      const a1 = await reviewDriver("apple-driver-1");
      const a2 = await reviewDriver("apple-driver-2");
      const g1 = await reviewDriver("google-driver-1");
      const person = await driver("Priya Sharma");
      // Everyone used every phone yesterday: each would be offered by "recent" use if nothing kept them apart.
      for (const ph of [ap, gp, real]) {
        for (const x of [a1, a2, g1, person]) {
          await pool.query(`INSERT INTO public.phone_session (phone_id, driver_id, method, started_at, ends_at, ended_at, end_reason)
                            VALUES ($1, $2, 'pin', now() - interval '1 day', now(), now(), 'end_shift')`, [ph, x.id]);
        }
      }
      expect((await roster(pool, onPhone(ap, "apple"))).people.map((p) => p.driverId).sort()).toEqual([a1.id, a2.id].sort());
      expect((await roster(pool, onPhone(gp, "google"))).people.map((p) => p.driverId)).toEqual([g1.id]);
      expect((await roster(pool, onPhone(real, null))).people.map((p) => p.driverId)).toEqual([person.id]);
      expect(await offeredDriver(pool, onPhone(ap, "apple"), g1.id)).toBeNull();
      expect(await offeredDriver(pool, onPhone(gp, "google"), a1.id)).toBeNull();
      expect(await offeredDriver(pool, onPhone(ap, "apple"), person.id)).toBeNull();
      expect(await offeredDriver(pool, onPhone(real, null), a1.id)).toBeNull();
      // Starting a shift: refused across every line, allowed on the right side.
      for (const [phoneId, driverId] of [[ap, g1.id], [gp, a1.id], [ap, person.id], [real, a1.id]] as const) {
        await expect(transact((tx) => startSession(tx, { phoneId, driverId, authTime: nowSeconds() }))).rejects.toEqual(refusal("driver_unavailable"));
      }
      expect((await transact((tx) => startSession(tx, { phoneId: ap, driverId: a2.id, authTime: nowSeconds() }))).needsPin).toBe("choose");
      expect((await transact((tx) => startSession(tx, { phoneId: gp, driverId: g1.id, authTime: nowSeconds() }))).needsPin).toBe("choose");
    });

    it("when a set's access ends, only that set's review phones are removed and whoever is on one is signed out", async () => {
      await transact((tx) => setAccessOn(tx, "apple", ahead(5), STAFF));
      await transact((tx) => setAccessOn(tx, "google", ahead(5), STAFF));
      const ap = (await reviewPhone((await transact((tx) => setPhoneCode(tx, "apple", STAFF))).code)).phoneId;
      const gp = (await reviewPhone((await transact((tx) => setPhoneCode(tx, "google", STAFF))).code)).phoneId;
      const real = await phone("Van 3");
      const a1 = await reviewDriver("apple-driver-1");
      await transact((tx) => startSession(tx, { phoneId: ap, driverId: a1.id, authTime: nowSeconds() }));
      const out = await transact((tx) => removeReviewPhones(tx, "apple"));
      expect(out.removed).toBe(1);
      expect(out.signedOut.map((x) => x.driverId)).toEqual([a1.id]);
      const rows = (await pool.query(`SELECT id::text AS id, removed_at IS NOT NULL AS removed, removed_reason FROM public.shared_phone ORDER BY name`)).rows;
      expect(rows).toEqual(expect.arrayContaining([
        { id: ap, removed: true, removed_reason: "retired" },
        { id: gp, removed: false, removed_reason: null },
        { id: real, removed: false, removed_reason: null },
      ]));
      expect((await transact((tx) => removeReviewPhones(tx, "apple"))).removed).toBe(0);
    });
  });
});
