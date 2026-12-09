import { beforeEach, describe, expect, it, vi } from "vitest";

import { encodeReviewOffer, reviewDigest } from "@effy/edge-shared/review-digest";

/**
 * 129: a store review driver's reusable code - the driver pool only, never an email, closed when review access is off,
 * and every correct answer recorded. The grant store is mocked at `reviewGate` / `recordUse`; the rest is real.
 */
vi.mock("../otp/mailer.js", () => ({ sendCode: vi.fn(), resetMailerForTests: vi.fn() }));
vi.mock("../otp/issuance.js", () => ({ reserve: vi.fn(), resetIssuanceForTests: vi.fn() }));
vi.mock("../lib/secret.js", () => ({ hmacKey: vi.fn(async () => "test-key"), resetSecretForTests: vi.fn() }));
vi.mock("@effy/edge-shared/phone-ticket", async (original) => ({ ...(await original<object>()), offerTicket: vi.fn(async () => null) }));
vi.mock("./review.js", async (original) => ({ ...(await original<object>()), reviewGate: vi.fn(), recordUse: vi.fn(async () => true) }));

const DRIVER = "ap-southeast-2_DRIVER";
const CUSTOMER = "ap-southeast-2_CUSTOMER";
const CODE = "482913";
const later = () => Math.floor(Date.now() / 1000) + 86_400;
const offer = () => ({ digest: reviewDigest(CODE, "test-key"), expiresAt: later() });

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  Object.assign(process.env, { DRIVER_USER_POOL_ID: DRIVER, CUSTOMER_USER_POOL_ID: CUSTOMER, MAIL_SENDER: "Effy <no-reply@dev.effyshopping.com>" });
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
      version: "1", region: "r", userPoolId: pool, triggerSource: "t", userName: "uuid-1", callerContext: { awsSdkVersion: "3", clientId: "app-client" },
      request: { userAttributes: { sub: "uuid-1" }, privateChallengeParameters: priv, challengeAnswer: answer, ...extra }, response: { answerCorrect: false },
    } as never)
  ).response.answerCorrect;
const gate = async () => vi.mocked((await import("./review.js")).reviewGate);
const used = async () => vi.mocked((await import("./review.js")).recordUse);
const sent = async () => vi.mocked((await import("../otp/mailer.js")).sendCode);

describe("createAuthChallenge for a store review driver (129)", () => {
  it("while open: offers the review code, sends no email, spends nothing of the code budget", async () => {
    (await gate()).mockResolvedValue({ kind: "open", offer: offer() });
    const out = await create(createEvent(DRIVER));
    expect(out.response.privateChallengeParameters).toMatchObject({ mode: "review" });
    expect(out.response.challengeMetadata).toMatch(/^r1:/);
    // The screen is the ordinary code screen.
    expect(out.response.publicChallengeParameters).toHaveProperty("maskedDestination");
    expect(out.response.publicChallengeParameters).not.toHaveProperty("kind");
    expect(await sent()).not.toHaveBeenCalled();
    expect((await import("../otp/issuance.js")).reserve).not.toHaveBeenCalled();
  });

  it("while closed (off, ended, no code, over the limits): no email, and nothing can match", async () => {
    for (const why of ["off", "limited"] as const) {
      (await gate()).mockResolvedValue({ kind: "closed", why });
      const out = await create(createEvent(DRIVER));
      expect(out.response.privateChallengeParameters).toEqual({ digest: "", issuedAt: "0" });
      expect(out.response.challengeMetadata).toBe("r0");
    }
    expect(await sent()).not.toHaveBeenCalled();
  });

  it("a retry keeps what the session decided: never a second count, never an email", async () => {
    const meta = encodeReviewOffer(offer());
    const open = await create(createEvent(DRIVER, [{ challengeName: "CUSTOM_CHALLENGE", challengeResult: false, challengeMetadata: meta }]));
    expect(open.response.challengeMetadata).toBe(meta);
    const closed = await create(createEvent(DRIVER, [{ challengeName: "CUSTOM_CHALLENGE", challengeResult: false, challengeMetadata: "r0" }]));
    expect(closed.response.challengeMetadata).toBe("r0");
    expect(await gate()).not.toHaveBeenCalled();
    expect(await sent()).not.toHaveBeenCalled();
  });

  it("an ordinary driver, another pool, or an unknown user: exactly the emailed code", async () => {
    (await gate()).mockResolvedValue({ kind: "none" });
    const driver = await create(createEvent(DRIVER));
    expect(driver.response.challengeMetadata).toMatch(/^v1:/);
    await create(createEvent(CUSTOMER));
    await create(createEvent(DRIVER, [], { userNotFound: true }));
    // Asked once: for the known driver only.
    expect(await gate()).toHaveBeenCalledTimes(1);
    expect(await sent()).toHaveBeenCalledTimes(3);
  });
});

describe("verifyAuthChallenge with a review code (129)", () => {
  const priv = () => ({ mode: "review", offered: encodeReviewOffer(offer()) });

  it("accepts the code and records the sign-in", async () => {
    expect(await verify(DRIVER, priv(), CODE)).toBe(true);
    expect(await used()).toHaveBeenCalledWith(DRIVER, "uuid-1", "app-client", expect.any(Number));
  });

  it("is reusable: the same code works in a later session", async () => {
    expect(await verify(DRIVER, priv(), CODE)).toBe(true);
    expect(await verify(DRIVER, priv(), ` ${CODE} `)).toBe(true);
  });

  it("refuses a wrong code, an ended grant, another pool and an unknown user - and records none", async () => {
    expect(await verify(DRIVER, priv(), "000000")).toBe(false);
    expect(await verify(DRIVER, { mode: "review", offered: encodeReviewOffer({ ...offer(), expiresAt: 1_000 }) }, CODE)).toBe(false);
    expect(await verify(CUSTOMER, priv(), CODE)).toBe(false);
    expect(await verify(DRIVER, priv(), CODE, { userNotFound: true })).toBe(false);
    expect(await used()).not.toHaveBeenCalled();
  });

  it("an emailed code's envelope is never a review offer", async () => {
    expect(await verify(DRIVER, { mode: "review", offered: "v1:1:" + "a".repeat(64) }, CODE)).toBe(false);
  });
});
