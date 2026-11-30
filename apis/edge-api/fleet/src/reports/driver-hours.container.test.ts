import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Pilot fix 27: duty hours per driver per day, split at Effy's midnight. */
const holder = vi.hoisted(() => ({ pool: null as Pool | null }));
vi.mock("@effy/edge-shared", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@effy/edge-shared");
  return { ...actual, query: (t: string, p?: unknown[]) => holder.pool!.query(t, p as never[]) };
});

import { migrationSql } from "@effy/edge-shared/testing";

import { driverHours, driverHoursCsv } from "./driver-hours";

const d = process.env.CONTAINER_TESTS === "1" ? describe : describe.skip;
let container: StartedPostgreSqlContainer;
let pool: Pool;

d("pilot fix 27 - driver hours", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    holder.pool = pool;
    await pool.query(migrationSql());
  }, 300_000);

  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  it("splits a session at midnight on Effy's clock, sums a day's sessions, and totals each driver", async () => {
    const sam = (await pool.query<{ id: string }>(`INSERT INTO public.driver (cognito_sub, name, work_email) VALUES ('dh-sam', 'Sam', 'sam@effyshopping.com') RETURNING id`)).rows[0]!.id;
    // Melbourne is UTC+11 in November: 18:00-02:00 local on the 28th/29th, then 09:00-12:30 and 13:00-14:00 on the 29th.
    await pool.query(
      `INSERT INTO public.driver_duty_session (driver_id, started_at, ended_at) VALUES
         ($1, '2026-11-28T07:00:00Z', '2026-11-28T15:00:00Z'),
         ($1, '2026-11-28T22:00:00Z', '2026-11-29T01:30:00Z'),
         ($1, '2026-11-29T02:00:00Z', '2026-11-29T03:00:00Z')`,
      [sam],
    );
    const r = await driverHours("2026-11-28", "2026-11-29");
    expect(r.days.map((x) => [x.day, x.minutes, x.sessions])).toEqual([["2026-11-28", 360, 1], ["2026-11-29", 120 + 210 + 60, 3]]);
    expect(r.drivers).toEqual([{ driverId: sam, driverName: "Sam", minutes: 750, days: 2 }]);
    expect(driverHoursCsv(r).split("\r\n")).toEqual([
      "Driver,Day,Hours,Minutes,Duty sessions",
      "Sam,2026-11-28,6.00,360,1",
      "Sam,2026-11-29,6.50,390,3",
      "Sam,Total 2026-11-28 to 2026-11-29,12.50,750,",
      "",
    ]);
  });

  it("refuses a period over three months or backwards", async () => {
    await expect(driverHours("2026-01-01", "2026-06-01")).rejects.toThrow(/three months/);
    await expect(driverHours("2026-02-01", "2026-01-01")).rejects.toThrow(/three months/);
  });
});
