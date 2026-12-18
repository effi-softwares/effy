import { useMemo } from "react"

import { useQuery } from "@tanstack/react-query"
import { createRoute, Outlet, useNavigate } from "@tanstack/react-router"
import { useHotkey } from "@tanstack/react-hotkeys"
import { useStore } from "@tanstack/react-store"
import type { ShopRole } from "@effy/shared-types"
import { LiveProvider, StaffShell, StaffUserMenu } from "@effy/web-kit/console"
import { AllToursDialog, TourHelpButton, TourProvider } from "@effy/web-kit/tour"

import { CommandPalette } from "@/components/console/CommandPalette"
import { NewOrderAlert } from "@/components/console/NewOrderAlert"
import { ScanButton } from "@/components/console/ScanButton"
import { SoundChip } from "@/components/console/SoundChip"
import { NotificationBell } from "@/features/notifications/NotificationBell"
import { PwaBanners } from "@/components/console/PwaBanners"
import { useNotificationRead } from "@/features/notifications/useNotificationNavigation"
import { useConfirmRegistration } from "@/features/notifications/useConfirmRegistration"
import { getLiveDescriptor } from "@/features/live/repo"
import { LIVE_ROUTES } from "@/features/live/routes"
import { navGroups } from "@/components/layout/nav"
import { useHeaderRecord } from "@/components/console/headerRecord"
import { requireSession } from "@/features/auth/guards"
import { sessionQuery, useSignOut } from "@/features/auth/queries"
import { TodayScreen } from "@/features/today/TodayScreen"
import { withActivityLog } from "@effy/web-kit/activity-log"
import { useNavBadges } from "@/features/today/useNavBadges"
import { ManagerOnlyScreen } from "@/features/shop-identity/ManagerOnlyScreen"
import { meQuery } from "@/features/shop-identity/queries"
import { setScanOpen } from "@/lib/console-store"
import { track } from "@/lib/telemetry"
import { useOpenRecord } from "@/features/tours/openRecord"
import { tourStateQuery, useTourWrite } from "@/features/tours/repo"
import { SHOP_TOURS } from "@/features/tours/tours"
import { setCommandPaletteOpen, setSidebarOpen, setTheme, uiStore } from "@/lib/ui-store"

import { rootRoute } from "./__root"

export const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "protected",
  beforeLoad: async ({ context, location }) => {
    const identity = await requireSession(context.queryClient, location.href)
    return { identity }
  },
  component: AppShell,
})

export const appIndexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  // Team activity (104).
  validateSearch: (raw: Record<string, unknown>) => withActivityLog(raw),
  component: TodayScreen,
})

export const managerRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "manager",
  component: ManagerOnlyScreen,
})

function AppShell() {
  const sidebarOpen = useStore(uiStore, (s) => s.sidebarOpen)
  const theme = useStore(uiStore, (s) => s.theme)
  const paletteOpen = useStore(uiStore, (s) => s.commandPaletteOpen)
  useHotkey("Mod+K", () => setCommandPaletteOpen(!uiStore.state.commandPaletteOpen), {
    ignoreInputs: false,
    preventDefault: true,
  })
  const { data } = useQuery(sessionQuery)
  const signOut = useSignOut()
  const navigate = useNavigate()
  const navBadges = useNavBadges()
  useNotificationRead()
  // 113: keeps this device's notification registration alive while the console is in use.
  useConfirmRegistration()
  const { data: me } = useQuery(meQuery)
  const record = useHeaderRecord()
  const tourState = useQuery({ ...tourStateQuery, enabled: data?.status === "signed-in" })
  const tourWrite = useTourWrite()
  const openRecord = useOpenRecord()

  const identity = data?.status === "signed-in" ? data.identity : null
  const roles = useMemo(() => identity?.roles ?? [], [identity])
  const groups = useMemo(() => navGroups(roles), [roles])

  return (
    <LiveProvider enabled={identity !== null} loadDescriptor={getLiveDescriptor} routes={LIVE_ROUTES}>
      {/* Guided tours (106): a page's tour starts by itself the first time, once per person; replayed from Help. */}
      <TourProvider
        tours={SHOP_TOURS}
        roles={roles}
        state={tourState}
        write={tourWrite.mutate}
        openRecord={openRecord}
        onEvent={track}
        devWarnings={import.meta.env.DEV}
      >
        <StaffShell
          brand={{ name: "Effy Warehouse", surface: me?.shop?.name ?? "Warehouse console" }}
          title="Effy Warehouse"
          groups={groups}
          counts={navBadges}
          onOpenSearch={() => setCommandPaletteOpen(true)}
          searchPrompt="Order, product, code…"
          headerDetail={record}
          headerActions={
            <>
              <SoundChip />
              <NotificationBell />
              <ScanButton />
              <TourHelpButton />
            </>
          }
          userMenu={
            <StaffUserMenu
              email={identity?.email ?? ""}
              roleLabel={roleLabel(roles)}
              theme={theme}
              onSetTheme={setTheme}
              onSignOut={() => signOut.mutate(undefined, { onSuccess: () => navigate({ to: "/auth/sign-in" }) })}
              signingOut={signOut.isPending}
            />
          }
          sidebarOpen={sidebarOpen}
          onSidebarOpenChange={setSidebarOpen}
          overlays={
            <>
              <CommandPalette
                open={paletteOpen}
                onOpenChange={setCommandPaletteOpen}
                roles={roles}
                onScan={() => setScanOpen(true)}
              />
                <AllToursDialog />
            </>
          }
        >
          <NewOrderAlert />
          <PwaBanners />
          <Outlet />
        </StaffShell>
      </TourProvider>
    </LiveProvider>
  )
}

function roleLabel(roles: readonly ShopRole[]): string | null {
  if (roles.includes("shop_manager")) return "Manager"
  if (roles.includes("shop_staff")) return "Staff"
  return null
}
