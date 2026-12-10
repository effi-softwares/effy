import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AdminDriverProfile, PhoneRecord, PhoneRow } from "@effy/shared-types"

import { onePage, renderList } from "@/test/renderList"

const repo = vi.hoisted(() => ({
  fetchPhonePage: vi.fn(),
  fetchPhoneViews: vi.fn(),
  getPhone: vi.fn(),
  fetchSessionPage: vi.fn(),
  activityPath: (id: string) => `/fleet/v1/phones/${id}/activity`,
  createCode: vi.fn(),
  getCode: vi.fn(),
  cancelCode: vi.fn(),
  renamePhone: vi.fn(),
  removePhone: vi.fn(),
  unlockPin: vi.fn(),
  clearPin: vi.fn(),
}))
const roles = vi.hoisted(() => ({ current: [] as string[] }))
vi.mock("./repo", () => repo)
vi.mock("@/features/auth/useSessionRoles", () => ({ useSessionRoles: () => roles.current }))
vi.mock("@/lib/telemetry", () => ({ track: vi.fn() }))
vi.mock("@/lib/api", () => ({ api: { get: vi.fn() } }))

const { PhonesListScreen } = await import("./PhonesListScreen")
const { PhoneRecordScreen } = await import("./PhoneRecordScreen")
const { DriverPinPanel } = await import("@/features/drivers/components/DriverPinPanel")

const now = Date.now()
const iso = (msAgo: number) => new Date(now - msAgo).toISOString()
const row = (over: Partial<PhoneRow> = {}): PhoneRow => ({
  id: "p1",
  name: "Van 3 phone",
  model: "Samsung Galaxy A35",
  platform: "android",
  appVersion: "2.4.0",
  signedIn: { driverId: "d1", name: "Priya Sharma", initials: "PS", since: iso(3_600_000), method: "pin" },
  lastSeenAt: iso(6 * 60_000),
  registeredAt: iso(9 * 86_400_000),
  registeredBy: "Alex Chen",
  removedAt: null,
  stale: false,
  review: false,
  ...over,
})
const record = (over: Partial<PhoneRecord> = {}): PhoneRecord => ({
  ...row(),
  osVersion: "Android 15",
  removedBy: null,
  removedReason: null,
  revision: 4,
  wrongPinsToday: 2,
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  roles.current = ["manager"]
  repo.fetchPhonePage.mockResolvedValue(onePage([row()]))
  repo.fetchPhoneViews.mockResolvedValue({ views: { registered: 1, removed: 0 } })
  repo.fetchSessionPage.mockReturnValue(async () =>
    onePage([
      {
        id: "s1",
        driver: { id: "d1", name: "Priya Sharma", initials: "PS" },
        startedAt: iso(3_600_000),
        endedAt: null,
        method: "pin",
        endReason: null,
      },
    ]),
  )
  repo.getPhone.mockResolvedValue(record())
  repo.cancelCode.mockResolvedValue(undefined)
})

describe("Fleet › Phones (124)", () => {
  it("says who is on each phone, how they signed in, and marks one not seen for a week", async () => {
    repo.fetchPhonePage.mockResolvedValue(
      onePage([
        row(),
        row({ id: "p2", name: "Hub spare 2", signedIn: null, lastSeenAt: iso(16 * 86_400_000), stale: true }),
      ]),
    )
    renderList(PhonesListScreen, "/phones")
    expect(await screen.findByText("Van 3 phone")).toBeInTheDocument()
    expect(screen.getByText(/· PIN$/)).toBeInTheDocument()
    expect(screen.getByText("No one")).toBeInTheDocument()
    expect(screen.getByText("16 days ago")).toBeInTheDocument()
    expect(screen.getByText(/Not seen for a week/)).toBeInTheDocument()
  })

  it("offers Add a phone to a manager and not to customer support", async () => {
    const { unmount } = renderList(PhonesListScreen, "/phones")
    expect(await screen.findByRole("button", { name: "Add a phone" })).toBeInTheDocument()
    unmount()
    roles.current = ["csa"]
    renderList(PhonesListScreen, "/phones")
    await screen.findByText("Van 3 phone")
    expect(screen.queryByRole("button", { name: "Add a phone" })).toBeNull()
  })
})

describe("adding a phone", () => {
  async function openCode() {
    repo.createCode.mockResolvedValue({
      codeId: "c1",
      code: "K7P4QX2MN",
      qr: "effy-phone:1:K7P4QX2MN",
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    })
    repo.getCode.mockResolvedValue({ state: "waiting", phoneId: null })
    const view = renderList(PhonesListScreen, "/phones")
    fireEvent.click(await screen.findByRole("button", { name: "Add a phone" }))
    fireEvent.change(await screen.findByLabelText("Phone name"), { target: { value: "Van 5 phone" } })
    fireEvent.click(screen.getByRole("button", { name: "Create code" }))
    await screen.findByText("K7P 4QX 2MN")
    return view
  }

  it("shows the code in groups and as a QR code, and waits", async () => {
    await openCode()
    expect(repo.createCode.mock.calls[0]![0]).toBe("Van 5 phone")
    expect(screen.getByRole("img", { name: /Registration code/ })).toBeInTheDocument()
    expect(screen.getByText("Waiting for the phone…")).toBeInTheDocument()
    expect(screen.getByText(/Expires in (10:00|9:5\d)/)).toBeInTheDocument()
  })

  it("cancels the code when it is closed unused - a code left open could be used by anyone who saw it", async () => {
    await openCode()
    fireEvent.click(screen.getByRole("button", { name: "Cancel this code" }))
    await waitFor(() => expect(repo.cancelCode).toHaveBeenCalledWith("c1"))
  })

  it("says in words that a name is taken", async () => {
    repo.createCode.mockRejectedValue({
      kind: "unknown",
      status: 409,
      title: "Conflict",
      type: "https://effyshopping.com/problems/phone-name-taken",
    })
    renderList(PhonesListScreen, "/phones")
    fireEvent.click(await screen.findByRole("button", { name: "Add a phone" }))
    fireEvent.change(await screen.findByLabelText("Phone name"), { target: { value: "Van 1" } })
    fireEvent.click(screen.getByRole("button", { name: "Create code" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Another phone already has that name.")
  })
})

describe("one phone", () => {
  const Screen = () => <PhoneRecordScreen phoneId="p1" />

  it("shows who is on it and every sign-in", async () => {
    renderList(Screen, "/phones/p1")
    expect(await screen.findByText("Signed in now")).toBeInTheDocument()
    expect(screen.getAllByText("Priya Sharma").length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText("Android 15", { exact: false })).toBeInTheDocument()
  })

  it("removing it names who will be signed out, when it last reached Effy, and sends the reason and version", async () => {
    repo.removePhone.mockResolvedValue(record({ removedAt: iso(0), removedReason: "retired" }))
    renderList(Screen, "/phones/p1")
    fireEvent.click(await screen.findByRole("button", { name: "Remove…" }))
    expect(
      await screen.findByText(/Priya Sharma is signed in on it and will be signed out of every phone/),
    ).toBeInTheDocument()
    expect(screen.getAllByText("6 min ago").length).toBeGreaterThanOrEqual(2)
    fireEvent.click(screen.getByLabelText("Broken or retired"))
    fireEvent.click(screen.getByRole("button", { name: "Remove phone" }))
    await waitFor(() => expect(repo.removePhone).toHaveBeenCalledWith("p1", "retired", 4))
  })

  it("a removed phone, or a person in customer support, has nothing to change", async () => {
    repo.getPhone.mockResolvedValue(
      record({ removedAt: iso(0), removedReason: "lost", removedBy: "Alex Chen", signedIn: null }),
    )
    const { unmount } = renderList(Screen, "/phones/p1")
    expect(await screen.findByText("Lost or stolen")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Remove…" })).toBeNull()
    unmount()
    roles.current = ["csa"]
    repo.getPhone.mockResolvedValue(record())
    renderList(Screen, "/phones/p1")
    await screen.findByText("Registered", { selector: "span, div" }).catch(() => undefined)
    await screen.findAllByText("Priya Sharma")
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull()
  })
})

describe("a driver's PIN", () => {
  const driver = (pin: AdminDriverProfile["pin"], over: Partial<AdminDriverProfile> = {}) =>
    ({ id: "d1", name: "Ana Kovac", pin, phoneSession: null, ...over }) as AdminDriverProfile
  const locked = {
    state: "locked",
    changedAt: iso(86_400_000),
    lockedAt: iso(60_000),
    lockedPhone: { id: "p1", name: "Van 1 phone" },
  } as const
  const show = (d: AdminDriverProfile, canManage = true) =>
    renderList(() => (
      <QueryClientProvider client={new QueryClient()}>
        <DriverPinPanel driver={d} canManage={canManage} />
      </QueryClientProvider>
    ))

  it("says it is locked, where, and unlocks it", async () => {
    repo.unlockPin.mockResolvedValue(undefined)
    show(driver(locked))
    expect(await screen.findByText(/After 5 wrong tries on Van 1 phone/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Unlock PIN" }))
    await waitFor(() => expect(repo.unlockPin).toHaveBeenCalledWith("d1"))
  })

  it("clears it only after asking", async () => {
    repo.clearPin.mockResolvedValue(undefined)
    show(driver({ ...locked, state: "set", lockedAt: null, lockedPhone: null }))
    expect(screen.queryByRole("button", { name: "Unlock PIN" })).toBeNull()
    fireEvent.click(await screen.findByRole("button", { name: "Clear PIN…" }))
    expect(repo.clearPin).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole("button", { name: "Clear PIN" }))
    await waitFor(() => expect(repo.clearPin).toHaveBeenCalledWith("d1"))
  })

  it("offers nothing when there is no PIN, or to customer support", async () => {
    const { unmount } = show(driver({ state: "none", changedAt: null, lockedAt: null, lockedPhone: null }))
    expect(await screen.findByText("Not set")).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
    unmount()
    show(driver(locked), false)
    await screen.findByText(/After 5 wrong tries/)
    expect(screen.queryByRole("button")).toBeNull()
  })
})
