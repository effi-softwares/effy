import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MARKETING_CONSENT, MARKETING_EMAIL_CONSENT } from "@effy/legal-content/consent"
import type { NotificationPreferencesDTO } from "@effy/shared-types"

// Every kind records into one mock, so a test reads what was said whatever kind it was said as.
const toast = vi.hoisted(() => {
  const said = vi.fn()
  return Object.assign(said, { success: said, error: said, info: said, warning: said })
})
vi.mock("@effy/design-system/toast", () => ({ toast }))
vi.mock("@/lib/telemetry", () => ({ capture: vi.fn() }))

const { NotificationSettingsForm } = await import("./NotificationSettingsForm")

const PREFS: NotificationPreferencesDTO = {
  categories: [
    { category: "orders", required: false, marketing: false, push: true, email: true, changeable: ["push", "email"] },
    { category: "points", required: false, marketing: false, push: true, email: true, changeable: ["push", "email"] },
    { category: "offers", required: false, marketing: true, push: true, email: false, changeable: ["push", "email"] },
    { category: "news", required: false, marketing: true, push: true, email: false, changeable: ["push", "email"] },
    { category: "important", required: true, marketing: false, push: true, email: true, changeable: [] },
    { category: "support", required: true, marketing: false, push: true, email: true, changeable: [] },
  ],
  consent: { offers: { granted: false, answeredAt: null }, news: { granted: false, answeredAt: null } },
  askForOffers: false,
  wordingVersion: MARKETING_CONSENT.version,
  emailWordingVersion: MARKETING_EMAIL_CONSENT.version,
}

let calls: Array<{ url: string; body: unknown }>
let respond: (body: unknown) => { ok: boolean; status: number; json: () => Promise<unknown> }
beforeEach(() => {
  calls = []
  toast.mockReset()
  respond = () => ({ ok: true, status: 200, json: async () => PREFS })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, body })
    return respond(body)
  }))
})

const yes = (over: Partial<NotificationPreferencesDTO["categories"][number]> = {}): NotificationPreferencesDTO => ({
  ...PREFS,
  categories: PREFS.categories.map((c) => (c.category === "offers" ? { ...c, ...over } : c)),
  consent: { ...PREFS.consent, offers: { granted: true, answeredAt: "2026-11-10T00:00:00Z" } },
})
const show = (prefs = PREFS) => render(<NotificationSettingsForm initial={prefs} email="sam@example.com" />)
const pick = async (row: RegExp, answer: string) => {
  await userEvent.click(screen.getByRole("button", { name: row }))
  await userEvent.click(await screen.findByRole("radio", { name: answer }))
}

describe("notification settings on the website (123 US2)", () => {
  it("says each kind's answer in words, with no switch anywhere", () => {
    show()
    expect(screen.getByRole("button", { name: /Order updates.*Phone and email/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /Offers.*Off/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /News.*Off/ })).toBeTruthy()
    expect(screen.getByText("Important, Support")).toBeTruthy()
    expect(screen.getByText("Always on")).toBeTruthy()
    expect(screen.getByText("Email goes to sam@example.com.")).toBeTruthy()
    expect(screen.queryByRole("switch")).toBeNull()
  })

  it("an answer sends only what differs", async () => {
    show()
    await pick(/Order updates/, "Email")
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]).toEqual({ url: "/api/notification-preferences", body: { changes: [{ category: "orders", channel: "push", enabled: false }] } })
  })

  it("Phone for offers is the yes, in Effy's current words; Off is the no", async () => {
    respond = () => ({ ok: true, status: 200, json: async () => yes() })
    show()
    await userEvent.click(screen.getByRole("button", { name: /Offers/ }))
    expect(await screen.findByText(MARKETING_CONSENT.footnote)).toBeTruthy()
    await userEvent.click(screen.getByRole("radio", { name: "Phone" }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.body).toEqual({ consent: { offers: true }, wordingVersion: MARKETING_CONSENT.version, via: "settings" })
    expect(await screen.findByRole("button", { name: /Offers.*Phone/ })).toBeTruthy()
    await pick(/Offers/, "Off")
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1]!.body).toEqual({ consent: { offers: false }, wordingVersion: MARKETING_CONSENT.version, via: "settings" })
  })

  it("email for offers shows Effy's email words first, and the yes sends both in one change", async () => {
    show()
    await pick(/Offers/, "Phone and email")
    expect(calls).toHaveLength(0)
    expect(screen.getByText(MARKETING_EMAIL_CONSENT.body)).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: MARKETING_EMAIL_CONSENT.yes }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.body).toEqual({
      changes: [{ category: "offers", channel: "email", enabled: true }],
      consent: { offers: true },
      wordingVersion: MARKETING_CONSENT.version,
      via: "settings",
      emailWordingVersion: MARKETING_EMAIL_CONSENT.version,
    })
  })

  it("Not now to email keeps the phone half, and changes nothing when only email was asked for", async () => {
    show()
    await pick(/Offers/, "Phone and email")
    await userEvent.click(screen.getByRole("button", { name: MARKETING_EMAIL_CONSENT.no }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]!.body).toEqual({ consent: { offers: true }, wordingVersion: MARKETING_CONSENT.version, via: "settings" })
    await pick(/News/, "Email")
    await userEvent.click(screen.getByRole("button", { name: MARKETING_EMAIL_CONSENT.no }))
    expect(calls).toHaveLength(1)
  })

  it("a refused change comes back, with a reason", async () => {
    respond = () => ({ ok: false, status: 502, json: async () => ({}) })
    show()
    await pick(/Order updates/, "Off")
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(screen.getByRole("button", { name: /Order updates.*Phone and email/ })).toBeTruthy()
  })
})
