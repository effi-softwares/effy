"use client"

import type { ReactNode } from "react"
import Link from "next/link"

import type { HomeHeroSlideDTO } from "@effy/shared-types"
import { HomeHeroPoster, type HomeHeroLink } from "@effy/web-kit/home-hero"

import { capture } from "@/lib/telemetry"

import { PromoCarousel } from "./PromoCarousel"

const NextLink: HomeHeroLink = ({ href, children, ...rest }) => (
  <Link href={href} {...rest}>
    {children}
  </Link>
)

/**
 * 126: the showing slides as posters, turning (`PromoCarousel`); each draws its own dots in its own ink. Where each leads is
 * worked out on the server (`heroHref`) - nothing here reads the aisle list.
 */
export function HomeHeroCarousel({ slides }: { slides: { slide: HomeHeroSlideDTO; href: string | null; glyph: ReactNode }[] }) {
  return (
    <PromoCarousel
      backdrop={null}
      dots={false}
      onShow={(i) => {
        const s = slides[i]
        if (s) capture({ name: "home_hero_viewed", props: { slideId: s.slide.id } })
      }}
    >
      {slides.map(({ slide: s, href, glyph }, i) => (
        <HomeHeroPoster
          key={s.id}
          slide={s}
          href={href ?? undefined}
          link={NextLink}
          glyph={glyph}
          onOpen={() => capture({ name: "home_hero_opened", props: { slideId: s.id } })}
          dots={{ count: slides.length, index: i }}
          imageSizes="(min-width: 1024px) 300px, 140px"
        />
      ))}
    </PromoCarousel>
  )
}
