import { announce, type AnnounceDeps } from "../live/announce";

/**
 * After the transaction that took stock COMMITS, tell each warehouse whose numbers moved and back-office (`stock`, the
 * kind only - nothing about the shopper). Never throws, like `announce`.
 */
export async function announceStockChange(shopIds: readonly string[], deps?: AnnounceDeps): Promise<void> {
  const unique = [...new Set(shopIds)];
  if (unique.length === 0) return;
  await announce([...unique.map((shopId) => ({ scope: "shop" as const, shopId, kind: "stock" as const })), { scope: "ops", kind: "stock" }], deps);
}
