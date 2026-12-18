import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { arrivesLine, countdownLine, courierSentence, DELIVERY_DAY_WORDS, formatDeliveryDay } from "./delivery-day";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(readFileSync(resolve(here, "delivery-day.fixtures.json"), "utf8")) as {
  arrives: { now: string; date: string; expect: string }[];
  countdown: { now: string; cutoffAt: string; expect: string | null }[];
  courier: { estimate: string; expect: string }[];
  day: { date: string; expect: string }[];
};

describe("133 — delivery-day words (pinned; the app's DeliveryDayWords.kt reads the same file)", () => {
  it.each(fixtures.arrives)("arrivesLine($date) at $now → $expect", ({ now, date, expect: want }) => {
    expect(arrivesLine(date, new Date(now))).toBe(want);
  });

  it.each(fixtures.countdown)("countdownLine($cutoffAt) at $now", ({ now, cutoffAt, expect: want }) => {
    expect(countdownLine(cutoffAt, new Date(now))).toBe(want);
  });

  it.each(fixtures.courier)("courierSentence($estimate)", ({ estimate, expect: want }) => {
    expect(courierSentence(estimate)).toBe(want);
  });

  it.each(fixtures.day)("formatDeliveryDay($date)", ({ date, expect: want }) => {
    expect(formatDeliveryDay(date)).toBe(want);
  });
});

const APP_FIXTURE = resolve(
  here,
  "../../../apps/customer-mobile/shared/src/commonTest/kotlin/com/effyshopping/customer/mobile/features/checkout/DeliveryDayFixture.kt",
);
const APP_WORDS = resolve(
  here,
  "../../../apps/customer-mobile/shared/src/commonMain/kotlin/com/effyshopping/customer/mobile/features/checkout/presentation/DeliveryDayWords.kt",
);

describe("the customer app is held to the same fixture and the same words", () => {
  it.runIf(existsSync(APP_FIXTURE))("the app's embedded fixture is this JSON, to the character", () => {
    const kt = readFileSync(APP_FIXTURE, "utf8");
    expect(JSON.parse(kt.slice(kt.indexOf('"""') + 3, kt.lastIndexOf('"""')))).toEqual(fixtures);
  });

  it.runIf(existsSync(APP_WORDS))("the app's words are these words", () => {
    const kt = readFileSync(APP_WORDS, "utf8");
    const value = (name: string) => new RegExp(`const val ${name}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(kt)?.[1];
    expect({
      today: value("TODAY"), tomorrow: value("TOMORROW"), on: value("ON"), countdown: value("COUNTDOWN"),
      chooseAnother: value("CHOOSE_ANOTHER"), courier: value("COURIER"), acceptCourier: value("ACCEPT_COURIER"),
      dayChanged: value("DAY_CHANGED"), dayFull: value("DAY_FULL"), noDeliveryDay: value("NO_DELIVERY_DAY"),
      changedTitle: value("CHANGED_TITLE"), changedBody: value("CHANGED_BODY"),
    }).toEqual(DELIVERY_DAY_WORDS);
  });
});
