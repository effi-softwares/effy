"use client"

import clsx from "clsx"
import { Archive, Bell, CheckCheck, ChevronDown, CircleAlert, Coins, MessageCircle, Newspaper, Package, Settings, Tag, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useState } from "react"

import {
  customerWebPathFor,
  foldInbox,
  groupInboxByDay,
  INBOX_CATEGORIES,
  INBOX_SHORT_ROWS,
  inboxTimeLabel,
  isInboxCategory,
  type InboxItemDTO,
  type InboxPageDTO,
  type InboxThread,
} from "@effy/shared-types"

import { MARKETING_CONSENT } from "@effy/legal-content/consent"

import { btnClass } from "@/components/storefront/actions"
import { Dialog } from "@/components/ui/dialog"
import { RowsSkeleton } from "@/components/ui/skeletons"
import { capture } from "@/lib/telemetry"
import { toast } from "@effy/design-system/toast"

import { destinationOf, isMarketing, isMessage, openInboxItem } from "./openInboxItem"

const ICONS: Record<string, LucideIcon> = {
  package: Package,
  coins: Coins,
  tag: Tag,
  newspaper: Newspaper,
  "circle-alert": CircleAlert,
  "message-circle": MessageCircle,
}
const icon = (category: string): LucideIcon =>
  isInboxCategory(category) ? (ICONS[INBOX_CATEGORIES[category].icon] ?? Bell) : Bell

type Filter = "all" | "unread"
type InboxItem = InboxItemDTO


/**
 * The customer's notifications on the website (110 US6), at parity with the app except swipe: newest first, important
 * ones pinned, under their days on Effy's clock, with tabs for All, Unread and the kinds they have. Everything about one
 * order is one row (123): its newest word, the order number, and the earlier ones folded under it. A click records the
 * read and opens what it is about; archive takes the row off with Undo. Opening the page clears the bell. The server
 * renders the first page (and again on a live update); this loads more and acts.
 */
export function InboxView({ initial, filter, category }: { initial: InboxPageDTO | null; filter: Filter; category?: string }) {
  const router = useRouter()
  const [pinned, setPinned] = useState<InboxItemDTO[]>(initial?.pinned ?? [])
  const [items, setItems] = useState<InboxItemDTO[]>(initial?.items ?? [])
  const [cursor, setCursor] = useState<string | null>(initial?.nextCursor ?? null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [detail, setDetail] = useState<InboxItemDTO | null>(null)
  const categories = initial?.categories ?? []

  // A server re-render (a live update, a filter change) replaces what is shown.
  useEffect(() => {
    setPinned(initial?.pinned ?? [])
    setItems(initial?.items ?? [])
    setCursor(initial?.nextCursor ?? null)
  }, [initial])

  const newest = [...pinned, ...items].reduce<string | null>((n, i) => (!n || i.createdAt > n ? i.createdAt : n), null)

  // Opening the page is opening the inbox: everything shown is seen, once.
  const seenOnce = useRef(false)
  useEffect(() => {
    if (seenOnce.current || !initial) return
    seenOnce.current = true
    capture({ name: "inbox_opened", props: { surface: "web" } })
    if (newest) void post("/api/notifications/seen", { before: newest })
  }, [initial, newest])

  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = end.current
    if (!node || !cursor) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void loadMore()
    })
    io.observe(node)
    return () => io.disconnect()
  })

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    const q = new URLSearchParams({ cursor })
    if (filter !== "all") q.set("filter", filter)
    if (category) q.set("category", category)
    const res = await fetch(`/api/notifications?${q}`, { cache: "no-store" }).catch(() => null)
    if (res?.ok) {
      const page = (await res.json()) as InboxPageDTO
      setItems((now) => {
        const known = new Set(now.map((i) => i.id))
        return [...now, ...page.items.filter((i) => !known.has(i.id))]
      })
      setCursor(page.nextCursor)
    }
    setLoadingMore(false)
  }

  /** Opening a row reads everything said about its order so far, as the server records it (123 R3). */
  const markRead = (id: string) => {
    const at = new Date().toISOString()
    const opened = [...pinned, ...items].find((i) => i.id === id)
    const same = (i: InboxItemDTO) => i.id === id || (!!opened?.thread && i.thread === opened.thread && i.createdAt <= opened.createdAt)
    const read = (i: InboxItemDTO) => (same(i) && !i.readAt ? { ...i, readAt: at } : i)
    setPinned((p) => p.map(read))
    setItems((p) => p.map(read))
  }

  function open(item: InboxItemDTO) {
    openInboxItem(item, { push: (path) => router.push(path), showDetail: setDetail, markRead })
  }

  /** "Stop offers like this": a no from the inbox, with Undo (111 US6). */
  async function stopMarketing(item: InboxItem) {
    const category = item.category as "offers" | "news"
    setDetail(null)
    const answer = (granted: boolean) =>
      fetch("/api/notification-preferences", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consent: { [category]: granted }, via: "inbox", wordingVersion: MARKETING_CONSENT.version }),
      }).then((r) => r.ok, () => false)
    if (!(await answer(false))) {
      toast.error("We couldn't change that. Try again in Notification settings.")
      return
    }
    capture({ name: "offers_stopped_from_inbox", props: { category, surface: "web" } })
    toast.success(category === "news" ? "You won't get news from Effy any more" : "You won't get offers from Effy any more", {
      action: { label: "Undo", onClick: () => void answer(true) },
      duration: 5000,
    })
  }

  /** The whole row leaves - everything said about that order so far - and Undo brings back exactly those. */
  function archive(row: InboxThread<InboxItemDTO>) {
    const item = row.lead
    const gone = new Set([item, ...row.earlier].map((i) => i.id))
    const before = { pinned, items }
    const drop = (list: InboxItemDTO[]) => list.filter((i) => !gone.has(i.id))
    setPinned(drop)
    setItems(drop)
    capture({ name: "inbox_item_archived", props: { type: item.type, category: item.category } })
    void patch(item.id, true)
    toast.success("Notification archived", {
      duration: 5000,
      action: {
        label: "Undo",
        onClick: () => {
          const back = (was: InboxItemDTO[]) => (now: InboxItemDTO[]) => {
            const shown = new Set(now.map((i) => i.id))
            // What was there when it was archived, in its place, and whatever has arrived since.
            return [...now.filter((i) => !was.some((w) => w.id === i.id)), ...was.filter((w) => shown.has(w.id) || gone.has(w.id))].sort((x, y) =>
              y.createdAt.localeCompare(x.createdAt),
            )
          }
          setPinned(back(before.pinned))
          setItems(back(before.items))
          capture({ name: "inbox_archive_undone", props: { type: item.type, category: item.category } })
          void patch(item.id, false)
        },
      },
    })
  }

  function markAllRead() {
    if (!newest) return
    const at = new Date().toISOString()
    const read = (i: InboxItemDTO) => (i.readAt ? i : { ...i, readAt: at })
    setPinned((p) => p.map(read))
    setItems((p) => p.map(read))
    capture({ name: "inbox_marked_all_read" })
    void post("/api/notifications/read-all", { before: newest })
  }

  const anyUnread = [...pinned, ...items].some((i) => !i.readAt)
  const filtered = filter !== "all" || category !== undefined
  const chips = (Object.keys(INBOX_CATEGORIES) as (keyof typeof INBOX_CATEGORIES)[]).filter(
    (c) => INBOX_CATEGORIES[c].filterableBy.includes("customer") && categories.includes(c),
  )

  const rows = foldInbox(items)
  const short = cursor === null && rows.length + pinned.length <= INBOX_SHORT_ROWS

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Notifications</h2>
        <div className="-mr-3 flex items-center">
          {anyUnread ? (
            <button type="button" onClick={markAllRead} className={ICON_BUTTON} aria-label="Mark all read" title="Mark all read">
              <CheckCheck aria-hidden="true" className="size-5" />
            </button>
          ) : null}
          <Link href="/account/notifications/settings" className={ICON_BUTTON} aria-label="Notification settings" title="Notification settings">
            <Settings aria-hidden="true" className="size-5" />
          </Link>
        </div>
      </div>

      {filtered || !short ? (
        <nav aria-label="Show" className="mt-2 flex gap-6 overflow-x-auto border-b">
          <Tab href="/account/notifications" active={!filtered} label="All" />
          <Tab href="/account/notifications?filter=unread" active={filter === "unread"} label="Unread" mark={anyUnread} />
          {chips.map((c) => (
            <Tab key={c} href={`/account/notifications?category=${c}`} active={category === c} label={INBOX_CATEGORIES[c].label} />
          ))}
        </nav>
      ) : null}

      {initial === null ? (
        <p className="py-12 text-center text-muted-foreground">We couldn't load your notifications. Refresh the page to try again.</p>
      ) : pinned.length === 0 && items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-16 text-center">
          <Bell aria-hidden="true" className="size-6 text-muted-foreground" />
          <p className="font-medium">{filtered ? "Nothing here" : "You're all caught up"}</p>
          <p className="max-w-[40ch] text-sm text-muted-foreground">
            {filtered ? "No notifications match this filter." : "When there's news about an order or your points, we'll tell you here."}
          </p>
          {filtered ? (
            <Link href="/account/notifications" className="text-sm font-medium text-primary">
              Show all
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="space-y-6 pt-5">
          {pinned.length > 0 ? (
            <section aria-label="Important" className="space-y-2">
              {pinned.map((item) => (
                <div key={item.id} className="rounded-lg bg-muted px-3">
                  <Row row={{ lead: item, earlier: [] }} important onOpen={open} onArchive={archive} />
                </div>
              ))}
            </section>
          ) : null}
          {groupInboxByDay(rows.map((r) => ({ ...r, createdAt: r.lead.createdAt }))).map((g) => (
            <section key={g.heading} aria-label={g.heading}>
              <h3 className="text-sm font-medium text-muted-foreground">{g.heading}</h3>
              <ul className="mt-1">
                {g.items.map((row) => (
                  <li key={row.lead.id}>
                    <Row row={row} onOpen={open} onArchive={archive} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div ref={end} />
          {loadingMore ? <RowsSkeleton rows={2} media="round" /> : null}
          {!cursor && !loadingMore ? (
            <p className="text-center text-sm text-muted-foreground">That's everything from the last 6 months.</p>
          ) : null}
        </div>
      )}

      <Dialog open={detail !== null} onOpenChange={(o) => !o && setDetail(null)} title={detail?.title ?? ""}>
        {detail?.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Effy's public picture address, already sized at upload.
          <img src={detail.imageUrl} alt="" className="mb-4 aspect-video w-full rounded-md object-cover" />
        ) : null}
        {detail ? (
          <p className="mb-1 text-sm text-muted-foreground">
            {[isInboxCategory(detail.category) ? INBOX_CATEGORIES[detail.category].label : null, detail.endsLabel].filter(Boolean).join(" · ")}
          </p>
        ) : null}
        <p className="whitespace-pre-line">{detail?.body}</p>
        {detail && isMessage(detail.type) && !isMarketing(detail.category) && destinationOf(detail) ? (
          <div className="mt-4">
            <button
              type="button"
              className={btnClass("primary", "md")}
              onClick={() => {
                const d = destinationOf(detail)!
                setDetail(null)
                router.push(customerWebPathFor(d))
              }}
            >
              Open
            </button>
          </div>
        ) : null}
        {detail && isMarketing(detail.category) ? (
          <div className="mt-4 flex flex-wrap items-center gap-4">
            {destinationOf(detail) ? (
              <button
                type="button"
                className={btnClass("primary", "md")}
                onClick={() => {
                  const d = destinationOf(detail)!
                  setDetail(null)
                  router.push(customerWebPathFor(d))
                }}
              >
                See offer
              </button>
            ) : null}
            <button type="button" onClick={() => void stopMarketing(detail)} className="text-sm font-medium text-primary underline-offset-2 hover:underline">
              {detail.category === "news" ? MARKETING_CONSENT.stopNews : MARKETING_CONSENT.stopOffers}
            </button>
          </div>
        ) : null}
      </Dialog>
    </section>
  )
}

const ICON_BUTTON = "inline-flex size-11 items-center justify-center rounded-md text-foreground hover:bg-muted"

function Tab({ href, active, label, mark = false }: { href: string; active: boolean; label: string; mark?: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "-mb-px inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 text-sm",
        active ? "border-foreground font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
      {mark ? <span aria-hidden="true" className="size-1.5 rounded-full bg-primary-fill" /> : null}
    </Link>
  )
}

/** One row: the newest word about a thing, and the earlier ones folded under it. Unread if any of them is. */
function Row({
  row,
  important = false,
  onOpen,
  onArchive,
}: {
  row: InboxThread<InboxItemDTO>
  important?: boolean
  onOpen: (i: InboxItemDTO) => void
  onArchive: (row: InboxThread<InboxItemDTO>) => void
}) {
  const [unfolded, setUnfolded] = useState(false)
  const listId = useId()
  const { lead: item, earlier } = row
  const Icon = icon(item.category)
  const unread = !item.readAt || earlier.some((e) => !e.readAt)
  const meta = [item.orderNumber ? `Order ${item.orderNumber}` : null, item.endsLabel].filter(Boolean).join(" · ")
  return (
    <div className="group relative">
      <button type="button" onClick={() => onOpen(item)} className="flex w-full items-start gap-4 rounded-md py-3 pr-12 text-left hover:bg-muted/50">
        <span
          className={clsx(
            "relative grid size-10 shrink-0 place-items-center",
            important ? "rounded-full bg-foreground text-background" : "rounded-full bg-muted text-muted-foreground",
          )}
        >
          {item.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- Effy's public picture address, already sized at upload.
            <img src={item.imageUrl} alt="" className="size-10 rounded-md object-cover" />
          ) : (
            <Icon aria-hidden="true" className="size-5" />
          )}
          {unread ? <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-primary-fill ring-2 ring-background" /> : null}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline justify-between gap-3">
            <span className={clsx("min-w-0 truncate", unread ? "font-semibold" : "font-medium")}>
              {unread ? <span className="sr-only">Unread: </span> : null}
              {item.title}
            </span>
            <span className="shrink-0 text-sm text-muted-foreground">{inboxTimeLabel(item.createdAt)}</span>
          </span>
          <span className="line-clamp-2 text-sm text-muted-foreground">{item.body}</span>
          {meta ? <span className="text-sm text-muted-foreground">{meta}</span> : null}
        </span>
      </button>
      <button
        type="button"
        onClick={() => onArchive(row)}
        className="absolute top-2 right-0 inline-flex size-11 items-center justify-center rounded-md text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        aria-label={`Archive “${item.title}”`}
        title="Archive"
      >
        <Archive aria-hidden="true" className="size-4" />
      </button>
      {earlier.length > 0 ? (
        <div className="pr-12 pb-2 pl-14">
          <button
            type="button"
            aria-expanded={unfolded}
            aria-controls={listId}
            onClick={() => setUnfolded((u) => !u)}
            className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            {earlier.length === 1 ? "1 earlier update" : `${earlier.length} earlier updates`}
            <ChevronDown aria-hidden="true" className={clsx("size-4 transition-transform motion-reduce:transition-none", unfolded && "rotate-180")} />
          </button>
          {unfolded ? (
            <ul id={listId} className="mt-1 ml-1 border-l">
              {earlier.map((e) => (
                <li key={e.id} className="flex justify-between gap-3 py-1 pl-4 text-sm text-muted-foreground">
                  <span className="min-w-0">
                    {!e.readAt ? <span className="sr-only">Unread: </span> : null}
                    {e.title}
                  </span>
                  <span className="shrink-0">{inboxTimeLabel(e.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

async function post(path: string, body?: unknown): Promise<void> {
  await fetch(path, {
    method: "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => undefined)
}

async function patch(id: string, archived: boolean): Promise<void> {
  await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ archived }),
  }).catch(() => undefined)
}
