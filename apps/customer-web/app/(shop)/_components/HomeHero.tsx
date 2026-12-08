import Link from "next/link"

import { ArrowRight } from "lucide-react"

import type { HomeHeroSlideDTO } from "@effy/shared-types"
import { HomeHeroGlyph } from "@effy/web-kit/category-icon"
import { HomeHeroPosterSkeleton } from "@effy/web-kit/home-hero"

import { btnClass } from "@/components/storefront/actions"
import { PromoBanner, SIDE_THEMES, type PromoTheme } from "@/components/storefront/PromoBanner"
import { Loading } from "@/components/ui/skeletons"
import { cn } from "@/lib/utils"

import type { Banner, PlacedBanner } from "../promotion-groups"

import { CopyCodeButton } from "./CopyCodeButton"
import { HeaderSearchFallback } from "./HeaderSearch"
import { heroHref } from "./hero-href"
import { HomeHeroCarousel } from "./HomeHeroCarousel"
import { offerHref } from "./OffersPanels"
import { isDesigned } from "./skin-designed"
import { SkinnedPromotion } from "./SkinnedPromotion"

/**
 * 126 Home hero: the top of Home. The slides staff write in back-office › Home hero, drawn as the poster the app draws
 * (`@effy/web-kit/home-hero`) and turning; beside them up to two `home-side` promotion cards. Promotions no longer fill the
 * top of Home. With no slide showing, a plain Effy-blue band with the search - the site header already carries the logo,
 * the address and the bell. Not in the static shell (the home answer is kept a minute at most), so it streams.
 */
export function HomeHero({ slides, side }: { slides: HomeHeroSlideDTO[]; side: PlacedBanner[] }) {
  if (slides.length === 0) return <PlainBand />

  const tiles = side.slice(0, 2)
  return (
    <section aria-roledescription="carousel" aria-label="Featured" className="container pt-6">
      <div className={tiles.length > 0 ? "grid gap-4 lg:grid-cols-3" : undefined}>
        <div className={cn("relative isolate flex flex-col overflow-hidden rounded-3xl", tiles.length > 0 && "lg:col-span-2")}>
          <HomeHeroCarousel
            // The glyph is drawn here, on the server: the icon set never reaches the browser (Home's first-load budget).
            slides={slides.map((slide) => ({ slide, href: heroHref(slide.target), glyph: <HomeHeroGlyph glyph={slide.glyph} /> }))}
          />
        </div>
        {tiles.length > 0 ? (
          // Stacked, equal rows, and absent below `md` - a phone gets the hero and then the store.
          <ul className="hidden auto-rows-fr gap-4 md:grid">
            {tiles.map((banner, i) => (
              <li key={banner.key} className="flex">
                {isDesigned(banner) ? (
                  <SkinnedPromotion banner={banner} groupKey="home-side" imageSizes="(min-width: 1024px) 33vw, 50vw" />
                ) : (
                  <SideCard banner={banner} theme={SIDE_THEMES[i % SIDE_THEMES.length]!} />
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}

/** No slide is showing: Effy blue and the search, never an empty top (FR-019). */
function PlainBand() {
  return (
    <section aria-label="Search the store" className="container pt-6" data-testid="home-hero-plain">
      <div className="rounded-3xl bg-primary-fill px-6 py-10 sm:px-12 sm:py-14">
        <h2 className="sr-only">Search the store</h2>
        <HeaderSearchFallback size="lg" className="mx-auto max-w-2xl bg-background" />
      </div>
    </section>
  )
}

export function HomeHeroSkeleton() {
  return (
    <div className="container pt-6">
      <Loading label="Loading the top of Home">
        <HomeHeroPosterSkeleton />
      </Loading>
    </div>
  )
}

const eyebrow = "text-xs font-semibold uppercase opacity-85"

/**
 * One card beside the hero. With a code: the code in a dashed tag and a copy button, wrapping so the
 * button never leaves the card. Without one: the whole card is the link to where the offer leads.
 */
function SideCard({ banner, theme }: { banner: Banner; theme: PromoTheme }) {
  const href = offerHref(banner)
  const detail = banner.code ? (banner.terms ?? banner.subtitle) : banner.subtitle
  return (
    <PromoBanner theme={theme} className="flex min-h-38 w-full flex-col justify-between rounded-xl p-6">
      <div className="max-w-[62%] space-y-1">
        <p className={cn(eyebrow, "tracking-[0.08em]")}>{banner.code ? "Code" : "Offer"}</p>
        <h3 className="text-2xl leading-[1.15] font-semibold tracking-[-0.02em]">{banner.title}</h3>
        {detail && <p className="text-sm opacity-90">{detail}</p>}
      </div>
      {banner.code ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex h-8 items-center rounded-md border border-dashed border-white/70 px-3 font-mono font-semibold">
            {banner.code}
          </span>
          <CopyCodeButton code={banner.code} className="border-transparent" />
        </div>
      ) : (
        href && (
          <Link
            href={href}
            aria-label={`Shop now: ${banner.title}`}
            className={btnClass("outline", "sm", "mt-4 self-start border-transparent after:absolute after:inset-0")}
          >
            Shop now
            <ArrowRight aria-hidden="true" />
          </Link>
        )
      )}
    </PromoBanner>
  )
}
