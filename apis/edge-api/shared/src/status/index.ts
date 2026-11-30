// Where a package is, derived once and read by every service that shows it.

import type { PackageStatusView } from "@effy/shared-types";

import type { Queryable } from "../lib/db";
import { PACKAGE_STATUS_FACTS, type PackageStatusFactsRow } from "./sql";
import { forShop, packageStatus } from "./status";

export { forShop, packageStatus, type PackageFacts } from "./status";
export { factsOf } from "./facts";
export { customerStageOf, orderStageOf, orderStages } from "./customer-stage";
import { factsOf } from "./facts";
export { PACKAGE_STATUS_FACTS, type PackageStatusFactsRow } from "./sql";
export { reasonSeverity, reasonWords, type ReasonSeverity } from "./severity";


/** The status of each package, by id, in one query. `audience: "shop"` strips driver names. */
export async function packageStatuses(
  db: Queryable,
  packageIds: readonly string[],
  audience: "staff" | "shop" = "staff",
): Promise<Map<string, PackageStatusView>> {
  const out = new Map<string, PackageStatusView>();
  if (packageIds.length === 0) return out;
  const res = await db.query<PackageStatusFactsRow>(PACKAGE_STATUS_FACTS, [packageIds]);
  for (const row of res.rows) {
    // A held bag is staff's business; the shop's word is unchanged.
    const facts = factsOf(row);
    const v = packageStatus(audience === "shop" ? { ...facts, bagsHeld: 0 } : facts);
    out.set(row.package_id, audience === "shop" ? forShop(v) : v);
  }
  return out;
}
