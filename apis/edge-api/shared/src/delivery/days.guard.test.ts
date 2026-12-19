import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 133 (R4, A-44): THE DAY RULE IS WRITTEN ONCE - `days.ts`. Nothing else compares a time with the cut-off, reads the
 * closed weekdays or closed dates to decide a day, or counts orders on a day (the load the limit is judged on). The
 * settings screen's repository reads and writes the values (it decides nothing) and shows each closed date's paid
 * orders, so it is named here.
 */
const here = dirname(fileURLToPath(import.meta.url));
const edgeRoot = resolve(here, "..", "..", "..");

const RULE_HOME = "shared/src/delivery/days.ts";
/** Reads and writes the settings for staff; decides no day. */
const SETTINGS_FORM = "admin/src/delivery/repository.ts";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) return [];
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    // Test fixtures (src/testing) write rows directly and ship in no service.
    return p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.includes("/src/testing/") ? [p] : [];
  });
}

const files = sourceFiles(edgeRoot).map((f) => ({ file: relative(edgeRoot, f), body: readFileSync(f, "utf8") }));

/** A `count(` whose statement filters or groups by `delivery_date`. */
function countsByDay(body: string): boolean {
  for (const m of body.matchAll(/count\(/gi)) {
    const around = body.slice(Math.max(0, m.index! - 300), m.index! + 400);
    if (/delivery_date\s*(=|BETWEEN|IN\b)|GROUP BY [a-z_.]*delivery_date/i.test(around)) return true;
  }
  return false;
}

describe("133 - the day rule lives in days.ts", () => {
  it("scanned the whole backend", () => {
    expect(files.length).toBeGreaterThan(400);
    expect(files.some((f) => f.file === RULE_HOME)).toBe(true);
  });

  it("only days.ts (and the settings form) reads the cut-off, the closed weekdays or the closed dates", () => {
    const offenders = files
      .filter(({ file }) => file !== RULE_HOME && file !== SETTINGS_FORM)
      .filter(({ body }) => /\bcutoff_time\b|\bclosed_weekdays\b|\bdelivery_closed_date\b/.test(body))
      .map(({ file }) => file);
    expect(offenders, "decide a day through days.ts (nextDeliveryDay / choosableDays / judgeDay)").toEqual([]);
  });

  it("only days.ts counts orders on a day (the settings form shows a closed date's paid orders)", () => {
    const offenders = files.filter(({ file, body }) => file !== RULE_HOME && file !== SETTINGS_FORM && countsByDay(body)).map(({ file }) => file);
    expect(offenders, "count a day's load through loadDayInputs / lockDeliveryDay").toEqual([]);
  });

  it("the guard's own patterns catch what they must", () => {
    expect(countsByDay("SELECT count(*) FROM public.\"order\" o WHERE o.delivery_date = $1")).toBe(true);
    expect(countsByDay("SELECT o.delivery_date, count(*) FROM o GROUP BY o.delivery_date")).toBe(true);
    expect(countsByDay("SELECT count(*) FROM public.cart")).toBe(false);
  });

  it("only one statement writes a paid order's day: changeDeliveryDay (the intent writes the pending order's)", () => {
    const writers = files
      .filter(({ body }) => /UPDATE public\."order"[\s\S]{0,200}SET[^;`]*\bdelivery_date\s*=/.test(body))
      .map(({ file }) => file)
      .sort();
    expect(writers).toEqual(["commerce/src/checkout/store.ts", "shared/src/delivery/day-change.ts"]);
  });
});
