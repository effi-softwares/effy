import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { InboxItemDTO, InboxPageDTO } from "@effy/shared-types"

const push = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
// Every kind records into one mock, so a test reads what was said whatever kind it was said as.
const toast = vi.hoisted(() => {
  const said = vi.fn()
  return Object.assign(said, { success: said, error: said, info: said, warning: said })
})
vi.mock("@effy/design-system/toast", () => ({ toast }))
vi.mock("@/lib/telemetry", () => ({ capture: vi.fn() }))

const { InboxView } = await import("./InboxView")

const item = (id: string, minutesAgo: number, extra: Partial<InboxItemDTO> = {}): InboxItemDTO => ({
  id, type: "order_paid", category: "orders", importance: "normal", title: `Order ${id}`, body: "We've received your order.",
  destination: { kind: "order", orderId: `o-${id}` }, createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  readAt: null, pinnedUntil: null, endsLabel: null, imageUrl: null, thread: null, orderNumber: null, ...extra,
})
const page = (over: Partial<InboxPageDTO> = {}): InboxPageDTO => ({
  pinned: [], items: [item("a", 5), item("b", 10)], nextCursor: null, categories: ["orders", "points"], unseenCount: 2, ...over,
})

let calls: Array<{ url: string; init?: RequestInit }>
beforeEach(() => {
  calls = []
  push.mockReset()
  toast.mockReset()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return { ok: true, status: 200, json: async () => ({}) }
  }))
})

describe("the customer's notifications on the website (110 US6)", () => {
  it("opening the page marks everything shown as seen, and offers only the categories they have", async () => {
    render(<InboxView initial={page({ items: Array.from({ length: 6 }, (_, i) => item(`n${i}`, i)) })} filter="all" />)
    await waitFor(() => expect(calls.some((c) => c.url === "/api/notifications/seen")).toBe(true))
    expect(screen.getByRole("link", { name: "Points" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Offers" })).toBeNull()
  })

  it("a click records the read and opens the order's page", async () => {
    render(<InboxView initial={page()} filter="all" />)
    await userEvent.click(screen.getByText("Order a"))
    expect(calls.some((c) => c.url === "/api/notifications/a/read")).toBe(true)
    expect(push).toHaveBeenCalledWith("/orders/o-a")
  })

  it("archive takes it off and Undo puts it back", async () => {
    render(<InboxView initial={page()} filter="all" />)
    await userEvent.click(screen.getByRole("button", { name: /Archive “Order a”/ }))
    expect(screen.queryByText("Order a")).toBeNull()
    const [, opts] = toast.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
    expect(opts.action.label).toBe("Undo")
    opts.action.onClick()
    expect(await screen.findByText("Order a")).toBeTruthy()
    const patches = calls.filter((c) => c.init?.method === "PATCH").map((c) => c.init?.body)
    expect(patches).toEqual([JSON.stringify({ archived: true }), JSON.stringify({ archived: false })])
  })

  it("an empty filter offers a way back, not the first-use message", () => {
    render(<InboxView initial={page({ items: [] })} filter="unread" />)
    expect(screen.getByText("Nothing here")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Show all" })).toBeTruthy()
  })

  it("a message from Effy opens its detail with its picture; Open goes where it leads (112)", async () => {
    const msg = item("m", 1, {
      type: "customer_message", category: "important", importance: "important", title: "Deliveries paused", body: "Effy's drivers are off the road until 2pm.",
      destination: { kind: "orders" }, imageUrl: "https://media.example.test/promotions/messages-1/a.webp",
    })
    render(<InboxView initial={page({ items: [msg] })} filter="all" />)
    await userEvent.click(screen.getByText("Deliveries paused"))
    expect(push).not.toHaveBeenCalled()
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveTextContent("Effy's drivers are off the road until 2pm.")
    expect(dialog.querySelector("img")?.getAttribute("src")).toBe(msg.imageUrl)
    expect(screen.queryByText(/Stop offers/)).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Open" }))
    expect(push).toHaveBeenCalledWith("/orders")
  })

  it("an offer opens its detail first, where it can be stopped, with Undo (111 US6)", async () => {
    const offer = item("deal", 2, { type: "order_paid", category: "offers", title: "A deal from Effy", destination: { kind: "sale" } })
    render(<InboxView initial={page({ items: [offer] })} filter="all" />)
    await userEvent.click(screen.getByText("A deal from Effy"))
    expect(push).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "See offer" })).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Stop offers like this" }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    const prefs = calls.filter((c) => c.url === "/api/notification-preferences")
    expect(JSON.parse(String(prefs[0]!.init!.body))).toMatchObject({ consent: { offers: false }, via: "inbox" })
    const [, opts] = toast.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }]
    expect(opts.action.label).toBe("Undo")
    opts.action.onClick()
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/notification-preferences")).toHaveLength(2))
  })

  describe("one row per order (123 US1)", () => {
    const thread = { thread: "order:1", orderNumber: "EFY-7K2M9P" }
    const items = [
      item("out", 5, { ...thread, title: "Out for delivery" }),
      item("pts", 20, { category: "points", title: "You've got Effy points", destination: { kind: "points" } }),
      item("packed", 60, { ...thread, title: "Your order is packed", readAt: new Date().toISOString() }),
      item("paid", 90, { ...thread, title: "Order confirmed" }),
    ]

    it("shows the newest with the order number, and unfolds the rest without opening the order", async () => {
      render(<InboxView initial={page({ items })} filter="all" />)
      expect(screen.getByText("Out for delivery")).toBeTruthy()
      expect(screen.getByText("Order EFY-7K2M9P")).toBeTruthy()
      expect(screen.queryByText("Order confirmed")).toBeNull()
      await userEvent.click(screen.getByRole("button", { name: "2 earlier updates" }))
      expect(screen.getByText("Order confirmed")).toBeTruthy()
      expect(push).not.toHaveBeenCalled()
    })

    it("archives the whole row, once, and Undo brings all of it back", async () => {
      render(<InboxView initial={page({ items })} filter="all" />)
      await userEvent.click(screen.getByRole("button", { name: /Archive “Out for delivery”/ }))
      expect(screen.queryByRole("button", { name: /earlier update/ })).toBeNull()
      const patches = calls.filter((c) => c.init?.method === "PATCH")
      expect(patches.map((c) => c.url)).toEqual(["/api/notifications/out"])
      const [, opts] = toast.mock.calls[0] as [string, { action: { onClick: () => void } }]
      opts.action.onClick()
      expect(await screen.findByRole("button", { name: "2 earlier updates" })).toBeTruthy()
    })

    it("opening it reads every update", async () => {
      render(<InboxView initial={page({ items: items.filter((i) => i.id !== "pts") })} filter="all" />)
      expect(screen.getByRole("button", { name: "Mark all read" })).toBeTruthy()
      await userEvent.click(screen.getByText("Out for delivery"))
      expect(screen.queryByRole("button", { name: "Mark all read" })).toBeNull()
    })
  })

  it("a short inbox has no tabs; a filtered one keeps them", () => {
    const { unmount } = render(<InboxView initial={page()} filter="all" />)
    expect(screen.queryByRole("link", { name: "All" })).toBeNull()
    unmount()
    render(<InboxView initial={page()} filter="unread" />)
    expect(screen.getByRole("link", { name: "All" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Notification settings" })).toBeTruthy()
  })
})
