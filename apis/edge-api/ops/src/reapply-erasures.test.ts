import { describe, expect, it, vi } from "vitest";

import { findBack, markDue, monthPrefixes, orphanLabels, readLedger, type Db } from "./reapply-erasures.core";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const entry = (customerId: string) => ({ customerId, closureId: customerId, eraseAfter: "2026-12-29T02:00:00.000Z" });
const dbAnswering = (answers: { rows?: unknown[]; rowCount?: number }[]) => {
  const calls: [string, unknown[]][] = [];
  const db: Db = {
    query: (async (sql: string, args: unknown[] = []) => {
      calls.push([sql, args]);
      const a = /^(BEGIN|COMMIT|ROLLBACK)/.test(sql) ? {} : (answers.shift() ?? {});
      return { rows: a.rows ?? [], rowCount: a.rowCount ?? a.rows?.length ?? 1 };
    }) as Db["query"],
  };
  return { db, calls };
};

describe("122: erasing again after a restored backup", () => {
  it("reads every month since the backup, across a year end", () => {
    expect(monthPrefixes(new Date("2026-11-30T00:00:00Z"), new Date("2027-01-02T00:00:00Z"))).toEqual(["2026/11/", "2026/12/", "2027/01/"]);
  });

  it("stops on anything in the list it can't read", async () => {
    const ports = { listKeys: async (p: string) => (p === "2026/12/" ? ["2026/12/x.json"] : []), readObject: async () => "{}", log: vi.fn() };
    await expect(readLedger(ports, new Date("2026-12-01"), new Date("2026-12-02"))).rejects.toThrow("2026/12/x.json");
    const ok = { ...ports, readObject: async () => JSON.stringify(entry(A)) };
    expect(await readLedger(ok, new Date("2026-12-01"), new Date("2026-12-02"))).toEqual([entry(A)]);
  });

  it("finds who is back, once each", async () => {
    const { db, calls } = dbAnswering([{ rows: [{ id: A }] }]);
    expect(await findBack(db, [entry(A), entry(A), entry(B)])).toEqual({ back: [A], fine: 1 });
    expect(calls[0]![1]).toEqual([[A, B]]);
  });

  it("marks a live request due, or makes one, always with the last email already sent", async () => {
    const { db, calls } = dbAnswering([{ rowCount: 1 }, { rowCount: 1 }, { rowCount: 1 }, { rowCount: 0 }, { rowCount: 1 }]);
    await markDue(db, [A, B]);
    const sql = calls.map(([s]) => s);
    expect(sql[0]).toBe("BEGIN");
    expect(sql.at(-1)).toBe("COMMIT");
    expect(sql.filter((s) => s.includes("INSERT INTO public.customer_closure_request"))).toHaveLength(1);
    for (const s of sql.filter((x) => x.includes("customer_closure_request"))) expect(s).toContain("completion_email_at");
  });

  it("all or nothing", async () => {
    const calls: string[] = [];
    const db: Db = { query: (async (s: string) => { calls.push(s); if (s.includes("customer_closure_request")) throw new Error("db"); return { rows: [], rowCount: 1 }; }) as Db["query"] };
    await expect(markDue(db, [A])).rejects.toThrow("db");
    expect(calls.at(-1)).toBe("ROLLBACK");
  });

  it("a label something still points at is never an orphan", async () => {
    const { db } = dbAnswering([{ rows: [{ label_key: "courier-label/a" }] }]);
    expect(await orphanLabels(db, ["courier-label/a", "courier-label/b"])).toEqual(["courier-label/b"]);
  });
});
