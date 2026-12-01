import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Every state-changing route must call `assertRoundOpen` (listed with the function that does) or be
 * listed exempt with a reason; anything else fails by name. The app's disabled controls are a courtesy.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

/** Route → the function that must call the gate, and the file it lives in. */
const GATED: Record<string, { file: string; fn: string }> = {
  "POST /driver/v1/collection/runs/{runId}/stops/{stopId}/collect": { file: "src/work/complete.ts", fn: "collectStop" },
  "POST /driver/v1/hub/checkin": { file: "src/work/complete.ts", fn: "hubCheckin" },
  "POST /driver/v1/delivery/drops/{dropId}/status": { file: "src/work/delivery.ts", fn: "setDropStatus" },
  "POST /driver/v1/delivery/drops/{dropId}/proof/presign": { file: "src/proof/service.ts", fn: "presignProof" },
  "POST /driver/v1/delivery/drops/{dropId}/proof": { file: "src/proof/repository.ts", fn: "recordProof" },
  "POST /driver/v1/delivery/drops/{dropId}/fail": { file: "src/proof/repository.ts", fn: "recordFailure" },
  "POST /driver/v1/delivery/runs/{runId}/return": { file: "src/work/return.ts", fn: "returnParcels" },
  "POST /driver/v1/delivery/runs/{runId}/load": { file: "src/work/load.ts", fn: "loadRun" },
};

/** State-changing routes that do not progress a round — each with the reason it is exempt. */
const EXEMPT: Record<string, string> = {
  "POST /driver/v1/duty": "going on or off duty is not work on a round",
  "POST /driver/v1/vehicle-check": "a check of the vehicle, made before any round (093)",
  "POST /driver/v1/devices": "registers a push token",
  "DELETE /driver/v1/devices/{token}": "removes a push token",
  "POST /driver/v1/notifications/{id}/read": "records that the driver opened their own notification (109); changes no round",
  "POST /driver/v1/notifications/test": "a test push to the driver's own phones (123); changes no round",
  "POST /driver/v1/notifications/seen": "the driver's own inbox, opened (110); changes no round",
  "POST /driver/v1/notifications/read-all": "the driver's own inbox, all read (110); changes no round",
  "PATCH /driver/v1/notifications/{id}": "archives or restores one of the driver's own notifications (110); changes no round",
  "POST /driver/v1/phone/register": "sets a phone up as an Effy phone (124); changes no round",
  "POST /driver/v1/phone/sign-in": "a driver's PIN (124); changes no round",
  "POST /driver/v1/phone/session": "a driver signed in on an Effy phone (124); changes no round",
  "POST /driver/v1/phone/session/end": "a driver handed an Effy phone over (124); changes no round",
  "PUT /driver/v1/avatar": "the driver's own picture (125); changes no round",
  "PUT /driver/v1/pin": "the driver's own PIN (124); changes no round",
  "POST /driver/v1/pin/check": "the driver's own PIN (124); changes no round",
};

/** Every `METHOD path` the service declares, read from serverless.yml. */
function declaredRoutes(): string[] {
  const yml = read("serverless.yml");
  const routes: string[] = [];
  const re = /method:\s*([A-Z]+)\s*\n\s*path:\s*(\S+)/g;
  for (let m = re.exec(yml); m !== null; m = re.exec(yml)) routes.push(`${m[1]} ${m[2]}`);
  return routes;
}

/** The source of one exported function: from its declaration to the next top-level export. */
function bodyOf(file: string, fn: string): string {
  const src = read(file);
  const start = src.indexOf(`export async function ${fn}(`);
  if (start === -1) return "";
  const next = src.indexOf("\nexport ", start + 1);
  // Comments are stripped so a sentence about the gate cannot stand in for a call to it.
  return src
    .slice(start, next === -1 ? undefined : next)
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
}

describe("every route that progresses a round checks that it has opened (072)", () => {
  const routes = declaredRoutes();
  const changing = routes.filter((r) => !r.startsWith("GET "));

  it("finds the service's routes", () => {
    expect(routes.length).toBeGreaterThan(15);
    expect(changing.length).toBeGreaterThanOrEqual(Object.keys(GATED).length);
  });

  it("accounts for every state-changing route — gated, or exempt with a reason", () => {
    const unaccounted = changing.filter((r) => !(r in GATED) && !(r in EXEMPT));
    expect(unaccounted, "a new state-changing route: gate it, or exempt it here and say why").toEqual([]);
  });

  it("lists no route that the service does not declare", () => {
    const stale = [...Object.keys(GATED), ...Object.keys(EXEMPT)].filter((r) => !routes.includes(r));
    expect(stale).toEqual([]);
  });

  for (const [route, { file, fn }] of Object.entries(GATED)) {
    it(`${route} — ${fn} calls the gate`, () => {
      const body = bodyOf(file, fn);
      expect(body, `${fn} was not found in ${file}`).not.toBe("");
      expect(body, `${fn} must call assertRoundOpen or assertStopRoundOpen`).toMatch(
        /await\s+assert(Stop)?RoundOpen\(/,
      );
    });
  }
});
