// `make email-preview`: renders every fixture of every template, through the compiled module, into preview/ (gitignored)
// with an index page. Open preview/index.html in a browser; switch the OS to dark mode to see the dark palette.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { createEmails, type TemplateId } from "../templates/_generated/index.ts"

const root = join(import.meta.dirname, "..")
const out = join(root, "preview")
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const emails = createEmails({ productName: "Effy", supportEmail: "hello@effyshopping.com" }) as unknown as Record<
  string,
  { render(data: unknown): { subject: string; preheader: string; html: string; text: string } }
>
const camel = (id: string) => id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())

const rows: string[] = []
for (const id of readdirSync(join(root, "templates")).filter((d) => !d.startsWith("_")).sort()) {
  const def = (await import(pathToFileURL(join(root, "templates", id, "template.tsx")).href)).default as { fixtures: Record<string, unknown> }
  for (const [name, data] of Object.entries(def.fixtures)) {
    const r = emails[camel(id as TemplateId)]!.render(data)
    const file = `${id}.${name}`
    writeFileSync(join(out, `${file}.html`), r.html)
    writeFileSync(join(out, `${file}.txt`), `Subject: ${r.subject}\n\n${r.text}`)
    rows.push(`<tr><td><a href="${file}.html">${id}</a></td><td>${name}</td><td>${escape(r.subject)}</td><td><a href="${file}.txt">text</a></td><td>${Math.round(r.html.length / 1024)} KB</td></tr>`)
  }
}
writeFileSync(
  join(out, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>Effy emails</title><style>body{font:14px system-ui;margin:32px}td{padding:4px 12px 4px 0}</style><h1>Effy emails</h1><table>${rows.join("")}</table>`,
)
console.log(`${rows.length} previews in ${out}`)

function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
}
