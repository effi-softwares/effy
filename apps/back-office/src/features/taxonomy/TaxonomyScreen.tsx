import { useMemo, useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"

import { ImagePlus } from "lucide-react"

import { Button, Card, CardContent, Tabs, TabsCount, TabsList, TabsTrigger } from "@effy/design-system/ui"
import { ErrorState } from "@effy/web-kit/console"
import { Bone, boneWidth, Loading, PageHeader } from "@effy/web-kit/patterns"
import { sessionQuery } from "@/features/auth/queries"

import { canManageTaxonomy } from "./access"
import { AttributeLibrary } from "./AttributeLibrary"
import { AddCategoryDialog, MoveCategoryDialog } from "./CategoryDialogs"
import { CategoryPanel } from "./CategoryPanel"
import { CategoryTree } from "./CategoryTree"
import { taxonomyErrorText } from "./errorText"
import { index, type Category } from "./model"
import { attributesQuery, treeQuery, useMoveCategory } from "./queries"
import { UploadPicturesDialog } from "./UploadPicturesDialog"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

/** Categories (tree left, the selected category right; stacked below 1024px) and the attribute library. */
export function TaxonomyScreen({ tab, categoryId }: { tab: "categories" | "attributes"; categoryId: string | null }) {
  const { data: session } = useQuery(sessionQuery)
  const roles = session?.status === "signed-in" ? session.identity.roles : []
  const canManage = canManageTaxonomy(roles)
  const tree = useQuery(treeQuery())
  useTourPage("taxonomy", { status: tourStatus(tree) })
  const attributes = useQuery(attributesQuery())
  const navigate = useNavigate()
  const [uploading, setUploading] = useState(false)

  const views = [
    { key: "categories" as const, label: "Categories", count: tree.data?.filter((c) => c.status === "active").length },
    {
      key: "attributes" as const,
      label: "Attributes",
      count: attributes.data?.filter((a) => a.status === "active").length,
    },
  ]

  return (
    <>
      <PageHeader
        title="Categories & attributes"
        description="The category tree warehouses file products in and customers browse, and the details each category asks for."
        actions={
          canManage && tab === "categories" && tree.data ? (
            <Button variant="outline" onClick={() => setUploading(true)}>
              <ImagePlus />
              Upload pictures
            </Button>
          ) : undefined
        }
      />
      {uploading && tree.data ? <UploadPicturesDialog categories={tree.data} onClose={() => setUploading(false)} /> : null}
      <div className="space-y-4">
        <Tabs value={tab} activationMode="manual">
          <TabsList data-tour="taxonomy.views" aria-label="Taxonomy views">
            {views.map((v) => (
              <TabsTrigger key={v.key} value={v.key} asChild>
                <Link
                  to="/taxonomy"
                  search={v.key === "attributes" ? { tab: "attributes" } : { category: categoryId ?? undefined }}
                  aria-current={v.key === tab ? "page" : undefined}
                >
                  {v.label}
                  {v.count !== undefined ? <TabsCount>{v.count}</TabsCount> : null}
                </Link>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {tab === "attributes" ? (
          <AttributeLibrary canManage={canManage} />
        ) : tree.isError ? (
          <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />
        ) : tree.isPending ? (
          <Loading label="Loading categories">
            <div className="grid gap-4 lg:grid-cols-[minmax(320px,2fr)_3fr]">
              <Card className="py-4">
                <CardContent className="flex flex-col gap-1 px-4">
                  {[0, 1, 1, 2, 2, 1, 0, 1, 0].map((depth, i) => (
                    <div key={i} className="flex h-9 items-center gap-2" style={{ paddingLeft: depth * 20 }}>
                      <Bone kind="small" className="size-4" />
                      <Bone className={`max-w-48 ${boneWidth(i)}`} />
                    </div>
                  ))}
                </CardContent>
              </Card>
              <Card className="py-4">
                <CardContent className="text-sm text-muted-foreground">
                  Choose a category to see its details, defaults and attributes.
                </CardContent>
              </Card>
            </div>
          </Loading>
        ) : (
          <Categories
            categories={tree.data}
            selectedId={categoryId}
            canManage={canManage}
            onSelect={(id) => void navigate({ to: "/taxonomy", search: { category: id }, replace: true })}
          />
        )}
      </div>
    </>
  )
}

function Categories({
  categories,
  selectedId,
  canManage,
  onSelect,
}: {
  categories: Category[]
  selectedId: string | null
  canManage: boolean
  onSelect: (id: string) => void
}) {
  const byId = useMemo(() => index(categories), [categories])
  const selected = selectedId ? byId.get(selectedId) : undefined
  const [adding, setAdding] = useState<{ parentId: string | null } | null>(null)
  const [moving, setMoving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const move = useMoveCategory()

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(320px,2fr)_3fr]">
      <Card className="py-4">
        <CardContent className="px-4">
          <CategoryTree
            categories={categories}
            selectedId={selectedId}
            canManage={canManage}
            onSelect={onSelect}
            onAdd={(parentId) => setAdding({ parentId })}
            onMoveTo={setMoving}
            onMove={(id, parentId, position) => {
              setError(null)
              move.mutate({ id, body: { parentId, position } }, { onError: (err) => setError(taxonomyErrorText(err)) })
            }}
          />
          {error ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>
      {selected ? (
        <CategoryPanel category={selected} categories={categories} canManage={canManage} />
      ) : (
        <Card className="py-4">
          <CardContent className="text-sm text-muted-foreground">
            Choose a category to see its details, defaults and attributes.
          </CardContent>
        </Card>
      )}
      {adding ? (
        <AddCategoryDialog
          parentId={adding.parentId}
          categories={categories}
          onClose={() => setAdding(null)}
          onCreated={onSelect}
        />
      ) : null}
      {moving ? <MoveCategoryDialog id={moving} categories={categories} onClose={() => setMoving(null)} /> : null}
    </div>
  )
}
