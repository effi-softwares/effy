import type { HomeHeroTarget } from "@effy/shared-types"

import { aisleHref } from "@/lib/categories"

/** 126: where a slide's button leads on the website - the same places the app opens. */
export function heroHref(target: HomeHeroTarget | null): string | null {
  if (!target) return null
  switch (target.kind) {
    case "search":
      return target.query ? `/search?q=${encodeURIComponent(target.query)}` : "/search"
    case "sale":
      return "/search?saleOnly=true"
    case "category":
      return aisleHref(target.categoryKey)
    case "product":
      return `/product/${target.productId}`
    case "promotion":
      return `/promotions/${target.promotionId}`
  }
}
