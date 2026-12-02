"use client"

import { Children, useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { animateSlideIn, warmSlideMotion } from "@/lib/slide-motion"

/**
 * The Home hero's behaviour (126): which slide is showing, the previous / dots / next controls, a swipe, and the
 * movement between slides (all rendered on the server). It advances by itself every five seconds (the app's poster
 * turns at the same pace), pauses while hovered, touched, or while keyboard focus is inside (WCAG 2.2.2; a click's
 * focus does not count), and never auto-advances under reduced motion. Every slide is in the document in one grid cell, those not showing `invisible`
 * and `inert`. Motion (via `lib/slide-motion`) loads after the page is interactive; nothing animates on
 * first paint.
 */
const DWELL_MS = 5000
/** How far a finger must travel sideways to turn the slide. */
const SWIPE_PX = 40

export function PromoCarousel({
  backdrop,
  children,
  dots = true,
  onShow,
}: {
  /** Drawn once behind every slide. */
  backdrop: React.ReactNode
  children: React.ReactNode
  /** The carousel's own white dots; off when each slide draws its own in its own ink. */
  dots?: boolean
  /** Told each slide as it is shown, the first included (analytics). */
  onShow?: (index: number) => void
}) {
  const slides = Children.toArray(children)
  const count = slides.length
  const [index, setIndex] = useState(0)
  const [held, setHeld] = useState(false)
  const [focused, setFocused] = useState(false)
  const direction = useRef(1)
  const shown = useRef(0)
  const scope = useRef<HTMLDivElement>(null)
  const swipeFrom = useRef<number | null>(null)

  const go = (to: number, dir: number) => {
    direction.current = dir
    setIndex((to + count) % count)
  }

  useEffect(() => {
    if (count < 2 || held || focused) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(() => {
      direction.current = 1
      setIndex((i) => (i + 1) % count)
    }, DWELL_MS)
    return () => window.clearTimeout(id)
  }, [count, held, focused, index])

  useEffect(() => {
    if (count > 1) warmSlideMotion()
  }, [count])

  useEffect(() => {
    onShow?.(index)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- told once per slide shown, not when the callback is rebuilt
  }, [index])

  useEffect(() => {
    if (shown.current === index) return
    shown.current = index
    const root = scope.current
    animateSlideIn(root?.querySelector<HTMLElement>(`[data-slide="${index}"]`), direction.current, root)
  }, [index])

  const control =
    "grid size-8 place-items-center rounded-full border border-input bg-background text-foreground shadow-xs hover:bg-accent"

  return (
    <div
      ref={scope}
      // Fills the hero's grid cell, so a slide is as tall as the cards beside it - never a short slide over an empty
      // band with the controls at its foot.
      className="grid h-full touch-pan-y"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      // A finger holds the slide while it is down, and a sideways swipe turns it.
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") return
        swipeFrom.current = e.clientX
        setHeld(true)
      }}
      onPointerUp={(e) => {
        const from = swipeFrom.current
        swipeFrom.current = null
        if (e.pointerType === "mouse") return
        setHeld(false)
        if (from === null || count < 2) return
        const dx = e.clientX - from
        if (Math.abs(dx) >= SWIPE_PX) go(index + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1)
      }}
      onPointerCancel={() => {
        swipeFrom.current = null
        setHeld(false)
      }}
      onFocus={(e) => setFocused(e.target.matches(":focus-visible"))}
      onBlur={() => setFocused(false)}
    >
      {backdrop}
      {slides.map((slide, i) => (
        <div
          key={i}
          data-slide={i}
          role="group"
          aria-roledescription="slide"
          aria-label={`${i + 1} of ${count}`}
          inert={i !== index}
          className={`grid [grid-area:1/1] ${i === index ? "" : "invisible"}`}
        >
          {slide}
        </div>
      ))}
      {count > 1 && (
        <div className="absolute right-4 bottom-4 flex items-center gap-2">
          <button type="button" aria-label="Previous slide" onClick={() => go(index - 1, -1)} className={control}>
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
          {dots ? (
            <span aria-hidden="true" className="flex gap-2">
              {slides.map((_, i) => (
                <i
                  key={i}
                  className={`h-2 rounded-full bg-white transition-all duration-300 ${i === index ? "w-4" : "w-2 opacity-35"}`}
                />
              ))}
            </span>
          ) : null}
          <button type="button" aria-label="Next slide" onClick={() => go(index + 1, 1)} className={control}>
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}
