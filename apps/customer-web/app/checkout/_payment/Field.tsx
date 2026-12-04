"use client"

import { cn } from "@/lib/utils"

/**
 * The field shell the card inputs sit inside.
 *
 * Why this exists rather than a payment element. The provider's own card form has a fixed layout
 * its label positions, field grouping and row order are its own - so styling it can only ever produce a
 * resemblance to Effy, not the thing itself. Mounting the three PCI-scoped inputs
 * into our shell means the label, the pill, the focus treatment, the error copy and the spacing are all
 * ordinary Effy markup, and the provider owns exactly the three boxes it must.
 *
 * The classes below are copied from `packages/design-system/src/ui/input.tsx` on purpose, not
 * approximated: `sf-field`, h-12 (h-11 from md), `px-4`, `border-input` - the storefront's one input shape. A field
 * on the payment step that is 2px shorter than a field on the address form is exactly the kind of drift
 * that makes a page feel bought-in rather than built.
 *
 * No focus halo. `input.tsx` records the decision in full: shadcn's default is a soft ring outside the
 * field; the platform's focus indicator is the border changing to `--ring` (3.95:1 light / 4.18:1 dark,
 * over WCAG 1.4.11's 3:1). Removing the halo is a style change, not an accessibility regression - and
 * re-introducing one here would make this the only field on the platform that glows.
 */
export function Field({
  label,
  htmlFor,
  children,
  error,
  hint,
  className,
}: {
  label: string
  htmlFor?: string
  children: React.ReactNode
  /** A message the shopper can act on. Renders the field in the error state. */
  error?: string | null
  hint?: string
  className?: string
}) {
  return (
    <div className={className}>
      <label
        htmlFor={htmlFor}
        className="mb-2 block text-sm leading-none font-medium text-foreground"
      >
        {label}
      </label>
      <div
        className={cn(
          // Mirrors the storefront field (`components/storefront/fields.ts`): the control shape, its height, its gutter.
          "sf-field flex h-12 w-full min-w-0 items-center gap-2 border bg-background px-4 shadow-xs md:h-11",
          "transition-[color,box-shadow]",
          // The focus indicator is the border, and only the border.
          error
            ? "border-destructive"
            : "border-input focus-within:border-ring",
        )}
      >
        {children}
      </div>
      {error ? (
        // `role="alert"` so a shopper using a screen reader hears the refusal rather than tabbing past
        // it. A decline they cannot perceive is indistinguishable from the form doing nothing.
        <p role="alert" className="mt-2 text-sm font-medium text-foreground">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-2 text-sm text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}
