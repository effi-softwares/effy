import { describe, expect, it } from "vitest"

import { normaliseFirstName } from "@effy/shared-types"

import { messageEmailVars, type MessageEmail } from "@effy/edge-shared/notifications"

const urls = { site: "https://dev.effyshopping.com", edge: "https://edge-api.dev.effyshopping.com" }
const email = (over: Partial<MessageEmail> = {}): MessageEmail => ({
  to: "sam@example.test", recipientSub: "sub-sam", messageId: "m-1", category: "offers",
  title: "Berries are back", body: normaliseFirstName("Hi {first name}, 10% off berries from Effy.\nUntil Sunday.", "there"),
  destination: { kind: "sale" }, imageUrl: null, ...over,
})

describe("a message by email (115)", () => {
  it("a marketing email carries the unsubscribe link and the one-click headers, and greets by name", () => {
    const built = messageEmailVars(email(), { givenName: "Sam", token: "T".repeat(43) }, urls)!
    expect(built.vars.paragraphs.map((p) => p.text)).toEqual(["Hi Sam, 10% off berries from Effy.", "Until Sunday."])
    expect(built.vars.preheader).toBe("Hi there, 10% off berries from Effy.")
    // Sent as `message-offer`: the same words, plus what they said yes to and the way out.
    expect(built.offer).toMatchObject({ ...built.vars, reason: "offers" })
    expect(built.offer!.unsubscribeUrl).toBe(`https://dev.effyshopping.com/email/unsubscribe?t=${"T".repeat(43)}&m=m-1`)
    expect(built.headers).toEqual([
      { name: "List-Unsubscribe", value: `<https://edge-api.dev.effyshopping.com/customer/v1/email-unsubscribe?t=${"T".repeat(43)}&m=m-1>` },
      { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
    ])
    expect(built.vars.buttonUrl.startsWith("https://dev.effyshopping.com/")).toBe(true)
  })

  it("a service email (important) has no unsubscribe and no headers", () => {
    const built = messageEmailVars(email({ category: "important" }), { givenName: null, token: null }, urls)!
    expect(built.offer).toBeUndefined()
    expect(built.headers).toEqual([])
    expect(built.vars.paragraphs[0]!.text).toBe("Hi there, 10% off berries from Effy.")
  })

  it("names the picture's email JPEG only when one is given (never a WebP)", () => {
    const jpeg = "https://media.dev.effyshopping.com/renditions/promotions/messages-1/p/email-wide.jpg"
    expect(messageEmailVars(email({ imageUrl: "https://media.dev.effyshopping.com/promotions/messages-1/p.webp" }), { givenName: null, token: "T".repeat(43) }, urls)!.vars.imageUrl).toBeUndefined()
    expect(messageEmailVars(email(), { givenName: null, token: "T".repeat(43) }, urls, jpeg)!.offer!.imageUrl).toBe(jpeg)
  })

  it("the preheader is the first line with words in it", () => {
    expect(messageEmailVars(email({ body: "\n\nBerries are in." }), { givenName: null, token: "T".repeat(43) }, urls)!.vars.preheader).toBe("Berries are in.")
  })

  it("refuses a marketing email with no token rather than send one without a way out", () => {
    expect(messageEmailVars(email(), { givenName: "Sam", token: null }, urls)).toBeNull()
  })
})
