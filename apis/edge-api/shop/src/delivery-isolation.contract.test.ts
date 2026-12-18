import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, resolve } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * The shop service exposes no delivery-configuration route (coverage, today's delivery, any fee or band):
 * those are back-office decisions. Proven on the shop's own deployment surface and handlers. A product's
 * `weight_grams` is not delivery config.
 */

const here = dirname(fileURLToPath(import.meta.url))
const serviceRoot = resolve(here, "..")
const yaml = readFileSync(resolve(serviceRoot, "serverless.yml"), "utf8")

// Path fragments a delivery-config route would contain. `weight` is deliberately absent — see above.
const FORBIDDEN_PATH_FRAGMENTS = [
  "/delivery/",
  "/rings",
  "/fee-plan",
  "/collection-run",
  "/sameday-exception",
  "/zones",
]

describe("shop service delivery-config isolation (047 SC-008/SC-009)", () => {
  it("declares no route that touches delivery zones, fees, rings, or same-day", () => {
    const paths = [...yaml.matchAll(/path:\s*(\S+)/g)].map((m) => m[1] ?? "")
    for (const p of paths) {
      for (const bad of FORBIDDEN_PATH_FRAGMENTS) {
        expect(p.includes(bad), `shop route ${p} exposes delivery config (${bad}) — must be back-office only`).toBe(false)
      }
    }
  })

  it("has no function handler that mutates a fee plan, ring, zone, or same-day exception", () => {
    const fnDir = resolve(serviceRoot, "src/functions")
    const files = readdirSync(fnDir)
    const offenders = files.filter((f) => /(fee-plan|ring|delivery-zone|sameday|collection-run)/.test(f))
    expect(offenders, `shop functions expose delivery config: ${offenders.join(", ")}`).toEqual([])
  })

  // A shop now hands parcels to couriers. It may say "handed over"; it may not configure
  // courier services, change how an order reaches the courier, or record the courier's progress.
  it("133/134 — a warehouse's only courier routes are send-by-hand: no consignment, collection or service", () => {
    const paths = [...yaml.matchAll(/path:\s*(\S+)/g)].map((m) => m[1] ?? "")
    expect(paths.filter((p) => /consignment|collection|courier-service|handover/.test(p))).toEqual([])
    expect(paths.filter((p) => /courier/.test(p)).sort()).toEqual(["/shop/v1/courier", "/shop/v1/fulfillments/{id}/courier-sent"])
  })
})

