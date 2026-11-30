import { ApiClient } from "@effy/api-client"
import { getAccessToken } from "@effy/web-kit"

import { config } from "./env"

/** 124 (constitution v4.1.0): the catalogue and back-office stock routes are on the catalogue gateway. */
export const CATALOGUE_PREFIXES = ["/catalog/", "/inventory/v1/admin/"] as const

export const api = new ApiClient({
  baseUrl: config.apiBaseUrl(),
  routes: CATALOGUE_PREFIXES.map((prefix) => ({ prefix, baseUrl: config.catalogueApiUrl() })),
  getToken: () => getAccessToken(),
})
