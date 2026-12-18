import type { LabelReadDTO, ReturnScanRequest, ReturnScanResultDTO, ShopReturnsDTO } from "@effy/shared-types"

import { api } from "@/lib/api"

/** Bags on their way back, and those returned in the last two weeks (134 B-12). */
export async function getReturns(): Promise<ShopReturnsDTO> {
  return api.get<ShopReturnsDTO>("/shop/v1/returns")
}

/** Scan returned bags in. The server judges each read; `outcome` is sent as `accepted` and overwritten. */
export async function scanReturns(reads: readonly Pick<LabelReadDTO, "raw" | "method">[]): Promise<ReturnScanResultDTO> {
  const body: ReturnScanRequest = {
    changeId: crypto.randomUUID(),
    reads: reads.map((r) => ({
      clientReadId: crypto.randomUUID(),
      raw: r.raw,
      method: r.method,
      outcome: "accepted",
      deviceAt: new Date().toISOString(),
    })),
  }
  return api.post<ReturnScanResultDTO>("/shop/v1/returns/scan", body)
}
