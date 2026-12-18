import type { PackageStatusFactsRow } from "./sql";
import type { PackageFacts } from "./status";

export function factsOf(r: PackageStatusFactsRow): PackageFacts {
  return { shopStatus: r.shop_status, cancelCause: r.cancel_cause };
}
