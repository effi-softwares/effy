import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { AVATARS, CUSTOMER_DEFAULT_AVATAR, DRIVER_DEFAULT_AVATAR, isOfferedAvatar } from "./avatars"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")
const twin = resolve(root, "packages/mobile-kit/common/avatar/Avatars.kt")
const apps = {
  driver: { dir: resolve(root, "apps/driver-mobile/shared/src/commonMain"), defaults: "kotlin/com/effyshopping/driver/mobile/features/avatar/domain/DriverAvatars.kt", id: DRIVER_DEFAULT_AVATAR },
  customer: { dir: resolve(root, "apps/customer-mobile/shared/src/commonMain"), defaults: "kotlin/com/effyshopping/customer/mobile/features/avatar/domain/Avatars.kt", id: CUSTOMER_DEFAULT_AVATAR },
}

describe("avatars (125) - one list for both apps", () => {
  it("ids are unique and of the shape the columns allow; every one is described in its own words", () => {
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(AVATARS.length)
    expect(new Set(AVATARS.map((a) => a.description)).size).toBe(AVATARS.length)
    for (const a of AVATARS) expect(a.id).toMatch(/^[a-z][0-9]{2}$/)
  })

  it("fills the crowd's grid exactly: 9 across, an even number of rows", () => {
    expect(AVATARS.filter((a) => !a.retired).length % 18).toBe(0)
  })

  it("offers only what is on the list and not retired", () => {
    expect(isOfferedAvatar("m01")).toBe(true)
    for (const no of ["m99", "", null, undefined, 1, "M01", "m01 "]) expect(isOfferedAvatar(no)).toBe(false)
  })

  it("has one Kotlin twin, in mobile-kit, the same in the same order", () => {
    const kt = readFileSync(twin, "utf8")
    const list = kt.slice(kt.indexOf("val AVATARS"), kt.indexOf("fun knownAvatar"))
    const rows = [...list.matchAll(/Avatar\("([^"]+)", "([^"]+)"(, retired = true)?\)/g)].map((m) => ({ id: m[1], description: m[2], ...(m[3] ? { retired: true } : {}) }))
    expect(rows).toEqual(AVATARS)
  })

  for (const [name, app] of Object.entries(apps)) {
    it(`the ${name} app carries both pictures of every one`, () => {
      const missing = AVATARS.flatMap((a) => [`composeResources/files/avatars/${a.id}.webp`, `composeResources/drawable/avatar_${a.id}.webp`]).filter((f) => !existsSync(resolve(app.dir, f)))
      expect(missing).toEqual([])
    })

    it(`the ${name} app's default is ${app.id}, on the list and offered`, () => {
      expect(readFileSync(resolve(app.dir, app.defaults), "utf8")).toContain(`const val DEFAULT_AVATAR = "${app.id}"`)
      expect(isOfferedAvatar(app.id)).toBe(true)
    })
  }
})
