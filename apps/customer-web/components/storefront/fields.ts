/**
 * The storefront's field classes - strings only.
 *
 * Why this is its own module. `kit.tsx` imports `next/image`; a client component that takes one of
 * these strings from `kit` drags the image code and the rest of the kit into its chunk. The newsletter
 * form sits in the footer of every page, so that cost landed on every guest route. Client
 * components import from here; `kit.tsx` re-exports these, so server-side `from ".../kit"` imports
 * keep working.
 */

// Focus is the border changing to `--ring`, matching `@effy/design-system/ui` Input - not the old
// `outline-primary` halo these carried, which was a third focus treatment on a platform whose shared
// fields dropped the halo (operator direction). `bg-card` (not the shared Input's transparent) is
// deliberate: the storefront page surface is white `--card`, so a field reads as inset on it.
// `sf-field` is the control shape (globals.css): the buttons' corner, squircle where the browser draws one. 48px on a
// phone, 44px from md - the height of a `btn-md`, so a field and its button sit level.
export const input =
  "sf-field h-12 w-full border border-input bg-background px-4 text-base shadow-xs placeholder:text-muted-foreground outline-none transition-[color,box-shadow] focus-visible:border-ring aria-invalid:border-destructive disabled:opacity-50 md:h-11 md:text-sm"

export const select =
  "sf-field h-12 border border-input bg-background px-4 text-base shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring aria-invalid:border-destructive md:h-11 md:text-sm"
