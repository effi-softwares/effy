import { PACKAGE_STATUSES, type PackageStatus, type ShopBatchDTO, type ShopBatchPackageDTO, type ShopBuyListDTO } from "@effy/shared-types"

export const zero = (): Record<PackageStatus, number> =>
  Object.fromEntries(PACKAGE_STATUSES.map((s) => [s, 0])) as Record<PackageStatus, number>

export function pkg(over: Partial<ShopBatchPackageDTO> = {}): ShopBatchPackageDTO {
  return {
    fulfillmentId: "f1",
    orderNumber: "EFY-1001",
    deliveredBy: "effy_driver",
    status: { status: "preparing", word: "Preparing", detail: null, driverName: null },
    bagCount: null,
    waitingForRest: false,
    change: null,
    ...over,
  }
}

export function batch(over: Partial<ShopBatchDTO> = {}): ShopBatchDTO {
  return {
    date: "2026-12-18",
    state: "fixed",
    cutoffAt: "2026-12-18T00:00:00.000Z",
    fixedAt: "2026-12-18T00:00:00.000Z",
    closed: null,
    counts: { total: 2, byStatus: { ...zero(), preparing: 1, ready: 1 }, effy: 1, courier: 1, waitingForRest: 1 },
    packages: [
      pkg(),
      pkg({
        fulfillmentId: "f2",
        orderNumber: "EFY-1002",
        deliveredBy: "courier",
        status: { status: "ready", word: "Ready", detail: null, driverName: null },
        bagCount: 2,
        waitingForRest: true,
        change: { kind: "added_after_cutoff" },
      }),
    ],
    ...over,
  }
}

export function buyList(over: Partial<ShopBuyListDTO> = {}): ShopBuyListDTO {
  return {
    date: "2026-12-18",
    state: "fixed",
    fixedAt: "2026-12-18T00:00:00.000Z",
    rows: [
      { variantId: "v1", productName: "Frozen peas", sizeLabel: "1 kg", sku: "PEA-1", storage: "frozen", quantity: 6, toBuy: 2, unknownLines: 0 },
      { variantId: "v2", productName: "Oat milk", sizeLabel: null, sku: null, storage: "chilled", quantity: 4, toBuy: 0, unknownLines: 1 },
      { variantId: "v3", productName: "Rice", sizeLabel: "5 kg", sku: "RICE-5", storage: "ambient", quantity: 3, toBuy: 0, unknownLines: 0 },
    ],
    ...over,
  }
}
