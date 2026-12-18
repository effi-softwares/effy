import { queryOptions } from "@tanstack/react-query"

import { getReturns } from "./repo"

export const RETURNS_KEY = ["shop", "returns"] as const

export const returnsQuery = queryOptions({ queryKey: RETURNS_KEY, queryFn: getReturns })
