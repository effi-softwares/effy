import { describe, expect, it } from "vitest";

import { edgeSources } from "../lib/edge-sources";

/**
 * 129 (research R7): review data - review orders, history, demo work, review accounts - is kept out of every real reader
 * by two predicates written once in `review/sql.ts`. Each reader below either imports them or says why it need not
 * (`review-exempt: <reason>`). `review.container.test.ts` proves the outcome through the reads themselves; this guard
 * keeps a reader from quietly losing its predicate. A NEW reader of orders as business, or of packages as work, joins
 * this list.
 */
const READERS = [
  // orders (back-office): lists, search, counts, reports, tools
  "orders/src/customers/repository.ts",
  "orders/src/orders/repository.ts",
  "orders/src/orders/assignments.ts",
  "orders/src/reports/money.ts",
  "orders/src/activity/points.ts",
  "orders/src/housekeeping/activity.ts",
  "orders/src/delivery-details/service.ts",
  // fleet: the planner, dispatch, hub, exceptions, reports, overview
  "fleet/src/planner/sql.ts",
  "fleet/src/dispatch/sql.ts",
  "fleet/src/dispatch/windows.ts",
  "fleet/src/exceptions/sql.ts",
  "fleet/src/exceptions/service.ts",
  "fleet/src/deliverydays/repository.ts",
  "fleet/src/sequence/sql.ts",
  "fleet/src/hub/repository.ts",
  "fleet/src/drivers/sql.ts",
  "fleet/src/drivers/repository.ts",
  "fleet/src/overview/service.ts",
  "fleet/src/reports/repository.ts",
  "fleet/src/reports/driver-hours.ts",
  // shop: Insights and Today read order items, which name real shops for a review order
  "shop/src/insights/rollup.ts",
  "shop/src/insights/reconcile.ts",
  "shop/src/today/board.ts",
  // admin: promotion statistics, message audiences, the shops register
  "admin/src/promotions/promotion-extras.ts",
  "admin/src/messages/service.ts",
  "admin/src/shops/repository.ts",
  "shared/src/notifications/messages/audience.ts",
  // the runs a shop is told about, points warnings, coverage
  "shared/src/delivery/shop-collection.ts",
  "shared/src/points/warnings.ts",
  "shared/src/delivery/quote.ts",
  "customer/src/addresses/model.ts",
  // 129 A: which drivers an Effy phone offers, and who may start a shift on one (amendment B: only the phone's own set)
  "shared/src/phones/roster.ts",
  "shared/src/phones/sessions.ts",
  // amendment B: which vans a driver may be issued (a set's own vans to its own drivers only)
  "fleet/src/holdings/service.ts",
] as const;

const USES_PREDICATE = /\b(realOrderSql|realPackageSql|realPackageIdSql|realCustomerSql|realDriverSql|notDemoWorkSql|isReviewCustomerSql|isReviewDriverSql|reviewSetOfDriverSql|reviewSetOfCustomerSql|isReviewCustomer|is_demo)\b/;
const EXEMPT = /review-exempt:\s*\S/;

const TABLES = "review_access|review_access_change|review_account|review_driver_code|review_phone_code|review_demo_set|review_upkeep_state";
const WRITE = new RegExp(`\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(public\\.)?(${TABLES})\\b`, "i");
const CHANGE_LOG_REWRITE = /\b(UPDATE|DELETE\s+FROM)\s+(public\.)?review_access_change\b/i;
/** `order.review` is fixed when the order row is created: nothing updates it. */
const REVIEW_UPDATE = /UPDATE\s+public\."order"[^`;]*\bSET\b[^`;]*\breview\s*=/i;
const LOGS = /\b(logger|log|console)\.(trace|debug|info|warn|error|log)\([^)]*\bcode\b/;

type File = { file: string; text: string };
const MODULE = "shared/src/review/";

describe("review data is kept out of every real reader (129)", () => {
  const files = edgeSources();
  const byFile = new Map(files.map((f) => [f.file, f.text]));

  it("every listed reader exists", () => {
    expect(READERS.filter((r) => !byFile.has(r))).toEqual([]);
  });

  it("every listed reader asks a review predicate, or says why it need not", () => {
    const missing = READERS.filter((r) => {
      const text = byFile.get(r) ?? "";
      return !USES_PREDICATE.test(text) && !EXEMPT.test(text);
    });
    expect(missing).toEqual([]);
  });

  it("the predicates are written only in review/sql.ts", () => {
    const written = files
      .filter((f) => /export function (realOrderSql|realPackageSql|realPackageIdSql|realCustomerSql|realDriverSql|notDemoWorkSql)\b/.test(f.text))
      .map((f) => f.file);
    expect(written).toEqual(["shared/src/review/sql.ts"]);
  });
});

describe("review state has one writer (129)", () => {
  const files = edgeSources();
  const outside = (fs: File[], re: RegExp, allowed: (f: string) => boolean) =>
    fs.filter((f) => re.test(f.text) && !allowed(f.file)).map((f) => f.file).sort();

  it("found the module (the guard must not pass vacuously)", () => {
    expect(files.filter((f) => f.file.startsWith(MODULE) && WRITE.test(f.text)).length).toBeGreaterThanOrEqual(1);
  });

  it("nothing else writes the review tables", () => {
    expect(outside(files, WRITE, (f) => f.startsWith(MODULE))).toEqual([]);
  });

  it("the change log is append-only", () => {
    expect(outside(files, CHANGE_LOG_REWRITE, () => false)).toEqual([]);
  });

  it("nothing updates an order's review mark", () => {
    expect(outside(files, REVIEW_UPDATE, () => false)).toEqual([]);
  });

  it("the grant is written only by grants.ts; the triggers only read it", () => {
    const grantUsers = outside(files, /\bgrantKey\(/, (f) => f.startsWith(MODULE) || f === "auth/src/otp/review.ts");
    expect(grantUsers).toEqual([]);
    const auth = files.find((f) => f.file === "auth/src/otp/review.ts")?.text ?? "";
    expect(auth).not.toMatch(/DeleteItem/);
    expect(auth).not.toMatch(/Item:\s*\{\s*\.\.\.grantKey/);
  });

  it("recorded code sign-ins are read only by fleet-review and written only by the auth trigger", () => {
    expect(outside(files, /\busePk\(/, (f) => f.startsWith(MODULE) || f === "auth/src/otp/review.ts" || f.startsWith("fleet/src/review/"))).toEqual([]);
  });

  it("nothing in the module or the trigger logs a code", () => {
    const logged = files.filter((f) => (f.file.startsWith(MODULE) || f.file === "auth/src/otp/review.ts") && LOGS.test(f.text));
    expect(logged.map((f) => f.file)).toEqual([]);
  });

  it("is proven by breaking it", () => {
    const broken: File[] = [
      { file: "orders/src/x.ts", text: "INSERT INTO public.review_account (slot) VALUES ($1)" },
      { file: "fleet/src/y.ts", text: "DELETE FROM public.review_access_change WHERE id = $1" },
      { file: "commerce/src/z.ts", text: "UPDATE public.\"order\" SET status = 'paid', review = NULL WHERE id = $1" },
    ];
    expect(outside(broken, WRITE, (f) => f.startsWith(MODULE))).toEqual(["fleet/src/y.ts", "orders/src/x.ts"]);
    expect(outside(broken, CHANGE_LOG_REWRITE, () => false)).toEqual(["fleet/src/y.ts"]);
    expect(outside(broken, REVIEW_UPDATE, () => false)).toEqual(["commerce/src/z.ts"]);
    expect(USES_PREDICATE.test("const where = `o.status = 'paid'`;")).toBe(false);
  });
});
