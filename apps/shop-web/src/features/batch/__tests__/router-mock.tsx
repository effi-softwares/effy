import type { ReactNode } from "react"
import { vi } from "vitest"

/** The router, reduced to links that render their address: the screens under test only link. */
export const routerMock = {
  Link: ({ children, to, params, className, search: _s, ...rest }: { children: ReactNode; to?: string; params?: Record<string, string>; className?: string; search?: unknown }) => {
    let href = to ?? "#"
    for (const [k, v] of Object.entries(params ?? {})) href = href.replace(`$${k}`, v)
    return (
      <a href={href} className={className} {...rest}>
        {children}
      </a>
    )
  },
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ location: { search: {}, state: {} } }),
}
