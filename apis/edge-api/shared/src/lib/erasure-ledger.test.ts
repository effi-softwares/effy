import { describe, expect, it, vi } from "vitest";

import { ledgerKey, parseLedgerEntry, writeErasureLedger } from "./erasure-ledger";

const entry = {
  customerId: "11111111-1111-4111-8111-111111111111",
  closureId: "22222222-2222-4222-8222-222222222222",
  eraseAfter: "2026-12-29T02:00:00.000Z",
};

describe("122: the erased-account list", () => {
  it("one object per closure, by the month it was due, with ids only", async () => {
    vi.stubEnv("ERASURE_LEDGER_BUCKET", "ledger");
    const send = vi.fn(async (_cmd: { input: Record<string, unknown> }) => ({}));
    await writeErasureLedger({ ...entry, email: "someone@example.com" } as never, { send } as never);
    const input = send.mock.calls[0]![0].input;
    expect(input.Bucket).toBe("ledger");
    expect(input.Key).toBe("2026/12/22222222-2222-4222-8222-222222222222.json");
    expect(JSON.parse(String(input.Body))).toEqual(entry);
  });

  it("refuses to run without its bucket", async () => {
    vi.stubEnv("ERASURE_LEDGER_BUCKET", "");
    await expect(writeErasureLedger(entry, { send: vi.fn() } as never)).rejects.toThrow("ERASURE_LEDGER_BUCKET");
  });

  it("reads back what it wrote and nothing else", () => {
    expect(parseLedgerEntry(JSON.stringify(entry))).toEqual(entry);
    expect(ledgerKey(entry)).toContain("2026/12/");
    for (const bad of ["", "{}", "not json", JSON.stringify({ ...entry, customerId: "x" }), JSON.stringify({ ...entry, eraseAfter: "soon" })]) {
      expect(parseLedgerEntry(bad)).toBeNull();
    }
  });
});
