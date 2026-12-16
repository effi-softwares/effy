import { createHash, createSign, generateKeyPairSync } from "node:crypto"

import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@effy/edge-shared", () => ({ logger: { warn: vi.fn(), info: vi.fn() }, pooled: {}, getSecretString: vi.fn() }))
vi.mock("@effy/edge-shared/phone-ticket", () => ({ issueTicket: vi.fn() }))

const { forgetAppleKeys, verifyAppleIdentityToken, AppleTokenInvalid } = await import("./verify")
const { AppleSignInRefused, completeAppleSignIn } = await import("./service")

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }
const keysFetch = vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }))
const NOW = 1_800_000_000_000
const RAW = "a-raw-nonce-of-some-length"

function token(claims: Record<string, unknown>, kid = "k1"): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url")
  const unsigned = `${enc({ alg: "RS256", kid })}.${enc(claims)}`
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(privateKey).toString("base64url")}`
}
const good = (over: Record<string, unknown> = {}) => ({
  iss: "https://appleid.apple.com", aud: "com.effyshopping.customer.mobile", exp: NOW / 1000 + 600, sub: "001234.abcd",
  email: "mia@example.com", email_verified: "true", nonce: createHash("sha256").update(RAW).digest("hex"), ...over,
})
const verify = (t: string) => verifyAppleIdentityToken(t, { audience: "com.effyshopping.customer.mobile", rawNonce: RAW }, { fetch: keysFetch as never, now: () => NOW })

describe("132: Apple's identity token", () => {
  beforeEach(() => forgetAppleKeys())

  it("is accepted when Apple signed it for this app, unexpired, with our nonce", async () => {
    await expect(verify(token(good()))).resolves.toEqual({ sub: "001234.abcd", email: "mia@example.com", emailVerified: true, privateEmail: false })
  })

  it.each([
    ["another app", { aud: "com.someone.else" }],
    ["another issuer", { iss: "https://evil.example" }],
    ["expired", { exp: NOW / 1000 - 1 }],
    ["another nonce", { nonce: "0".repeat(64) }],
  ])("is refused for %s", async (_what, over) => {
    await expect(verify(token(good(over)))).rejects.toBeInstanceOf(AppleTokenInvalid)
  })

  it("is refused when the signature isn't Apple's", async () => {
    const t = token(good())
    await expect(verify(`${t.slice(0, -4)}AAAA`)).rejects.toBeInstanceOf(AppleTokenInvalid)
    await expect(verify(token(good(), "unknown"))).rejects.toBeInstanceOf(AppleTokenInvalid)
  })
})

describe("132: completing a native Apple sign-in", () => {
  const admin = {
    findNativeUserByEmail: vi.fn(async () => "existing-user"),
    createNativeUser: vi.fn(async () => "new-user"),
    linkProvider: vi.fn(async () => undefined),
    subOf: vi.fn(async () => "cognito-sub-1"),
  }
  const config = { clientId: "com.effyshopping.customer.mobile", teamId: "T", keyId: "K", privateKeyArn: "arn" }
  const deps = (identity: Record<string, unknown>) => ({
    admin, userPoolId: "pool", config,
    verify: vi.fn(async () => identity) as never,
    exchange: vi.fn(async () => null) as never,
    issue: vi.fn(async () => "the-ticket") as never,
  })
  const input = { identityToken: "t", authorizationCode: "c", rawNonce: RAW }

  beforeEach(() => vi.clearAllMocks())

  it("links Apple into the existing account with that verified email, and answers a ticket for it", async () => {
    const out = await completeAppleSignIn(input, deps({ sub: "001234.abcd", email: "Mia@Example.com", emailVerified: true, privateEmail: false }))
    expect(out).toEqual({ username: "existing-user", ticket: "the-ticket" })
    expect(admin.linkProvider).toHaveBeenCalledWith({ userPoolId: "pool", destinationUsername: "existing-user", providerName: "SignInWithApple", providerSub: "001234.abcd" })
    expect(admin.createNativeUser).not.toHaveBeenCalled()
  })

  it("an email Apple did not verify is refused: nothing linked or made", async () => {
    await expect(completeAppleSignIn(input, deps({ sub: "x", email: "mia@example.com", emailVerified: false, privateEmail: false })))
      .rejects.toMatchObject({ code: "apple_email_unverified" })
    expect(admin.linkProvider).not.toHaveBeenCalled()
  })

  it("is off until Apple is switched on", async () => {
    await expect(completeAppleSignIn(input, { ...deps({}), config: null })).rejects.toBeInstanceOf(AppleSignInRefused)
  })

  it("signing in with Apple again is not an error", async () => {
    admin.linkProvider.mockRejectedValueOnce(new Error("Merging is not currently supported, provider is already linked"))
    await expect(completeAppleSignIn(input, deps({ sub: "001234.abcd", email: "mia@example.com", emailVerified: true, privateEmail: false })))
      .resolves.toMatchObject({ ticket: "the-ticket" })
  })
})
