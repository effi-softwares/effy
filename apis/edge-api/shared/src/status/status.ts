// Where a package is, in one of eight words (134), read from its own stored state - one writer per transition, one
// place to read. Pure: the repository reads the facts (`PACKAGE_STATUS_FACTS`). The driver name on `with_driver` comes
// with spec C's routes; until then it is null.

import { STATUS_WORD, type PackageStatus, type PackageStatusView } from "@effy/shared-types";

/** Everything recorded about one package that decides where it is. */
export interface PackageFacts {
  /** `shop_fulfillment.status`. */
  shopStatus: string;
  /** For a withdrawn package: `cant_supply`, or the actor of the order's cancellation refund. */
  cancelCause: string | null;
  /** The driver holding it (spec C). Staff only. */
  driverName?: string | null;
}

/** Why a withdrawn package's order was cancelled, in one line. */
const CANCEL_WORDS: Record<string, string> = {
  cant_supply: "Another part couldn't be supplied",
  customer: "Cancelled by the customer",
  back_office: "Cancelled by Effy",
  system: "Cancelled by Effy",
  shop: "Couldn't supply",
};

function view(status: PackageStatus, detail: string | null = null, driverName: string | null = null): PackageStatusView {
  return { status, word: STATUS_WORD[status], detail, driverName };
}

/** Where this package is, in one of eight words. An unknown stored state reads Preparing (never a wrong "Ready"). */
export function packageStatus(f: PackageFacts): PackageStatusView {
  switch (f.shopStatus) {
    case "ready_for_pickup":
      return view("ready");
    case "returned":
      return view("ready", "Back from a failed delivery");
    case "with_driver":
      return view("with_driver", null, f.driverName ?? null);
    case "delivered":
      return view("delivered");
    case "returning":
      return view("returning", "Coming back to the warehouse");
    case "could_not_deliver":
      return view("could_not_deliver");
    case "sent_by_courier":
      return view("sent_by_courier");
    case "cant_supply":
      return view("cancelled", "Couldn't supply");
    case "withdrawn":
      return view("cancelled", CANCEL_WORDS[f.cancelCause ?? "back_office"] ?? CANCEL_WORDS.back_office!);
    default:
      return view("preparing");
  }
}

/** The same, for a warehouse: never a driver's name. */
export function forShop(v: PackageStatusView): PackageStatusView {
  return { ...v, driverName: null };
}
