import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import * as words from "./account-deletion";
import { daysLeftSpoken, daysLeftWords, deletionDate, deletionTimeline } from "./account-deletion";

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = resolve(here, "account-deletion.fixtures.json");
const KOTLIN_COPY = resolve(
  here,
  "../../../apps/customer-mobile/shared/src/commonTest/kotlin/com/effyshopping/customer/mobile/features/account/DeletionFixture.kt",
);

const raw = readFileSync(SOURCE, "utf8");
const fixtures = JSON.parse(raw) as {
  dates: { date: string; reference: string; words: string }[];
  timelines: { name: string; stage: "review" | "closed"; closesOn: string; eraseOn: string; steps: { state: string; when: string }[] }[];
  words: { days: number; words: string; spoken: string }[];
  reviewText: [string, string][];
  closedText: [string, string][];
};

describe("account deletion - the words (122 FR-016)", () => {
  it.each(fixtures.dates)("$date against $reference", (c) => {
    expect(deletionDate(c.date, c.reference)).toBe(c.words);
  });

  it.each(fixtures.timelines)("timeline: $name", (c) => {
    const steps = deletionTimeline(c.stage, c.closesOn, c.eraseOn);
    expect(steps.map(({ state, when }) => ({ state, when }))).toEqual(c.steps);
    expect(steps.map((s) => [s.title, s.detail])).toEqual(c.stage === "review" ? fixtures.reviewText : fixtures.closedText);
  });

  it.each(fixtures.words)("$days days left", (c) => {
    expect(daysLeftWords(c.days)).toBe(c.words);
    expect(daysLeftSpoken(c.days)).toBe(c.spoken);
  });

  it("never offers anything but deleting (both stores reject a deactivation)", () => {
    const all = JSON.stringify([words.ERASED_ITEMS, words.KEPT_ITEMS, words.PUBLIC_DELETION_TIMELINE, words.DELETION_STEPS, words.DELETION_HELP_ANSWER, words.DELETION_ORDER_RULE]).toLowerCase();
    for (const w of ["deactivat", "disable", "freez", "pause"]) expect(all, w).not.toContain(w);
  });

  it("says 30 days and 6 months, as the system does", () => {
    expect(words.DELETION_GRACE_DAYS).toBe(30);
    expect(words.DELIVERY_PHOTO_DAYS).toBe(180);
    expect(words.DELETION_HELP_ANSWER).toContain("30 days");
  });
});

describe("account deletion - the Kotlin copy of the fixtures", () => {
  it("is the fixtures file", () => {
    expect(existsSync(KOTLIN_COPY), KOTLIN_COPY).toBe(true);
    const embedded = /"""\n([\s\S]*?)\n"""/.exec(readFileSync(KOTLIN_COPY, "utf8"))?.[1];
    expect(embedded, "no triple-quoted copy found").toBeDefined();
    expect(JSON.parse(embedded!)).toEqual(JSON.parse(raw));
  });
});
