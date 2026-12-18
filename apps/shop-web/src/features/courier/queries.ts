import { queryOptions } from "@tanstack/react-query"

import { getCourier } from "./repo"

export const COURIER_KEY = ["shop", "courier"] as const

export const courierQuery = queryOptions({ queryKey: COURIER_KEY, queryFn: getCourier })
