import { useEffect, useRef, useState } from "react"

import { useQueryClient } from "@tanstack/react-query"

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
import { preparePicture, matchPictureFiles, MAX_PICTURE_FILES, PICTURE_ACCEPT, PICTURE_PROBLEM_WORDS, type PictureMatch } from "./pictures"
import { taxonomyKeys } from "./queries"
import * as repo from "./repo"

type State = "checking" | "ready" | "uploading" | "done" | "refused"

interface Row extends PictureMatch {
  id: string
  preview: string
  state: State
  reason?: string
}

const STATE_WORDS: Record<State, string> = {
  checking: "Checking",
  ready: "Ready",
  uploading: "Uploading",
  done: "Uploaded",
  refused: "Not uploaded",
}

/** The same picture on a light and a dark ground: a cut-out must read on both. */
export function PicturePreview({ src, className }: { src: string; className: string }) {
  return (
    <div className="flex gap-1.5">
      {["bg-white", "dark bg-muted"].map((ground) => (
        <span key={ground} className={`grid place-items-center rounded-md border border-border p-1 ${ground} ${className}`}>
          <img src={src} alt="" className="size-full object-contain" />
        </span>
      ))}
    </div>
  )
}

const COLUMNS: EffyColumnDef<Row>[] = [
  {
    id: "picture",
    header: "Picture",
    cell: ({ row }) => <PicturePreview src={row.original.preview} className="size-14" />,
    meta: { label: "Picture", phone: "full" },
  },
  {
    id: "category",
    header: "Category",
    cell: ({ row: { original: r } }) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{r.category?.name ?? r.file.name}</p>
        <p className="truncate text-xs text-muted-foreground">{r.category ? r.path : r.file.name}</p>
        {r.category?.imageUrl && r.state !== "done" ? (
          <p className="text-xs text-muted-foreground">Replaces its current picture</p>
        ) : null}
      </div>
    ),
    meta: { label: "Category", identifying: true },
  },
  {
    id: "state",
    header: "Result",
    cell: ({ row: { original: r } }) => (
      <div className="space-y-1">
        <Badge variant={r.state === "done" ? "success" : r.state === "refused" ? "warning" : "secondary"}>
          {STATE_WORDS[r.state]}
        </Badge>
        {r.reason ? <p className="text-xs text-muted-foreground">{r.reason}</p> : null}
      </div>
    ),
    meta: { label: "Result", phone: "badge" },
  },
]

/** 127: many category pictures at once - each file goes to the category whose key is its name, three uploads at a time. */
export function UploadPicturesDialog({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [rows, setRows] = useState<Row[]>([])
  const [tooMany, setTooMany] = useState(false)
  const [running, setRunning] = useState(false)
  const [finished, setFinished] = useState(false)

  const previews = useRef<string[]>([])
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const patch = (id: string, change: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...change } : r)))

  function choose(list: FileList | null) {
    if (!list) return
    setTooMany(list.length > MAX_PICTURE_FILES)
    setFinished(false)
    const next: Row[] = matchPictureFiles([...list].slice(0, MAX_PICTURE_FILES), categories).map((m, i) => {
      const reason = !m.category
        ? `No category has the key “${m.key}”.`
        : m.duplicate
          ? "Another file is for the same category."
          : undefined
      return { ...m, id: String(i), preview: URL.createObjectURL(m.file), state: reason ? "refused" : "checking", reason }
    })
    previews.current.forEach((u) => URL.revokeObjectURL(u))
    previews.current = next.map((r) => r.preview)
    setRows(next)
    for (const row of next.filter((r) => r.state === "checking")) {
      void preparePicture(row.file).then((ready) =>
        patch(row.id, typeof ready === "string" ? { state: "refused", reason: PICTURE_PROBLEM_WORDS[ready] } : { state: "ready", file: ready }),
      )
    }
  }

  async function uploadAll() {
    const queue = rows.filter((r) => r.state === "ready")
    setRunning(true)
    const work = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        patch(row.id, { state: "uploading" })
        try {
          await repo.updateCategory(row.category!.id, { imageKey: await repo.uploadCategoryImage(row.category!.id, row.file) })
          patch(row.id, { state: "done" })
        } catch (err) {
          patch(row.id, { state: "refused", reason: taxonomyErrorText(err) })
        }
      }
    }
    await Promise.all([work(), work(), work()])
    await qc.invalidateQueries({ queryKey: taxonomyKeys.all })
    setRunning(false)
    setFinished(true)
  }

  const count = (state: State) => rows.filter((r) => r.state === state).length
  const ready = count("ready")
  const checking = count("checking")

  return (
    <Dialog open onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Upload pictures</DialogTitle>
          <DialogDescription>
            Name each file after its category’s key - bakery.png goes to Bakery. PNG or WebP with a clear background, at least
            512 pixels, up to {MAX_PICTURE_FILES} at a time. Each is made small before it is sent, and replaces the one a category
            already has.
          </DialogDescription>
        </DialogHeader>

        <Button asChild variant="outline" className="w-fit" disabled={running}>
          <label>
            Choose pictures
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
        </Button>
        {tooMany ? (
          <p role="alert" className="text-sm text-destructive">
            Only the first {MAX_PICTURE_FILES} files are listed. Upload the rest next.
          </p>
        ) : null}

        {rows.length > 0 ? (
          <div className="max-h-[50vh] overflow-y-auto">
            <StaticTable columns={COLUMNS} rows={rows} getRowId={(r) => r.id} label="Pictures to upload" />
          </div>
        ) : null}

        <DialogFooter className="items-center sm:justify-between">
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {rows.length === 0
              ? ""
              : finished
                ? `${count("done")} uploaded, ${count("refused")} not uploaded.`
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
