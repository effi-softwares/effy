import { describe, expect, it, vi } from "vitest";

import { decodeOffered, encodeOffered, issueTicket, offerTicket, TICKET_SECONDS, ticketDigest } from "./ticket";

const env = { AWS_REGION: "ap-southeast-2", OTP_TABLE_NAME: "effy-dev-otp-issuance", AWS_ACCESS_KEY_ID: "A", AWS_SECRET_ACCESS_KEY: "B", AWS_SESSION_TOKEN: "C" };
const NOW = 1_796_025_600_000;
const who = { userPoolId: "ap-southeast-2_DRIVER", sub: "7c1d" };

/** A one-item table that answers the two calls as DynamoDB does. */
function table() {
  let item: Record<string, { S?: string; N?: string; BOOL?: boolean }> | null = null;
  const calls: { target: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  const doFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const headers = init!.headers as Record<string, string>;
    const body = JSON.parse(String(init!.body)) as Record<string, unknown>;
    calls.push({ target: headers["x-amz-target"]!, body, headers });
    if (headers["x-amz-target"]!.endsWith("PutItem")) {
      item = (body as { Item: typeof item }).Item;
      return new Response("{}", { status: 200 });
    }
    const now = Number((body as { ExpressionAttributeValues: Record<string, { N: string }> }).ExpressionAttributeValues[":now"]!.N);
    if (!item || item.offered!.BOOL || Number(item.expiresAt!.N) <= now) return new Response("{}", { status: 400 });
    item.offered = { BOOL: true };
    return new Response(JSON.stringify({ Attributes: item }), { status: 200 });
  });
  return { deps: (now = NOW) => ({ env, now: () => now, fetch: doFetch as unknown as typeof fetch }), calls, item: () => item };
}

describe("the PIN ticket (124 R1)", () => {
  it("stores only a digest, and lives for thirty seconds", async () => {
    const t = table();
    const ticket = await issueTicket(who, t.deps());
    expect(ticket.length).toBeGreaterThanOrEqual(43);
    expect(JSON.stringify(t.calls[0]!.body)).not.toContain(ticket);
    expect(t.item()!.digest!.S).toBe(ticketDigest(ticket));
    expect(t.item()!.expiresAt!.N).toBe(String(NOW / 1000 + TICKET_SECONDS));
    expect(t.calls[0]!.headers.authorization).toContain("/ap-southeast-2/dynamodb/aws4_request");
  });

  it("is offered once and never again - the next sign-in is an email code", async () => {
    const t = table();
    const ticket = await issueTicket(who, t.deps());
    expect((await offerTicket(who, t.deps()))?.digest).toBe(ticketDigest(ticket));
    expect(await offerTicket(who, t.deps())).toBeNull();
  });

  it("is not offered once it lapses, or when there is none", async () => {
    const t = table();
    expect(await offerTicket(who, t.deps())).toBeNull();
    await issueTicket(who, t.deps());
    expect(await offerTicket(who, t.deps(NOW + TICKET_SECONDS * 1000))).toBeNull();
  });

  it("a store that is away costs the PIN, never the email code", async () => {
    const down = { env, fetch: (async () => Promise.reject(new Error("down"))) as typeof fetch };
    expect(await offerTicket(who, down)).toBeNull();
    await expect(issueTicket(who, down)).rejects.toThrow();
    expect(await offerTicket(who, { env: {} })).toBeNull();
  });

  it("refuses to pretend a ticket was kept", async () => {
    await expect(issueTicket(who, { env, fetch: (async () => new Response("{}", { status: 400 })) as typeof fetch })).rejects.toThrow("400");
  });

  it("travels between the triggers, and a code's envelope is never mistaken for one", () => {
    const t = { digest: "a".repeat(64), expiresAt: 1_796_025_630 };
    expect(decodeOffered(encodeOffered(t))).toEqual(t);
    for (const raw of [undefined, "", `v1:1796025630:${"a".repeat(64)}`, "t1:abc:def", `t1:1796025630:${"g".repeat(64)}`]) expect(decodeOffered(raw)).toBeNull();
  });
});
