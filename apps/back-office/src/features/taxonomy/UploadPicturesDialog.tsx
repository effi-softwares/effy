import { useEffect, useMemo, useRef, useState } from "react"

import { useQueryClient } from "@tanstack/react-query"
import { ImagePlus } from "lucide-react"

import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@effy/design-system/ui"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"

import { taxonomyErrorText } from "./errorText"
import type { Category } from "./model"
import {
  checkPicture,
  matchPictureFiles,
  MAX_PICTURE_FILES,
  PICTURE_ACCEPT,
  PICTURE_PROBLEM_WORDS,
  type PictureMatch,
  type PictureProblem,
} from "./pictures"
import { taxonomyKeys } from "./queries"
import * as repo from "./repo"

/** Uploads run this many at a time: quick, without flooding the connection. */
const AT_ONCE = 3

type RowState =
  | { kind: "checking" }
  | { kind: "ready" }
  | { kind: "skipped"; reason: string }
  | { kind: "uploading" }
  | { kind: "done" }
  | { kind: "failed"; reason: string }

interface Row extends PictureMatch {
  id: string
  preview: string
  state: RowState
}

const STATE_WORDS: Record<RowState["kind"], string> = {
  checking: "Checking",
  ready: "Ready",
  skipped: "Not uploaded",
  uploading: "Uploading",
  done: "Uploaded",
  failed: "Failed",
}

/** Why a matched or unmatched file won't be uploaded, before its pixels are read. */
function matchReason(m: PictureMatch): string | null {
  if (!m.category) return `No category has the key “${m.key}”.`
  if (m.duplicate) return "Another file is for the same category."
  return null
}

/**
 * 127: many category pictures at once. Each file is matched to the active category whose key is its name (`bakery.png`),
 * checked in the browser (PNG or WebP, at least 512 px, a clear background), shown on a light and a dark ground, and uploaded
 * three at a time through the same presign → upload → save as the General tab's single picture. The server checks each again.
 */
export function UploadPicturesDialog({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [rows, setRows] = useState<Row[]>([])
  const [running, setRunning] = useState(false)
  const [finished, setFinished] = useState(false)
  const [tooMany, setTooMany] = useState(false)
  const [dragging, setDragging] = useState(false)
  const previews = useRef<string[]>([])

  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const patch = (id: string, state: RowState) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, state } : r)))

  function choose(list: FileList | null) {
    if (!list || running) return
    previews.current.forEach((u) => URL.revokeObjectURL(u))
    const files = [...list].slice(0, MAX_PICTURE_FILES)
    setTooMany(list.length > MAX_PICTURE_FILES)
    setFinished(false)
    const next: Row[] = matchPictureFiles(files, categories).map((m, i) => {
      const reason = matchReason(m)
      return {
        ...m,
        id: `${i}:${m.file.name}`,
        preview: URL.createObjectURL(m.file),
        state: reason ? { kind: "skipped", reason } : { kind: "checking" },
      }
    })
    previews.current = next.map((r) => r.preview)
    setRows(next)
    for (const row of next) {
      if (row.state.kind !== "checking") continue
      void checkPicture(row.file).then((problem: PictureProblem | null) =>
        patch(row.id, problem ? { kind: "skipped", reason: PICTURE_PROBLEM_WORDS[problem] } : { kind: "ready" }),
      )
    }
  }

  async function uploadAll() {
    const queue = rows.filter((r) => r.state.kind === "ready")
    setRunning(true)
    const work = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        patch(row.id, { kind: "uploading" })
        try {
          const imageKey = await repo.uploadCategoryImage(row.category!.id, row.file)
          await repo.updateCategory(row.category!.id, { imageKey })
          patch(row.id, { kind: "done" })
        } catch (err) {
          patch(row.id, { kind: "failed", reason: taxonomyErrorText(err) })
        }
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, work))
    await qc.invalidateQueries({ queryKey: taxonomyKeys.all })
    setRunning(false)
    setFinished(true)
  }

  const count = (kind: RowState["kind"]) => rows.filter((r) => r.state.kind === kind).length
  const ready = count("ready")
  const checking = count("checking")

  const columns = useMemo<EffyColumnDef<Row>[]>(
    () => [
      {
        id: "picture",
        header: "Picture",
        cell: ({ row }) => (
          <div className="flex gap-1.5">
            {/* The same picture on a light and a dark ground: a cut-out reads on both. */}
            <span className="grid size-14 place-items-center rounded-md border border-border bg-white p-1">
              <img src={row.original.preview} alt="" className="size-full object-contain" />
            </span>
            <span className="dark grid size-14 place-items-center rounded-md border border-border bg-muted p-1">
              <img src={row.original.preview} alt="" className="size-full object-contain" />
            </span>
          </div>
        ),
        meta: { label: "Picture", phone: "full" },
      },
      {
        id: "category",
        header: "Category",
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate font-medium">{row.original.category?.name ?? row.original.file.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {row.original.category ? row.original.path : row.original.file.name}
            </p>
            {row.original.category?.imageUrl && row.original.state.kind !== "done" ? (
              <p className="text-xs text-muted-foreground">Replaces its current picture</p>
            ) : null}
          </div>
        ),
        meta: { label: "Category", identifying: true },
      },
      {
        id: "state",
        header: "Result",
        cell: ({ row }) => {
          const s = row.original.state
          return (
            <div className="space-y-1">
              <Badge
                variant={
                  s.kind === "done" ? "success" : s.kind === "failed" ? "destructive" : s.kind === "skipped" ? "warning" : "secondary"
                }
              >
                {STATE_WORDS[s.kind]}
              </Badge>
              {s.kind === "skipped" || s.kind === "failed" ? <p className="text-xs text-muted-foreground">{s.reason}</p> : null}
            </div>
          )
        },
        meta: { label: "Result", phone: "badge" },
      },
    ],
    [],
  )

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Upload pictures</DialogTitle>
          <DialogDescription>
            Name each file after its category’s key - bakery.png goes to Bakery. PNG or WebP with a clear background, at least
            512 pixels. A picture replaces the one a category already has.
          </DialogDescription>
        </DialogHeader>

        <label
          className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-6 text-center text-sm ${dragging ? "border-primary bg-muted" : "border-border"}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            choose(e.dataTransfer.files)
          }}
        >
          <ImagePlus aria-hidden="true" className="size-5 text-muted-foreground" />
          <span>
            <span className="font-medium text-primary">Choose pictures</span> or drop them here
          </span>
          <span className="text-xs text-muted-foreground">Up to {MAX_PICTURE_FILES} at a time</span>
          <input
            type="file"
            multiple
            accept={PICTURE_ACCEPT}
            className="sr-only"
            disabled={running}
            onChange={(e) => {
              choose(e.target.files)
              e.target.value = ""
            }}
          />
        </label>
        {tooMany ? (
          <p role="alert" className="text-sm text-destructive">
            Only the first {MAX_PICTURE_FILES} files are listed. Upload the rest next.
          </p>
        ) : null}

        {rows.length > 0 ? (
          <div className="max-h-[50vh] overflow-y-auto">
            <StaticTable columns={columns} rows={rows} getRowId={(r) => r.id} label="Pictures to upload" />
          </div>
        ) : null}

        <DialogFooter className="items-center sm:justify-between">
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {rows.length === 0
              ? ""
              : finished
                ? `${count("done")} uploaded, ${count("failed") + count("skipped")} not uploaded.`
                : checking > 0
                  ? `Checking ${checking} of ${rows.length}…`
                  : `${ready} of ${rows.length} ready to upload.`}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={running} onClick={onClose}>
              {finished ? "Done" : "Cancel"}
            </Button>
            {!finished ? (
              <Button type="button" disabled={running || checking > 0 || ready === 0} onClick={() => void uploadAll()}>
                {running ? "Uploading…" : `Upload ${ready} ${ready === 1 ? "picture" : "pictures"}`}
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
