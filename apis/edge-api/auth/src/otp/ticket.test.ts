import { beforeEach, describe, expect, it, vi } from "vitest";

import { encodeOffered, ticketDigest } from "@effy/edge-shared/phone-ticket";

/** 124: a driver's PIN ticket in place of a code - the driver pool only, offered once, never an email. */
vi.mock("../otp/mailer.js", () => ({ sendCode: vi.fn(), resetMailerForTests: vi.fn() }));
vi.mock("../otp/issuance.js", () => ({ reserve: vi.fn(), resetIssuanceForTests: vi.fn() }));
vi.mock("../lib/secret.js", () => ({ hmacKey: vi.fn(async () => "test-key"), resetSecretForTests: vi.fn() }));
vi.mock("@effy/edge-shared/phone-ticket", async (original) => ({ ...(await original<object>()), offerTicket: vi.fn() }));

const DRIVER = "ap-southeast-2_DRIVER";
const CUSTOMER = "ap-southeast-2_CUSTOMER";
const SHOP = "ap-southeast-2_SHOP";
const TICKET = "a-ticket";
const exp = () => Math.floor(Date.now() / 1000) + 30;
const offered = () => ({ digest: ticketDigest(TICKET), expiresAt: exp() });

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  Object.assign(process.env, { DRIVER_USER_POOL_ID: DRIVER, CUSTOMER_USER_POOL_ID: CUSTOMER, SHOP_USER_POOL_ID: SHOP, MAIL_SENDER: "Effy <no-reply@dev.effyshopping.com>" });
  (await import("../lib/audience.js")).resetAudienceIndexForTests();
  vi.mocked((await import("../otp/issuance.js")).reserve).mockResolvedValue({ allowed: true, count: 1 });
});

const createEvent = (pool: string, session: unknown[] = [], extra: object = {}) =>
  ({
    version: "1", region: "r", userPoolId: pool, triggerSource: "t", userName: "uuid-1", callerContext: { awsSdkVersion: "3", clientId: "c" },
    request: { userAttributes: { email: "d@example.test", sub: "uuid-1" }, challengeName: "CUSTOM_CHALLENGE", session, ...extra },
    response: { publicChallengeParameters: {}, privateChallengeParameters: {}, challengeMetadata: "" },
  }) as never;
const create = async (e: never) => (await import("../functions/create-auth-challenge.js")).handler(e);
const verify = async (pool: string, priv: Record<string, string>, answer: string, extra: object = {}) =>
  (
    await (await import("../functions/verify-auth-challenge.js")).handler({
      version: "1", region: "r", userPoolId: pool, triggerSource: "t", userName: "uuid-1", callerContext: { awsSdkVersion: "3", clientId: "c" },
      request: { userAttributes: {}, privateChallengeParameters: priv, challengeAnswer: answer, ...extra }, response: { answerCorrect: false },
    } as never)
  ).response.answerCorrect;
const ticketPort = async () => vi.mocked((await import("@effy/edge-shared/phone-ticket")).offerTicket);
const sent = async () => vi.mocked((await import("../otp/mailer.js")).sendCode);

describe("createAuthChallenge with a PIN ticket", () => {
  it("offers it, sends no email, and spends nothing of the hourly code budget", async () => {
    (await ticketPort()).mockResolvedValue(offered());
    const out = await create(createEvent(DRIVER));
    expect(out.response.publicChallengeParameters).toEqual({ kind: "ticket" });
    expect(out.response.challengeMetadata).toMatch(/^t1:/);
    expect(await sent()).not.toHaveBeenCalled();
    expect((await import("../otp/issuance.js")).reserve).not.toHaveBeenCalled();
    expect(await ticketPort()).toHaveBeenCalledWith({ userPoolId: DRIVER, sub: "uuid-1" });
  });

  it("with none, is exactly the emailed code", async () => {
    (await ticketPort()).mockResolvedValue(null);
    const out = await create(createEvent(DRIVER));
    expect(out.response.publicChallengeParameters).not.toHaveProperty("kind");
    expect(out.response.challengeMetadata).toMatch(/^v1:/);
    expect(await sent()).toHaveBeenCalledTimes(1);
  });

  it("never looks for one in another pool (the shop's), or for an unknown user", async () => {
    await create(createEvent(SHOP));
    await create(createEvent(DRIVER, [], { userNotFound: true }));
    expect(await ticketPort()).not.toHaveBeenCalled();
    expect(await sent()).toHaveBeenCalledTimes(2);
  });

  it("keeps the ticket through a wrong answer: no second offer, no email", async () => {
    const meta = encodeOffered(offered());
    const out = await create(createEvent(DRIVER, [{ challengeName: "CUSTOM_CHALLENGE", challengeResult: false, challengeMetadata: meta }]));
    expect(out.response.challengeMetadata).toBe(meta);
    expect(await ticketPort()).not.toHaveBeenCalled();
    expect(await sent()).not.toHaveBeenCalled();
  });

  it("a code's retry stays a code: a ticket arriving meanwhile is not taken", async () => {
    (await ticketPort()).mockResolvedValue(null);
    const first = await create(createEvent(DRIVER));
    (await ticketPort()).mockClear();
    const retry = await create(createEvent(DRIVER, [{ challengeName: "CUSTOM_CHALLENGE", challengeResult: false, challengeMetadata: first.response.challengeMetadata }]));
    expect(retry.response.challengeMetadata).toBe(first.response.challengeMetadata);
    expect(await ticketPort()).not.toHaveBeenCalled();
  });
});

describe("verifyAuthChallenge with a PIN ticket", () => {
  const priv = () => ({ mode: "ticket", offered: encodeOffered(offered()) });
  it("takes the ticket and nothing else", async () => {
    expect(await verify(DRIVER, priv(), TICKET)).toBe(true);
    expect(await verify(DRIVER, priv(), "another")).toBe(false);
    expect(await verify(DRIVER, priv(), ticketDigest(TICKET))).toBe(false);
    expect(await verify(DRIVER, priv(), "")).toBe(false);
  });
  it("refuses it late, in another pool, for an unknown user, or with nothing offered", async () => {
    expect(await verify(DRIVER, { mode: "ticket", offered: encodeOffered({ digest: ticketDigest(TICKET), expiresAt: exp() - 200 }) }, TICKET)).toBe(false);
    expect(await verify(SHOP, priv(), TICKET)).toBe(false);
    expect(await verify(DRIVER, priv(), TICKET, { userNotFound: true })).toBe(false);
    expect(await verify(DRIVER, { mode: "ticket" }, TICKET)).toBe(false);
  });
  it("132 (v4.7.0): a native Apple sign-in's ticket opens the customer pool too", async () => {
    expect(await verify(CUSTOMER, priv(), TICKET)).toBe(true);
  });
  it("a six-digit code never opens a ticket challenge, nor a ticket a code challenge", async () => {
    expect(await verify(DRIVER, priv(), "123456")).toBe(false);
    expect(await verify(DRIVER, { digest: "a".repeat(64), issuedAt: String(Math.floor(Date.now() / 1000)) }, TICKET)).toBe(false);
  });
});
