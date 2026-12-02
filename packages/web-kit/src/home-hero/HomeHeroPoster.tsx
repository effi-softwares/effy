"use client";

import type { ComponentType, CSSProperties, ReactNode } from "react";
import { ArrowRight, Bell, ChevronDown, Search } from "lucide-react";

import { HERO_INK_COLOURS, renditionUrl, type HomeHeroSlideDTO } from "@effy/shared-types";

import { categoryIconComponent } from "../category-icon";

/**
 * 126 Home hero: one slide drawn as the approved "editorial poster" - the slide's colour, its words in the ink the server chose,
 * the picture (or glyph) on the right and never under the words, a pill button in the ink with the colour as its words. Used by
 * the website's Home and back-office's live preview; the customer app's `HomePoster.kt` draws the same design.
 *  · colours are the slide's content (constitution v4.3.0): inline, confined to this frame, flat;
 *  · the headline wraps between words only, at most three lines; the supporting line at most two;
 *  · `size="phone"` is the app's top of Home (status bar, address or effy., bell, the search on the bottom edge) for the preview.
 */

export type HomeHeroPosterSlide = Pick<
  HomeHeroSlideDTO,
  "eyebrow" | "headline" | "supporting" | "button" | "ground" | "ink" | "glyph" | "picture"
>;

/** The app's own link component (Next's on the website); a plain anchor when absent. */
export type HomeHeroLink = ComponentType<{ href: string; onClick?: () => void; style?: CSSProperties; "data-testid"?: string; children: ReactNode }>;

const PlainLink: HomeHeroLink = ({ href, children, ...rest }) => (
  <a href={href} {...rest}>
    {children}
  </a>
);

export interface HomeHeroPosterProps {
  slide: HomeHeroPosterSlide;
  /** "wide": the website's band (responsive). "phone": the app's top of Home, for back-office's preview. */
  size?: "wide" | "phone";
  /** The page around a phone preview: the app's light or dark appearance (the poster itself is the same in both). */
  appearance?: "light" | "dark";
  /** Where the button leads (the website); absent in a preview. */
  href?: string;
  onOpen?: () => void;
  link?: HomeHeroLink;
  /** The position dots, when there is more than one slide. */
  dots?: { count: number; index: number };
  /** The phone header's left side: the address, else "effy.". */
  place?: string | null;
  /** `sizes` for the picture's copies. */
  imageSizes?: string;
  children?: ReactNode;
}

const clamp = (lines: number): CSSProperties => ({
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: lines,
  overflow: "hidden",
  overflowWrap: "normal",
  wordBreak: "normal",
  hyphens: "manual",
});

function alpha(hex: string, a: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function Art({ slide, ink, size, imageSizes }: { slide: HomeHeroPosterSlide; ink: string; size: number; imageSizes?: string }) {
  const p = slide.picture;
  if (p?.url) {
    const srcSet = p.widths.length ? p.widths.map((w) => `${renditionUrl(p.url, w)} ${w}w`).join(", ") : undefined;
    return (
      <img
        src={p.url}
        srcSet={srcSet}
        sizes={srcSet ? (imageSizes ?? `${size}px`) : undefined}
        alt=""
        width={p.width}
        height={p.height}
        data-testid="home-hero-picture"
        style={{ width: size, height: size, objectFit: "contain", display: "block" }}
      />
    );
  }
  const Glyph = categoryIconComponent(slide.glyph);
  return (
    <span
      data-testid="home-hero-glyph"
      aria-hidden
      style={{ width: size * 0.88, height: size * 0.88, borderRadius: "50%", background: alpha(ink, 0.14), display: "grid", placeItems: "center" }}
    >
      <Glyph color={ink} size={Math.round(size * 0.45)} strokeWidth={1.75} />
    </span>
  );
}

function Words({ slide, ink, phone, href, onOpen, link: Link = PlainLink }: { slide: HomeHeroPosterSlide; ink: string; phone: boolean; href?: string; onOpen?: () => void; link?: HomeHeroLink }) {
  const button = slide.button ? (
    <span
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "0 18px", borderRadius: 999,
        background: ink, color: slide.ground, fontWeight: 600, fontSize: phone ? 14 : 15, marginTop: 4, alignSelf: "flex-start",
      }}
    >
      {slide.button}
      <ArrowRight size={16} aria-hidden />
    </span>
  ) : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: phone ? 8 : 12, minWidth: 0 }}>
      {slide.eyebrow ? (
        <p style={{ margin: 0, fontSize: phone ? 12 : 13, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: alpha(ink, 0.9) }}>
          {slide.eyebrow}
        </p>
      ) : null}
      <h2
        style={{
          margin: 0, color: ink, fontWeight: 800, letterSpacing: "-0.03em",
          fontSize: phone ? 32 : "clamp(32px, 4vw, 48px)", lineHeight: phone ? "34px" : 1.06, ...clamp(3),
        }}
      >
        {slide.headline}
      </h2>
      {slide.supporting ? (
        <p style={{ margin: 0, color: alpha(ink, 0.9), fontSize: phone ? 14 : 17, lineHeight: 1.4, ...clamp(2) }}>{slide.supporting}</p>
      ) : null}
      {button && href ? (
        <Link href={href} onClick={onOpen} style={{ textDecoration: "none", alignSelf: "flex-start" }} data-testid="home-hero-button">
          {button}
        </Link>
      ) : (
        button
      )}
    </div>
  );
}

function Dots({ dots, ink }: { dots: { count: number; index: number }; ink: string }) {
  return (
    <span aria-hidden style={{ display: "flex", gap: 5 }}>
      {Array.from({ length: dots.count }, (_, i) => (
        <span key={i} style={{ height: 6, width: i === dots.index ? 18 : 6, borderRadius: 3, background: alpha(ink, i === dots.index ? 1 : 0.4) }} />
      ))}
    </span>
  );
}

export function HomeHeroPoster({ slide, size = "wide", appearance = "light", href, onOpen, link, dots, place, imageSizes, children }: HomeHeroPosterProps) {
  const ink = HERO_INK_COLOURS[slide.ink];
  if (size === "phone") {
    const page = appearance === "dark" ? { ground: "#18181B", field: "#27272A", text: "#A1A1AA" } : { ground: "#FFFFFF", field: "#FFFFFF", text: "#71717A" };
    return (
      <div data-testid="home-hero-poster" data-size="phone" style={{ width: 360, background: page.ground, fontFamily: "inherit" }}>
        <div style={{ background: slide.ground, position: "relative", paddingBottom: 30 }}>
          <div style={{ height: 24 }} />
          <div style={{ height: 64, display: "flex", alignItems: "center", gap: 12, padding: "0 20px" }}>
            <span style={{ flex: 1, minWidth: 0, color: ink }}>
              {place ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 600, fontSize: 16 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{place}</span>
                  <ChevronDown size={16} aria-hidden />
                </span>
              ) : (
                <span style={{ fontWeight: 700, fontSize: 26, letterSpacing: "-0.05em" }}>effy.</span>
              )}
            </span>
            <span
              aria-hidden
              style={{
                width: 44, height: 44, borderRadius: "50%", display: "grid", placeItems: "center",
                background: slide.ink === "light" ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.45)", border: `1px solid ${alpha(ink, 0.18)}`,
              }}
            >
              <Bell size={20} color={ink} />
            </span>
          </div>
          <div style={{ position: "relative", minHeight: 300, padding: "8px 128px 36px 20px", display: "flex", alignItems: "flex-end" }}>
            <div style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", width: 140, height: 140, display: "grid", placeItems: "center" }}>
              <Art slide={slide} ink={ink} size={140} imageSizes="140px" />
            </div>
            <Words slide={slide} ink={ink} phone />
          </div>
          {dots && dots.count > 1 ? (
            <div style={{ position: "absolute", left: 20, bottom: 40 }}>
              <Dots dots={dots} ink={ink} />
            </div>
          ) : null}
          <div
            style={{
              position: "absolute", left: 16, right: 16, bottom: -30, height: 60, borderRadius: 18, background: page.field,
              boxShadow: "0 2px 6px rgba(0,0,0,0.05)", border: appearance === "dark" ? "1px solid #3F3F46" : "1px solid #E4E4E7",
              display: "flex", alignItems: "center", gap: 12, padding: "0 18px", color: page.text, fontSize: 17,
            }}
          >
            <Search size={22} aria-hidden />
            Search groceries and more
          </div>
        </div>
        <div style={{ height: 30 + 72 }}>{children}</div>
      </div>
    );
  }
  return (
    <section
      data-testid="home-hero-poster"
      data-size="wide"
      style={{
        background: slide.ground, borderRadius: 24, position: "relative", overflow: "hidden",
        minHeight: 340, padding: "40px clamp(24px, 5vw, 64px)", display: "flex", alignItems: "center", gap: 24,
      }}
    >
      <div style={{ flex: "1 1 auto", maxWidth: 600, minWidth: 0 }}>
        <Words slide={slide} ink={ink} phone={false} href={href} onOpen={onOpen} link={link} />
      </div>
      <div style={{ flex: "0 0 auto", marginLeft: "auto", display: "grid", placeItems: "center", width: "clamp(140px, 28vw, 300px)" }}>
        <Art slide={slide} ink={ink} size={260} imageSizes={imageSizes ?? "(min-width: 768px) 300px, 140px"} />
      </div>
      {dots && dots.count > 1 ? (
        <div style={{ position: "absolute", left: "clamp(24px, 5vw, 64px)", bottom: 18 }}>
          <Dots dots={dots} ink={ink} />
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** The poster's shape while the home answer loads: its own band with bones where the words and picture will be. */
export function HomeHeroPosterSkeleton() {
  return (
    <section
      data-testid="home-hero-skeleton"
      aria-busy="true"
      className="bg-muted/60"
      style={{ borderRadius: 24, minHeight: 340, padding: "40px clamp(24px, 5vw, 64px)", display: "flex", alignItems: "center", gap: 24 }}
    >
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12, maxWidth: 600 }}>
        <span className="ef-bone" style={{ width: 96, height: 12 }} />
        <span className="ef-bone" style={{ width: "90%", height: 40 }} />
        <span className="ef-bone" style={{ width: "60%", height: 40 }} />
        <span className="ef-bone" style={{ width: 140, height: 44, borderRadius: 999 }} />
      </div>
      <span className="ef-bone" style={{ width: "clamp(120px, 24vw, 240px)", aspectRatio: "1", borderRadius: "50%" }} />
    </section>
  );
}
