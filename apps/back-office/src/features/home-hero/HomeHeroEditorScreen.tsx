import { useRef, useState, type ReactNode } from "react"

import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { ImagePlus, Trash2, X } from "lucide-react"

import { HERO_MIN_CONTRAST, OPERATING_CITY, type AdminHomeHeroSlideDTO, type HomeHeroLinkKind } from "@effy/shared-types"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
  ToggleGroup,
  ToggleGroupItem,
} from "@effy/design-system/ui"
import { ErrorState, useHeaderDetail } from "@effy/web-kit/console"
import { HomeHeroGlyph } from "@effy/web-kit/category-icon"
import { HomeHeroPoster } from "@effy/web-kit/home-hero"
import { Bone, Callout, DetailPageSkeleton, PageHeader, Panel, PanelSkeleton } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { LinkPicker } from "@/components/link-picker/LinkPicker"
import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { canManagePromotions } from "@/features/promotions/access"
import { Field } from "@/features/promotions/PromotionEditorScreen"
import { listPromotions } from "@/features/promotions/repo"

import {
  colourCheck,
  draftOf,
  EMPTY_DRAFT,
  GROUND_SWATCHES,
  heroError,
  inputOf,
  LIMITS,
  nowhereReason,
  posterOf,
  refusedFields,
  STATE_WORD,
  used,
  type HeroDraft,
  type HeroLinkDraft,
} from "./model"
import {
  homeHeroSlideQuery,
  useCreateSlide,
  useDeleteSlide,
  useRemovePicture,
  useUpdateSlide,
  useUploadPicture,
} from "./queries"

const BACK = { label: "Home hero", link: { to: "/home-hero" as const } }

/** 126: one slide - its words, where it leads, its colour, picture and schedule, beside a phone showing it as shoppers will. */
export function HomeHeroEditorScreen({ slideId }: { slideId?: string }) {
  const q = useQuery({ ...homeHeroSlideQuery(slideId ?? ""), enabled: Boolean(slideId) })
  useTourPage("home-hero-slide", { status: slideId ? tourStatus(q) : "ready" })
  // Held here, not in the form: a refused save re-reads the slide, which starts the form again - the reason must survive it.
  const [error, setError] = useState<string | null>(null)
  if (slideId && q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (slideId && !q.data) return <EditorSkeleton />
  // A new version (saved here, or by someone else) starts the form again from what is stored.
  return <Editor key={q.data ? `${q.data.id}:${q.data.version}` : "new"} current={q.data ?? null} error={error} setError={setError} />
}

function Editor({
  current,
  error,
  setError,
}: {
  current: AdminHomeHeroSlideDTO | null
  error: string | null
  setError: (e: string | null) => void
}) {
  const navigate = useNavigate()
  const canManage = canManagePromotions(useSessionRoles())
  const create = useCreateSlide()
  const update = useUpdateSlide(current?.id ?? "")
  const del = useDeleteSlide()
  const [d, setD] = useState<HeroDraft>(current ? draftOf(current) : EMPTY_DRAFT)
  const [bad, setBad] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const [appearance, setAppearance] = useState<"light" | "dark">("light")
  useHeaderDetail(current ? current.headline : "New slide")
  const set = <K extends keyof HeroDraft>(k: K, v: HeroDraft[K]) => setD((x) => ({ ...x, [k]: v }))
  const colour = colourCheck(d.ground)
  const busy = create.isPending || update.isPending
  const title = current ? "Edit slide" : "New slide"

  async function save() {
    setError(null)
    setBad(new Set())
    try {
      const body = inputOf(d)
      const saved = current ? await update.mutateAsync({ ...body, version: current.version }) : await create.mutateAsync(body)
      if (!current) await navigate({ to: "/home-hero/$slideId", params: { slideId: saved.id } })
    } catch (err) {
      setError(heroError(err))
      setBad(refusedFields(err))
    }
  }

  if (!canManage) {
    return (
      <>
        <PageHeader back={BACK} title={title} />
        <p className="text-sm text-muted-foreground">Creating or changing a slide needs a manager or an administrator.</p>
      </>
    )
  }

  return (
    <>
      <PageHeader
        back={BACK}
        title={title}
        description="A few words, a colour and a picture. The design is always the same, so every slide looks right."
        meta={current ? <span>{STATE_WORD[current.state]}</span> : undefined}
        actions={
          current ? (
            <Button variant="outline" onClick={() => setDeleting(true)}>
              <Trash2 aria-hidden="true" />
              Delete slide
            </Button>
          ) : undefined
        }
      />
      {current?.state === "leads_nowhere" ? (
        <Callout tone="destructive" title="Not shown on Home">
          {nowhereReason(current)}
        </Callout>
      ) : null}

      <form
        className="ef-detail"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="ef-detail__main">
          <Panel tour="home-hero-slide.words" title="What shoppers read">
            <div className="space-y-5">
              <Counted id="hh-eyebrow" label="Short line on top (optional)" hint="Like “This week” or “New on Effy”." limit={LIMITS.eyebrow} value={d.eyebrow} invalid={bad.has("eyebrow")} onChange={(v) => set("eyebrow", v)} />
              <Counted id="hh-headline" label="Headline" hint="Up to three lines on a phone." limit={LIMITS.headline} value={d.headline} invalid={bad.has("headline")} onChange={(v) => set("headline", v)} />
              <Counted id="hh-supporting" label="Supporting line (optional)" limit={LIMITS.supporting} value={d.supporting} invalid={bad.has("supporting")} onChange={(v) => set("supporting", v)} />
            </div>
          </Panel>

          <Panel tour="home-hero-slide.link" title="Where it leads" description="Without a destination the slide has no button.">
            <HeroLinkField
              link={d.link}
              button={d.button}
              bad={bad}
              onLink={(link) => set("link", link)}
              onButton={(v) => set("button", v)}
            />
          </Panel>

          <Panel
            tour="home-hero-slide.colour"
            title="Colour"
            description={`Any colour. The words turn white or dark by themselves; a colour on which neither reaches ${HERO_MIN_CONTRAST} : 1 can't be used.`}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Suggested colours">
                {GROUND_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    aria-pressed={d.ground.toUpperCase() === c}
                    onClick={() => set("ground", c)}
                    className="size-9 rounded-md border aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-2"
                    style={{ background: c }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Input
                  aria-label="Colour"
                  aria-invalid={!colour.ok || bad.has("ground") || undefined}
                  className="w-36 font-mono"
                  value={d.ground}
                  maxLength={7}
                  onChange={(e) => set("ground", e.target.value)}
                />
                <input
                  type="color"
                  aria-label="Pick a colour"
                  className="h-11 w-14 cursor-pointer rounded-md border bg-transparent"
                  value={colour.ok ? d.ground.toLowerCase() : "#047857"}
                  onChange={(e) => set("ground", e.target.value.toUpperCase())}
                />
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  {colour.ok ? `${colour.ink === "light" ? "White" : "Dark"} words · ${colour.ratio} : 1` : null}
                </span>
              </div>
              {!colour.ok ? <p className="text-sm font-medium">{colour.reason}</p> : null}
            </div>
          </Panel>

          <Panel
            tour="home-hero-slide.picture"
            title="Picture"
            description="A PNG or WebP with a clear background, at least 800 pixels on its longer side, or an SVG. It sits beside the words, never under them; without one a glyph is drawn."
          >
            {current ? <PictureField slide={current} onError={setError} /> : <p className="text-sm text-muted-foreground">Save the slide first, then add its picture.</p>}
          </Panel>

          <Panel tour="home-hero-slide.when" title="When" description={`${OPERATING_CITY} time.`}>
            <div className="space-y-4">
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label="When it shows"
                value={d.when}
                onValueChange={(v) => v && set("when", v as HeroDraft["when"])}
              >
                <ToggleGroupItem value="always" className="px-3">Always</ToggleGroupItem>
                <ToggleGroupItem value="between" className="px-3">From – to</ToggleGroupItem>
              </ToggleGroup>
              {d.when === "between" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="hh-starts" label="From (optional)" invalid={bad.has("startsAt")}>
                    <Input id="hh-starts" type="datetime-local" value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
                  </Field>
                  <Field id="hh-ends" label="To (optional)" invalid={bad.has("endsAt")}>
                    <Input id="hh-ends" type="datetime-local" value={d.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
                  </Field>
                </div>
              ) : null}
              {d.when === "between" && d.endsAt && new Date(d.endsAt) <= new Date() ? (
                <p className="text-sm text-muted-foreground">This period is already over: the slide will be saved as ended.</p>
              ) : null}
            </div>
          </Panel>

          {error ? (
            <Callout tone="destructive" title={isStaleError(error) ? "This slide changed" : "That didn't work"}>
              {error}
            </Callout>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-5 py-3">
            <span className="text-sm text-muted-foreground">
              {current ? "Changes show on Home within a minute of saving." : "A new slide is added at the end of the order."}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => void navigate({ to: "/home-hero" })}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !colour.ok}>
                {current ? "Save changes" : "Create slide"}
              </Button>
            </div>
          </div>
        </div>

        <aside data-tour="home-hero-slide.preview" className="ef-detail__aside">
          <Panel title="As shoppers see it" description="The top of Home in the app, as you type.">
            <div className="space-y-3">
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label="Appearance"
                value={appearance}
                onValueChange={(v) => v && setAppearance(v as "light" | "dark")}
              >
                <ToggleGroupItem value="light" className="px-3">Light</ToggleGroupItem>
                <ToggleGroupItem value="dark" className="px-3">Dark</ToggleGroupItem>
              </ToggleGroup>
              <div className="overflow-hidden rounded-xl border" style={{ zoom: 0.82 }} aria-label="Preview" role="img">
                <HomeHeroPoster
                  slide={posterOf(d, current?.picture ?? null)}
                  size="phone"
                  appearance={appearance}
                  glyph={<HomeHeroGlyph glyph={posterOf(d, current?.picture ?? null).glyph} />}
                />
              </div>
            </div>
          </Panel>
        </aside>
      </form>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this slide?</AlertDialogTitle>
            <AlertDialogDescription>It leaves the top of Home at once, and its picture is deleted. This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                current &&
                del.mutate(
                  { id: current.id, version: current.version },
                  { onSuccess: () => void navigate({ to: "/home-hero" }), onError: (e) => setError(heroError(e)) },
                )
              }
            >
              Delete slide
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

const isStaleError = (words: string) => words.startsWith("Someone else changed this slide")

/** A words field that counts what is left of its limit. */
function Counted({
  id,
  label,
  hint,
  limit,
  value,
  invalid,
  onChange,
}: {
  id: string
  label: string
  hint?: string
  limit: number
  value: string
  invalid?: boolean
  onChange: (v: string) => void
}) {
  const n = used(value)
  return (
    <Field id={id} label={label} hint={hint} invalid={invalid || n > limit}>
      <div className="relative">
        <Input id={id} value={value} aria-invalid={invalid || n > limit || undefined} onChange={(e) => onChange(e.target.value)} className="pr-16" />
        <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-sm tabular-nums ${n > limit ? "font-medium text-destructive" : "text-muted-foreground"}`} aria-live="polite">
          {n}/{limit}
        </span>
      </div>
    </Field>
  )
}

const KIND_WORDS: Record<HomeHeroLinkKind | "none", string> = {
  none: "Nowhere",
  search: "Search",
  sale: "On sale",
  category: "An aisle",
  product: "A product",
  promotion: "A promotion",
}

function HeroLinkField({
  link,
  button,
  bad,
  onLink,
  onButton,
}: {
  link: HeroLinkDraft
  button: string
  bad: Set<string>
  onLink: (l: HeroLinkDraft) => void
  onButton: (v: string) => void
}) {
  return (
    <div className="space-y-4">
      <ToggleGroup
        type="single"
        variant="outline"
        aria-label="Where it leads"
        value={link.kind}
        onValueChange={(v) => v && onLink({ ...link, kind: v as HeroLinkDraft["kind"] })}
        className="flex-wrap"
      >
        {(Object.keys(KIND_WORDS) as (keyof typeof KIND_WORDS)[]).map((k) => (
          <ToggleGroupItem key={k} value={k} className="px-3">
            {KIND_WORDS[k]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {link.kind === "search" ? (
        <Counted id="hh-query" label="Search words (optional)" hint="Empty opens search, ready to type." limit={LIMITS.query} value={link.query} invalid={bad.has("link.query")} onChange={(v) => onLink({ ...link, query: v })} />
      ) : null}
      {link.kind === "sale" ? <p className="text-sm text-muted-foreground">A tap opens every product on sale.</p> : null}
      {link.kind === "category" || link.kind === "product" ? (
        <LinkPicker
          hideKinds
          value={{ kind: link.kind, category: link.category, product: link.product }}
          invalid={bad.has("link.categoryId") || bad.has("link.productId")}
          onChange={(v) => onLink({ ...link, category: v.category ? { id: v.category.id, name: v.category.name } : null, product: v.product })}
        />
      ) : null}
      {link.kind === "promotion" ? (
        <PromotionChoice value={link.promotion} invalid={bad.has("link.promotionId")} onChange={(promotion) => onLink({ ...link, promotion })} />
      ) : null}

      {link.kind !== "none" ? (
        <Counted id="hh-button" label="Button" hint="Like “Warehouse fruit” or “See deals”." limit={LIMITS.button} value={button} invalid={bad.has("button")} onChange={onButton} />
      ) : null}
    </div>
  )
}

function PromotionChoice({
  value,
  invalid,
  onChange,
}: {
  value: { id: string; name: string } | null
  invalid?: boolean
  onChange: (v: { id: string; name: string } | null) => void
}) {
  const [q, setQ] = useState("")
  const found = useQuery({
    queryKey: ["back-office", "home-hero", "promotion-search", q],
    queryFn: () => listPromotions({ page: 1, pageSize: 8, q, state: "active" }),
    enabled: !value && q.trim().length >= 2,
  })
  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
        <span className="truncate">{value.name}</span>
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${value.name}`} onClick={() => onChange(null)}>
          <X aria-hidden="true" />
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <Input aria-label="Find a promotion" aria-invalid={invalid || undefined} placeholder="Find an active promotion by name" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="divide-y rounded-lg border empty:hidden">
        {(found.data?.items ?? []).map((p) => (
          <li key={p.id}>
            <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-row-hover" onClick={() => onChange({ id: p.id, name: p.name })}>
              {p.name}
              <span className="ml-2 text-muted-foreground">{p.gives}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

const ACCEPT = "image/png,image/webp,image/svg+xml"

function PictureField({ slide, onError }: { slide: AdminHomeHeroSlideDTO; onError: (e: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const upload = useUploadPicture(slide.id)
  const remove = useRemovePicture(slide.id)
  const busy = upload.isPending || remove.isPending
  const p = slide.picture
  return (
    <div className="flex flex-wrap items-center gap-4">
      <span className="grid size-24 place-items-center overflow-hidden rounded-md border" style={{ background: slide.ground }}>
        {p?.url ? <img src={p.url} alt="" className="size-20 object-contain" /> : <ImagePlus aria-hidden className="size-6 opacity-60" color="#fff" />}
      </span>
      <div className="space-y-2 text-sm">
        {p ? (
          <p className="text-muted-foreground">
            {p.kind === "vector" ? "SVG drawing" : `${p.width} × ${p.height}`}
            {p.kind === "vector" && !p.url ? " · copies being made - shoppers see the glyph until then" : null}
          </p>
        ) : (
          <p className="text-muted-foreground">No picture: the glyph is drawn.</p>
        )}
        <div className="flex gap-2">
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            aria-label="Choose a picture"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (input.current) input.current.value = ""
              if (!f) return
              onError(null)
              upload.mutate({ file: f, version: slide.version }, { onError: (err) => onError(heroError(err)) })
            }}
          />
          <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            {p ? "Replace picture" : "Add picture"}
          </Button>
          {p ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => remove.mutate(slide.version, { onError: (err) => onError(heroError(err)) })}>
              Remove
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function EditorSkeleton(): ReactNode {
  return (
    <DetailPageSkeleton
      back={BACK}
      description
      meta={1}
      actions={1}
      main={
        <>
          <PanelSkeleton title="What shoppers read" rows={3} />
          <PanelSkeleton title="Where it leads" rows={2} />
          <PanelSkeleton title="Colour" rows={2} />
        </>
      }
      aside={
        <PanelSkeleton title="As shoppers see it" description>
          <Bone kind="block" className="h-96" />
        </PanelSkeleton>
      }
    />
  )
}

