import { describe, expect, it } from "vitest"

import type { PackageStatus } from "@effy/shared-types"

import {
  ageWords,
  briefOf,
  clockWords,
  comingUp,
  cutoffToday,
  problemsIn,
  stillToGo,
  tiersOf,
  type AttentionRow,
  type BriefInput,
  type DayPackages,
} from "./model"

const day = (over: Partial<Record<PackageStatus, number>> = {}): DayPackages => ({
  preparing: 0,
  ready: 0,
  with_driver: 0,
  delivered: 0,
  returning: 0,
  could_not_deliver: 0,
  sent_by_courier: 0,
  cancelled: 0,
  ...over,
})

describe("words for time", () => {
  it("says the clock the customer's way", () => {
    expect(clockWords(14)).toBe("2 pm")
    expect(clockWords(14.5)).toBe("2:30 pm")
    expect(clockWords(0)).toBe("12 am")
    expect(clockWords(12)).toBe("12 pm")
  })
  it("says an age in minutes, hours or days", () => {
    expect(ageWords(34)).toBe("34 min")
    expect(ageWords(72)).toBe("1 h 12 min")
    expect(ageWords(180)).toBe("3 h")
    expect(ageWords(60 * 49)).toBe("2 days")
  })
})

describe("the delivery day (133)", () => {
  const settings = { cutoffTime: "11:00", closedWeekdays: [7], closedDates: [{ day: "2026-12-25" }] }
  it("reads today's cut-off, or none on a closed weekday or a closed date", () => {
    expect(cutoffToday(settings, "2026-12-18")).toBe(11) // a Friday
    expect(cutoffToday(settings, "2026-12-20")).toBeNull() // a Sunday
    expect(cutoffToday(settings, "2026-12-25")).toBeNull()
  })
  it("counts what is still to deliver: neither delivered, sent by courier nor cancelled", () => {
    expect(stillToGo(day({ preparing: 2, with_driver: 1, delivered: 5, sent_by_courier: 2, cancelled: 1, returning: 1 }))).toBe(4)
  })
  it("counts a delivery that went wrong as a problem", () => {
    expect(problemsIn(day({ returning: 1, could_not_deliver: 2, with_driver: 3 }))).toBe(3)
  })
})

describe("briefOf", () => {
  const base: BriefInput = { onDuty: 2, today: day(), cutoffH: 11, nowH: 14, failed: [] }

  it("says nothing moves when packages are due and nobody is on duty after the cut-off", () => {
    const b = briefOf({ ...base, onDuty: 0, today: day({ ready: 3 }) })
    expect(b).toMatchObject({ tone: "bad", stopped: true, label: "Nothing is moving" })
    expect(b.lead.map((p) => p.text).join("")).toBe("Nobody is on duty, and 3 packages are due today.")
  })

  it("puts problems first", () => {
    const b = briefOf({ ...base, today: day({ could_not_deliver: 1, delivered: 4 }) })
    expect(b.tone).toBe("bad")
    expect(b.lead.map((p) => p.text).join("")).toBe("1 package for today has a problem.")
  })

  it("is quiet before the cut-off with nobody on duty", () => {
    const b = briefOf({ ...base, onDuty: 0, nowH: 8, today: day({ preparing: 2 }) })
    expect(b.tone).toBe("quiet")
    expect(b.rest.map((p) => p.text).join("")).toContain("orders close at 11 am")
  })

  it("is on track otherwise, and says so on a day Effy does not deliver", () => {
    expect(briefOf({ ...base, today: day({ delivered: 3, with_driver: 1 }) }).rest.map((p) => p.text).join("")).toBe(
      "3 of 4 packages for today delivered.",
    )
    expect(briefOf({ ...base, cutoffH: null }).rest[0]!.text).toBe("Effy does not deliver today.")
  })

  it("names the reads that failed, and never says all is well", () => {
    const b = briefOf({ ...base, failed: ["refunds"] })
    expect(b.tone).toBe("warn")
    expect(b.rest.at(-1)!.text).toContain("Refunds couldn’t be checked just now.")
  })
})

describe("comingUp", () => {
  it("shows the cut-off while it is ahead, and nothing after it or on a closed day", () => {
    expect(comingUp({ cutoffH: 11, booked: 4, nowH: 9 })).toEqual([
      { title: "Orders close for today", detail: "4 packages booked so far", at: 11 },
    ])
    expect(comingUp({ cutoffH: 11, booked: 4, nowH: 12 })).toEqual([])
    expect(comingUp({ cutoffH: null, booked: 0, nowH: 9 })).toEqual([])
  })
})

describe("tiersOf", () => {
  const row = (id: string, tier: AttentionRow["tier"], n: number | undefined, failed = false): AttentionRow => ({
    id,
    tier,
    n,
    failed,
    title: id,
    desc: "",
    age: null,
    old: false,
    items: [],
  })
  it("splits each tier into rows with something, all-clear rows and rows still reading", () => {
    const [stop, soon] = tiersOf([
      row("a", "stop", 2),
      row("b", "stop", 0),
      row("c", "stop", undefined),
      row("d", "soon", 0, true),
    ])
    expect(stop!.live.map((r) => r.id)).toEqual(["a"])
    expect(stop!.clear.map((r) => r.id)).toEqual(["b"])
    expect(stop!.loading.map((r) => r.id)).toEqual(["c"])
    // A failed read is never "all clear".
    expect(soon!.live.map((r) => r.id)).toEqual(["d"])
    expect(soon!.clear).toEqual([])
  })
})
