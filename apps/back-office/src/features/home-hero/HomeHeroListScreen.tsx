import { useEffect, useState } from "react"

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, PanelTop, Plus } from "lucide-react"

import { HERO_INK_COLOURS, OPERATING_CITY, type AdminHomeHeroSlideDTO } from "@effy/shared-types"
import { Button } from "@effy/design-system/ui"
import { ActivityButton, ActivityLogDrawer } from "@effy/web-kit/activity-log"
import { categoryIconComponent } from "@effy/web-kit/category-icon"
import { ErrorState } from "@effy/web-kit/console"
import { Callout, EmptyState, PageHeader, Panel, PanelSkeleton, StatusWord } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { canManagePromotions } from "@/features/promotions/access"
import { api } from "@/lib/api"

import { heroError, nowhereReason, STATE_TONE, STATE_WORD } from "./model"
import { HOME_HERO_ROOT, homeHeroSlidesQuery, useReorderSlides, useSlideAction } from "./queries"

/**
 * 126 Home hero: every slide, in the order shoppers see them, with its state. An ordered editor (a named exception to
 * `DataTable`, plan.md): drag a slide by its handle (pointer or keyboard), or Move up / Move down.
 */
export function HomeHeroListScreen() {
  const canManage = canManagePromotions(useSessionRoles())
  const q = useQuery(homeHeroSlidesQuery())
  useTourPage("home-hero", { status: tourStatus(q) })
  const reorder = useReorderSlides()
  const act = useSlideAction()
  const [error, setError] = useState<string | null>(null)
  // The order as shown: the stored one, or the one just chosen while it saves.
  const [order, setOrder] = useState<AdminHomeHeroSlideDTO[]>([])
  useEffect(() => setOrder(q.data?.slides ?? []), [q.data])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

  function save(next: AdminHomeHeroSlideDTO[]) {
    setError(null)
    setOrder(next)
    reorder.mutate(
      next.map((s) => s.id),
      { onError: (err) => setError(heroError(err)) },
    )
  }
  const move = (i: number, by: -1 | 1) => save(arrayMove(order, i, i + by))
  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return
    const from = order.findIndex((s) => s.id === e.active.id)
    const to = order.findIndex((s) => s.id === e.over!.id)
    save(arrayMove(order, from, to))
  }
  function toggle(s: AdminHomeHeroSlideDTO) {
    setError(null)
    act.mutate({ id: s.id, action: s.hidden ? "show" : "hide", version: s.version }, { onError: (err) => setError(heroError(err)) })
  }

  const busy = reorder.isPending || act.isPending
  const showing = q.data?.showing ?? 0

  return (
    <>
      <PageHeader
        title="Home hero"
        description="The slides at the top of Home in the app and on the website. Shoppers see the ones showing, in this order."
        meta={q.data ? <span data-tour="home-hero.showing">{showing === 1 ? "1 showing" : `${showing} showing`}</span> : undefined}
        actions={
          <div className="flex gap-2">
            <ActivityButton />
            {canManage ? (
              <Button asChild>
                <Link data-tour="home-hero.new" to="/home-hero/new">
                  <Plus aria-hidden="true" />
                  New slide
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />
      {error ? (
        <Callout tone="destructive" title="That didn't work">
          {error}
        </Callout>
      ) : null}

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <PanelSkeleton title="Slides, in order" description flush rows={4} />
      ) : order.length === 0 ? (
        <EmptyState
          icon={PanelTop}
          title="No slides yet."
          description="Until there is one, the top of Home shows a plain blue header with the search."
        />
      ) : (
        <Panel
          tour="home-hero.order"
          title="Slides, in order"
          description={`Shoppers see the ones showing, in this order, turning by themselves. ${OPERATING_CITY} time.`}
          flush
        >
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={order.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <ol className="divide-y divide-border" aria-label="Slides, in order">
                {order.map((s, i) => (
                  <SlideRow
                    key={s.id}
                    slide={s}
                    index={i}
                    last={i === order.length - 1}
                    canManage={canManage}
                    busy={busy}
                    onMove={(by) => move(i, by)}
                    onToggle={() => toggle(s)}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        </Panel>
      )}

      <ActivityLogDrawer
        app="back-office"
        log="bo-home-hero"
        title="Home hero activity"
        description="Every change to the slides: words, colours, pictures, order, and when they were hidden or shown."
        api={api}
        path="/admin/v1/home-hero/activity"
        queryKey={[...HOME_HERO_ROOT, "list"]}
        fileName="home-hero-activity"
      />
    </>
  )
}

const dateWords = (iso: string) =>
  new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

/** "Always", "From 10 Dec, 9:00 am", "10 Dec – 20 Dec", "Until 20 Dec". */
export function periodWords(s: Pick<AdminHomeHeroSlideDTO, "startsAt" | "endsAt">): string {
  if (s.startsAt && s.endsAt) return `${dateWords(s.startsAt)} – ${dateWords(s.endsAt)}`
  if (s.startsAt) return `From ${dateWords(s.startsAt)}`
  if (s.endsAt) return `Until ${dateWords(s.endsAt)}`
  return "Always"
}

function Thumb({ slide }: { slide: AdminHomeHeroSlideDTO }) {
  const ink = slide.ink ? HERO_INK_COLOURS[slide.ink] : "#FFFFFF"
  const Glyph = categoryIconComponent(slide.glyph)
  return (
    <span
      aria-hidden
      className="grid h-14 w-24 shrink-0 place-items-center overflow-hidden rounded-md border"
      style={{ background: slide.ground }}
    >
      {slide.picture?.url ? (
        <img src={slide.picture.url} alt="" className="h-12 w-12 object-contain" />
      ) : (
        <Glyph color={ink} size={22} />
      )}
    </span>
  )
}

function SlideRow({
  slide: s,
  index,
  last,
  canManage,
  busy,
  onMove,
  onToggle,
}: {
  slide: AdminHomeHeroSlideDTO
  index: number
  last: boolean
  canManage: boolean
  busy: boolean
  onMove: (by: -1 | 1) => void
  onToggle: () => void
}) {
  const sortable = useSortable({ id: s.id, disabled: !canManage || busy })
  const style = { transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }
  return (
    <li
      ref={sortable.setNodeRef}
      style={style}
      className={`flex items-center gap-3 bg-card px-5 py-3 ${sortable.isDragging ? "relative z-10 shadow-md" : ""}`}
    >
      {canManage ? (
        <button
          type="button"
          className="grid h-11 w-8 cursor-grab touch-none place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-2"
          aria-label={`Drag ${s.headline} to reorder`}
          data-tour={index === 0 ? "home-hero.handle" : undefined}
          {...sortable.attributes}
          {...sortable.listeners}
        >
          <GripVertical aria-hidden="true" className="size-4" />
        </button>
      ) : null}
      <span className="w-6 text-right text-sm tabular-nums text-muted-foreground">{index + 1}</span>
      <Thumb slide={s} />
      <div className="min-w-0 flex-1">
        <Link to="/home-hero/$slideId" params={{ slideId: s.id }} className="link">
          {s.headline}
        </Link>
        <div className="mt-0.5 block text-sm text-muted-foreground">
          {periodWords(s)}
          {s.state === "leads_nowhere" ? ` · ${nowhereReason(s)}` : null}
        </div>
      </div>
      <span data-tour={index === 0 ? "home-hero.state" : undefined}>
        <StatusWord tone={STATE_TONE[s.state]}>{STATE_WORD[s.state]}</StatusWord>
      </span>
      {canManage ? (
        <div className="flex gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={s.hidden ? `Show ${s.headline}` : `Hide ${s.headline}`}
            disabled={busy}
            onClick={onToggle}
          >
            {s.hidden ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
          </Button>
          <Button size="icon" variant="ghost" aria-label="Move up" disabled={index === 0 || busy} onClick={() => onMove(-1)}>
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button size="icon" variant="ghost" aria-label="Move down" disabled={last || busy} onClick={() => onMove(1)}>
            <ArrowDown aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </li>
  )
}
