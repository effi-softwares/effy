"use client";

import { useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, Bell, ChevronDown, Search } from "lucide-react";

import { HERO_INK_COLOURS, renditionUrl, type HomeHeroSlideDTO } from "@effy/shared-types";

import { categoryIconComponent } from "../category-icon";

/**
 * 126 Home hero: one slide drawn as the approved "editorial poster" - the slide's colour, its words in the ink the server chose,
 * the picture (or glyph) on the right and never under the words, a pill button in the ink with the colour as its words. Used by
 * the website's Home and back-office's live preview; the customer app's `HomePoster.kt` draws the same design.
 *  · colours are the slide's content (constitution v4.3.0): inline, confined to this frame, flat;
 *  · the headline wraps between words only, in balanced lines, at most three; the supporting line at most two;
 *  · the picture is large and may run off the right edge, always under the words; it is not drawn at all until it has loaded,
 *    then fades in while moving 14px from the right (280ms; at once when cached or under reduced motion) - never a placeholder;
 *  · `size="phone"` is the app's top of Home (status bar, address or effy., bell, the search on the bottom edge) for the preview,
 *    drawn to the app's own measures (60% of the screen, a 206px headline column, a 250px picture, 44px above the search).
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

/** A picture that appears only once it has loaded (see the file's note). */
function Picture({ picture, imageSizes, style }: { picture: NonNullable<HomeHeroPosterSlide["picture"]>; imageSizes?: string; style: CSSProperties }) {
  const img = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<"waiting" | "cached" | "arrived">("waiting");
  // Already decoded (cached, or a server-rendered page whose picture beat hydration): shown at once, without moving.
  useLayoutEffect(() => {
    if (img.current?.complete && img.current.naturalWidth > 0) setState("cached");
  }, [picture.url]);
  const still =
    state === "cached" || (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const srcSet = picture.widths.length ? picture.widths.map((w) => `${renditionUrl(picture.url, w)} ${w}w`).join(", ") : undefined;
  return (
    <img
      ref={img}
      src={picture.url}
      srcSet={srcSet}
      sizes={srcSet ? imageSizes : undefined}
      alt=""
      width={picture.width}
      height={picture.height}
      data-testid="home-hero-picture"
      data-state={state}
      onLoad={() => setState((s) => (s === "waiting" ? "arrived" : s))}
      style={{
        ...style,
        objectFit: "contain",
        display: "block",
        opacity: state === "waiting" ? 0 : 1,
        transform: state === "waiting" ? "translateX(14px)" : "none",
        transition: still ? "none" : "opacity 280ms cubic-bezier(0.4, 0, 0.2, 1), transform 280ms cubic-bezier(0.4, 0, 0.2, 1)",
      }}
    />
  );
}

function Glyph({ slide, ink, size, style }: { slide: HomeHeroPosterSlide; ink: string; size: number; style: CSSProperties }) {
  const Icon = categoryIconComponent(slide.glyph);
  return (
    <span
      data-testid="home-hero-glyph"
      aria-hidden
      style={{ ...style, width: size, height: size, borderRadius: "50%", background: alpha(ink, 0.14), display: "grid", placeItems: "center" }}
    >
      <Icon color={ink} size={Math.round(size * 0.49)} strokeWidth={1.75} />
    </span>
  );
}

function Words({
  slide, ink, phone, href, onOpen, link: Link = PlainLink, art, aside,
}: { slide: HomeHeroPosterSlide; ink: string; phone: boolean; href?: string; onOpen?: () => void; link?: HomeHeroLink; art?: ReactNode; aside?: ReactNode }) {
  const button = slide.button ? (
    <span
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, height: 48, padding: "0 20px", borderRadius: 999,
        background: ink, color: slide.ground, fontWeight: 600, fontSize: 15, marginTop: 6, alignSelf: "flex-start", whiteSpace: "nowrap",
      }}
    >
      {slide.button}
      <ArrowRight size={16} aria-hidden />
    </span>
  ) : null;
  return (
    // Its own stacking context: the picture (z-index -1, placed from the headline) is drawn under every word.
    <div style={{ display: "flex", flexDirection: "column", gap: phone ? 10 : 12, minWidth: 0, position: "relative", zIndex: 0, flex: aside ? 1 : undefined }}>
      {slide.eyebrow ? (
        <p style={{ margin: 0, fontSize: phone ? 12 : 13, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: alpha(ink, 0.9) }}>
          {slide.eyebrow}
        </p>
      ) : null}
      <div style={{ position: "relative", width: phone ? 206 : undefined }}>
        {art}
        <h2
          style={{
            margin: 0, color: ink, fontWeight: 800, letterSpacing: "-0.035em", textWrap: "balance",
            fontSize: phone ? headlineSize(slide.headline) : wideHeadlineSize(slide.headline), lineHeight: phone ? 1.03 : 1.04, ...clamp(3),
          }}
        >
          {slide.headline}
        </h2>
      </div>
      {slide.supporting ? (
        <p style={{ margin: 0, color: alpha(ink, 0.9), fontSize: phone ? 15 : 17, lineHeight: 1.4, maxWidth: phone ? 236 : 460, textWrap: "pretty", ...clamp(2) }}>
          {slide.supporting}
        </p>
      ) : null}
      {aside ? (
        // The phone's button row: the button, and the position dots on the right, level with its middle.
        <div style={{ display: "flex", alignItems: "center", gap: 12, paddingRight: 20, minHeight: button ? undefined : 6 }}>
          {button}
          <span style={{ marginLeft: "auto", marginTop: button ? 6 : 0 }}>{aside}</span>
        </div>
      ) : button && href ? (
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
      <div data-testid="home-hero-poster" data-size="phone" style={{ width: 360, background: page.ground, fontFamily: "inherit", position: "relative" }}>
        {/* The poster clips the picture where it runs off the right; the search sits half on it, outside the clip. */}
        <div style={{ background: slide.ground, position: "relative", height: PHONE_POSTER, overflow: "hidden" }}>
          <div style={{ height: 24 }} />
          <div style={{ height: 64, display: "flex", alignItems: "center", gap: 12, padding: "0 20px", position: "relative", zIndex: 1 }}>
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
          {/* Centred between the header and the search; the picture rides on the headline and the dots on the button's row (see Words). */}
          <div style={{ position: "absolute", left: 20, right: 0, top: 24 + 64, bottom: SEARCH_HALF, display: "flex", alignItems: "center" }}>
            <Words slide={slide} ink={ink} phone art={phoneArt(slide, ink)} aside={dots && dots.count > 1 ? <Dots dots={dots} ink={ink} /> : undefined} />
          </div>
        </div>
        <div
          style={{
            position: "absolute", left: 16, right: 16, top: PHONE_POSTER - SEARCH_HALF, height: SEARCH_HALF * 2, borderRadius: 18, background: page.field,
            boxShadow: "0 2px 6px rgba(0,0,0,0.05)", border: appearance === "dark" ? "1px solid #3F3F46" : "1px solid #E4E4E7",
            display: "flex", alignItems: "center", gap: 12, padding: "0 18px", color: page.text, fontSize: 17, zIndex: 2,
          }}
        >
          <Search size={22} aria-hidden />
          Search groceries and more
        </div>
        <div style={{ height: SEARCH_HALF + 72 }}>{children}</div>
      </div>
    );
  }
  const art = slide.picture?.url ? (
    <Picture
      picture={slide.picture}
      imageSizes={imageSizes ?? "(min-width: 768px) 400px, 240px"}
      style={{ position: "absolute", top: "50%", right: "calc(-1 * clamp(36px, 6vw, 84px))", marginTop: "calc(-1 * clamp(100px, 18vw, 200px))", width: "clamp(200px, 36vw, 400px)", height: "clamp(200px, 36vw, 400px)" }}
    />
  ) : (
    <Glyph slide={slide} ink={ink} size={200} style={{ position: "absolute", top: "50%", right: "clamp(24px, 5vw, 64px)", marginTop: -100 }} />
  );
  return (
    <section
      data-testid="home-hero-poster"
      data-size="wide"
      style={{
        background: slide.ground, borderRadius: 24, position: "relative", overflow: "hidden", containerType: "inline-size",
        minHeight: 360, padding: "44px clamp(24px, 5vw, 64px) 52px", display: "flex", alignItems: "center",
      }}
    >
      {art}
      {/* Over the picture, always; a column narrow enough that the headline breaks into short, even lines. */}
      <div style={{ position: "relative", zIndex: 1, width: "min(64%, 540px)", minWidth: 0 }}>
        <Words slide={slide} ink={ink} phone={false} href={href} onOpen={onOpen} link={link} />
      </div>
      {dots && dots.count > 1 ? (
        <div style={{ position: "absolute", left: "clamp(24px, 5vw, 64px)", bottom: 20, zIndex: 1 }}>
          <Dots dots={dots} ink={ink} />
        </div>
      ) : null}
      {children}
    </section>
  );
}

/**
 * The website's headline size, from the band's own width (container units), never so large that its longest word is wider than
 * the words' column (64% of the band, ~0.6 em a letter) - so a word is never split or clipped, whatever staff write.
 */
function wideHeadlineSize(headline: string): string {
  const longest = Math.max(1, ...headline.split(/\s+/).map((w) => w.length));
  return `min(clamp(28px, 6cqi, 52px), calc(64cqi / ${(longest * 0.6).toFixed(2)}))`;
}

/** The phone preview's measures, the app's own: 60% of a 360 × 780 screen, half the search on its foot. */
const PHONE_POSTER = 468;
const SEARCH_HALF = 30;

/**
 * The app's headline sizes, largest first, for the phone preview: the first at which the longest word (punctuation included)
 * fits the 206px column and the headline takes three lines at most - as the app measures it; estimated here from the letters.
 */
function headlineSize(headline: string): number {
  const longest = Math.max(1, ...headline.split(/\s+/).map((w) => w.length));
  const fits = (size: number) => {
    if (longest * size * 0.58 > 206) return false;
    const perLine = Math.floor(206 / (size * 0.52));
    let lines = 1;
    let used = 0;
    for (const word of headline.split(/\s+/)) {
      const need = used === 0 ? word.length : used + 1 + word.length;
      if (need > perLine && used > 0) {
        lines += 1;
        used = word.length;
      } else used = need;
    }
    return lines <= 3;
  };
  return [40, 36, 32, 28].find(fits) ?? 28;
}

/**
 * The picture in the phone preview: 250px, its middle level with the headline's, its right edge 62px past the screen's
 * (360 − 20 column start + 62 − 250 = 152px from the headline's left) - drawn under the words (z-index −1, see Words).
 */
function phoneArt(slide: HomeHeroPosterSlide, ink: string): ReactNode {
  if (slide.picture?.url) {
    return <Picture picture={slide.picture} imageSizes="250px" style={{ position: "absolute", top: "50%", left: 152, marginTop: -125, width: 250, height: 250, zIndex: -1 }} />;
  }
  return <Glyph slide={slide} ink={ink} size={180} style={{ position: "absolute", top: "50%", left: 360 - 20 - 20 - 180, marginTop: -90, zIndex: -1 }} />;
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
