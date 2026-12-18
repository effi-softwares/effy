import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { COURIER_TRACKING_WORDS, ORDER_STAGE_TRACK, ORDER_STAGE_WORDS, orderStageStep, type OrderStage } from "./order-stage";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(resolve(here, "order-stage.fixtures.json"), "utf8")) as {
  track: string[];
  words: Record<string, { label: string; note: string }>;
  steps: Record<string, number>;
  courierTracking: { track: string; byEmail: string };
};

describe("the order's stage words (pilot fix 16)", () => {
  it("are the fixture's, word for word, with a step for each", () => {
    expect([...ORDER_STAGE_TRACK]).toEqual(fixture.track);
    expect(ORDER_STAGE_WORDS).toEqual(fixture.words);
    for (const [stage, step] of Object.entries(fixture.steps)) expect(orderStageStep(stage as OrderStage)).toBe(step);
    expect(COURIER_TRACKING_WORDS).toEqual(fixture.courierTracking);
  });

  it("never name a shop, a supplier or a package count", () => {
    const all = Object.values(ORDER_STAGE_WORDS).flatMap((w) => [w.label, w.note]).join(" ").toLowerCase();
    for (const banned of ["shop", "supplier", "package", "parcel", "hub", "part of"]) expect(all).not.toContain(banned);
  });
});

describe("the customer app's twin", () => {
  const kt = readFileSync(
    resolve(here, "../../../apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile/features/checkout/domain/OrderStageWords.kt"),
    "utf8",
  );

  it("says the same words for every stage", () => {
    for (const [stage, w] of Object.entries(fixture.words)) {
      const block = new RegExp(`"${stage}"\\s+to\\s+Words\\(\\s*"((?:[^"\\\\]|\\\\.)*)",\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*\\)`).exec(kt);
      expect(block, `${stage} is missing from OrderStageWords.kt`).not.toBeNull();
      expect([block![1], block![2]].map((x) => x!.replace(/\\'/g, "'"))).toEqual([w.label, w.note]);
    }
  });

  it("says the same courier tracking words (134)", () => {
    expect(kt).toContain(`const val TRACK_PARCEL = "${fixture.courierTracking.track}"`);
    expect(kt).toContain(`const val TRACKING_BY_EMAIL = "${fixture.courierTracking.byEmail}"`);
  });
});
