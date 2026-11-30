import type { PackageStatusFactsRow } from "./sql";
import type { PackageFacts } from "./status";

export function factsOf(r: PackageStatusFactsRow): PackageFacts {
  return {
    shopStatus: r.shop_status,
    collectionState: r.collection_state,
    collectionDriver: r.collection_driver,
    checkedInAtHub: r.checked_in_at_hub === true,
    deliveryState: r.delivery_state,
    deliveryStopStatus: r.delivery_stop_status,
    deliveryDriver: r.delivery_driver,
    failedReason: r.failed_reason,
    handedToCarrier: r.handed_to_carrier === true,
    courierProblem: r.courier_problem ?? null,
    arrived: r.arrived === true,
    bagsHeld: Number(r.bags_held ?? 0),
  };
}
