import { Link } from "@tanstack/react-router"

import { PROMOTION_GROUP_KEYS } from "@effy/shared-types"
import { Callout } from "@effy/web-kit/patterns"

/** 126 FR-023: the `home-hero` group stays (nothing is deleted), but no client reads it - the top of Home is Home hero now. */
export function HomeHeroNote({ groupKey }: { groupKey: string }) {
  if (groupKey !== PROMOTION_GROUP_KEYS.homeHero) return null
  return (
    <Callout tone="info" title="The top of Home is now set in Home hero">
      Neither the app nor the website shows this group any more.{" "}
      <Link to="/home-hero" className="link">
        Open Home hero
      </Link>
    </Callout>
  )
}
