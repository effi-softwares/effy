import { queryOptions } from "@tanstack/react-query"

import { getBatch, getBuyList } from "./repo"

/** Every batch read sits under this key; live `orders` re-reads it (features/live/routes.ts). */
export const BATCH_KEY = ["shop", "batch"] as const

export const batchQuery = (date: string | undefined) =>
  queryOptions({ queryKey: [...BATCH_KEY, "day", date ?? "today"], queryFn: () => getBatch(date) })

export const buyListQuery = (date: string | undefined, toBuyOnly: boolean) =>
  queryOptions({
    queryKey: [...BATCH_KEY, "buy-list", date ?? "today", toBuyOnly],
    queryFn: () => getBuyList(date, toBuyOnly),
  })
