import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { generateKeyPairSync } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { transactorFor } from "@effy/edge-shared";
import { createCode, registerPhone, setPin, startSession, type VerifiedPhone } from "@effy/edge-shared/phones";
import { migrationSql } from "@effy/edge-shared/testing";

vi.mock("@effy/edge-shared/live", async (original) => ({ ...(await original<object>()), announce: vi.fn(async () => undefined) }));

import { writePin } from "./pin";
import { signInByPin, type PhoneServiceDeps, type Transact } from "./service";

/** 124: signing in by PIN, and choosing one, against the real schema. */
const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;

let container: StartedPostgreSqlContainer;
let pool: Pool;
let transact: Transact;
let phone: VerifiedPhone;
let driver: { id: string; subject: string; workEmail: string };
const PEPPER = async () => "a-test-pepper-that-is-long-enough-0123456789";
const now = () => Math.floor(Date.now() / 1000);

d("a driver's PIN (124, container)", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 6 });
    await pool.query(`DO $$ BEGIN CREATE ROLE effy_shopper; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    await pool.query(migrationSql());
    transact = transactorFor(pool) as Transact;
    await pool.query(`INSERT INTO admin.staff (cognito_sub, email, name) VALUES ('s1', 's1@example.test', 'Alex')`);
  }, 180_000);
  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });
  beforeEach(async () => {
    await pool.query(`TRUNCATE public.shared_phone, public.phone_registration_code, public.driver, public.phone_session, public.driver_pin,
                               public.phone_pin_grant, public.phone_pin_attempt, public.notification CASCADE`);
    const code = await transact((tx) => createCode(tx, { name: "P", actorSub: "s1" }));
    const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({ format: "der", type: "spki" }) as Buffer;
    const made = await transact((tx) => registerPhone(tx, { code: code.code, publicKey: key, platform: "android" }));
    phone = { id: made.phoneId, name: "P", reviewSet: null };
    const { rows } = await pool.query(`INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ('d1', 'Priya Sharma', 'priya@example.test') RETURNING id::text AS id`);
    driver = { id: rows[0].id as string, subject: "d1", workEmail: "priya@example.test" };
    // On this phone's list: they used it yesterday.
    await pool.query(
      `INSERT INTO public.phone_session (phone_id, driver_id, method, started_at, ends_at, ended_at, end_reason)
       VALUES ($1, $2, 'pin', now() - interval '1 day', now(), now(), 'end_shift')`, [phone.id, driver.id]);
  });

  const deps = (over: Partial<PhoneServiceDeps> = {}): PhoneServiceDeps & { issue: ReturnType<typeof vi.fn> } =>
    ({ transact, issue: vi.fn(async () => "ticket-1"), pepper: PEPPER, userPoolId: () => "pool", ...over }) as never;
  const pin = () => transact((tx) => setPin(tx, { driverId: driver.id, pin: "482913", actorSub: "d1" }, PEPPER));

  it("a right PIN gets a ticket for that person, and the session that follows is a PIN sign-in", async () => {
    await pin();
    const dp = deps();
    expect(await signInByPin(phone, { driverId: driver.id, pin: "482913" }, dp)).toEqual({ kind: "ok", body: { username: "priya@example.test", ticket: "ticket-1" } });
    expect(dp.issue).toHaveBeenCalledWith({ userPoolId: "pool", sub: "d1" });
    expect((await transact((tx) => startSession(tx, { phoneId: phone.id, driverId: driver.id, authTime: now() }))).method).toBe("pin");
  });

  it("a wrong PIN, no PIN, or a locked one gets no ticket", async () => {
    const dp = deps();
    expect((await signInByPin(phone, { driverId: driver.id, pin: "482913" }, dp)).kind).toBe("not_set");
    await pin();
    for (let i = 4; i >= 1; i--) expect(await signInByPin(phone, { driverId: driver.id, pin: "000001" }, dp)).toEqual({ kind: "wrong", triesLeft: i });
    expect((await signInByPin(phone, { driverId: driver.id, pin: "000001" }, dp)).kind).toBe("locked");
    expect((await signInByPin(phone, { driverId: driver.id, pin: "482913" }, dp)).kind).toBe("locked");
    expect(dp.issue).not.toHaveBeenCalled();
  });

  it("nobody who is not on the phone's list can be tried, and a suspended driver is not on it", async () => {
    await pin();
    const { rows } = await pool.query(`INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ('d2', 'Tom Reid', 'tom@example.test') RETURNING id::text AS id`);
    expect((await signInByPin(phone, { driverId: rows[0].id as string, pin: "482913" }, deps())).kind).toBe("unavailable");
    await pool.query(`UPDATE public.driver SET status = 'suspended' WHERE id = $1`, [driver.id]);
    expect((await signInByPin(phone, { driverId: driver.id, pin: "482913" }, deps())).kind).toBe("unavailable");
    expect((await pool.query(`SELECT 1 FROM public.phone_pin_attempt`)).rows).toHaveLength(0);
  });

  it("a ticket that could not be kept is a failed sign-in, never a pretended one", async () => {
    await pin();
    await expect(signInByPin(phone, { driverId: driver.id, pin: "482913" }, deps({ issue: async () => Promise.reject(new Error("down")) }))).rejects.toThrow("down");
  });

  const write = (input: { next: string; current?: string; authTime: number }) => transact((tx) => writePin(tx, driver, input, PEPPER));

  it("an email code may choose the first PIN, and a new one without the old; the driver is emailed each time", async () => {
    expect(await write({ next: "482913", authTime: now() })).toEqual({ kind: "done" });
    expect(await write({ next: "719482", authTime: now() })).toEqual({ kind: "done" });
    const rows = await pool.query(`SELECT type FROM public.notification ORDER BY created_at`);
    expect(rows.rows.map((r) => r.type)).toEqual(["driver_pin_set", "driver_pin_changed"]);
    expect((await pool.query(`SELECT channel FROM public.notification_delivery`)).rows.every((r) => r.channel === "email")).toBe(true);
  });

  it("a PIN sign-in, or an old one, needs the current PIN - even when the first PIN was never set", async () => {
    expect(await write({ next: "482913", authTime: now() - 3600 })).toEqual({ kind: "current_required" });
    await pin();
    await signInByPin(phone, { driverId: driver.id, pin: "482913" }, deps());
    expect(await write({ next: "719482", authTime: now() })).toEqual({ kind: "current_required" });
    expect(await write({ next: "719482", current: "000001", authTime: now() })).toEqual({ kind: "wrong", triesLeft: 4 });
    expect(await write({ next: "719482", current: "482913", authTime: now() })).toEqual({ kind: "done" });
  });

  it("an easy PIN is refused and nothing changes", async () => {
    expect(await write({ next: "111111", authTime: now() })).toEqual({ kind: "too_easy", problem: "repeated" });
    expect((await pool.query(`SELECT 1 FROM public.driver_pin WHERE pin_hash IS NOT NULL`)).rows).toHaveLength(0);
  });
});
