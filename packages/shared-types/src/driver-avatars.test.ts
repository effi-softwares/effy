import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { DRIVER_AVATARS, isOfferedAvatar } from "./driver-avatars"

const apps = resolve(dirname(fileURLToPath(import.meta.url)), "../../../apps")
const app = resolve(apps, "driver-mobile/shared/src/commonMain")
const customerApp = resolve(apps, "customer-mobile/shared/src/commonMain")

describe("driver avatars (125)", () => {
  it("ids are unique and of the shape the column allows; every one is described in its own words", () => {
    expect(new Set(DRIVER_AVATARS.map((a) => a.id)).size).toBe(DRIVER_AVATARS.length)
    expect(new Set(DRIVER_AVATARS.map((a) => a.description)).size).toBe(DRIVER_AVATARS.length)
    for (const a of DRIVER_AVATARS) expect(a.id).toMatch(/^[a-z][0-9]{2}$/)
  })

  it("offers only what is on the list and not retired", () => {
    expect(isOfferedAvatar("m01")).toBe(true)
    for (const no of ["m99", "", null, undefined, 1, "M01", "m01 "]) expect(isOfferedAvatar(no)).toBe(false)
  })

  it("the app's list is the same, in the same order", () => {
    const kt = readFileSync(resolve(app, "kotlin/com/effyshopping/driver/mobile/features/avatar/domain/DriverAvatars.kt"), "utf8")
    const twin = [...kt.matchAll(/DriverAvatar\("([^"]+)", "([^"]+)"(, retired = true)?\)/g)].map((m) => ({ id: m[1], description: m[2], ...(m[3] ? { retired: true } : {}) }))
    expect(twin).toEqual(DRIVER_AVATARS)
  })

  it("the app carries both pictures of every one", () => {
    const missing = DRIVER_AVATARS.flatMap((a) => [`composeResources/files/avatars/${a.id}.webp`, `composeResources/drawable/avatar_${a.id}.webp`]).filter((f) => !existsSync(resolve(app, f)))
    expect(missing).toEqual([])
  })

  it("is one list for both apps: the customer app's is the same, in the same order", () => {
    const kt = readFileSync(resolve(customerApp, "kotlin/com/effyshopping/customer/mobile/features/avatar/domain/Avatars.kt"), "utf8")
    const list = kt.slice(kt.indexOf("val AVATARS"), kt.indexOf("val DEFAULT_AVATAR"))
    const twin = [...list.matchAll(/Avatar\("([^"]+)", "([^"]+)"(, retired = true)?\)/g)].map((m) => ({ id: m[1], description: m[2], ...(m[3] ? { retired: true } : {}) }))
    expect(twin).toEqual(DRIVER_AVATARS)
  })

  it("the customer app carries both pictures of every one", () => {
    const missing = DRIVER_AVATARS.flatMap((a) => [`composeResources/files/avatars/${a.id}.webp`, `composeResources/drawable/avatar_${a.id}.webp`]).filter((f) => !existsSync(resolve(customerApp, f)))
    expect(missing).toEqual([])
  })

  it("fills the crowd's grid exactly (9 across, an even number of rows), and both defaults are on the list", () => {
    expect(DRIVER_AVATARS.length % 18).toBe(0)
    expect(isOfferedAvatar("a14")).toBe(true) // the driver's default, the parcel box
    expect(isOfferedAvatar("u01")).toBe(true) // the customer's default, the shopping bag
  })
})
