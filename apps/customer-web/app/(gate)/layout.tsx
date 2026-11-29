import { StorefrontChrome } from "@/app/(shop)/_components/StorefrontChrome"

/**
 * An account that can't be used, or has just been closed (122): the storefront stays, the account's own sections don't.
 * Each page decides for itself who may see it.
 */
export default function GateLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <StorefrontChrome search>
      <div className="container py-12 sm:py-16">{children}</div>
    </StorefrontChrome>
  )
}
