// Test-only: the schema as the migrations write it, for tests that hold a TypeScript list to the database's own copy.
// Not exported from the package (no index entry); imported by *.test.ts files only.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const migrations = resolve(dirname(fileURLToPath(import.meta.url)), "../../../db/migrations");

/** Every migration's Up section, oldest first, as one text. */
export function migrationsUp(): string {
  return readdirSync(migrations)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(resolve(migrations, f), "utf8").split(/--\s*\+goose Down/)[0] ?? "")
    .join("\n\n");
}

/** One SQL literal: NULL, a quoted string ('' unescaped), or the bare token. */
function literal(token: string): string | null {
  const t = token.trim();
  if (t === "NULL") return null;
  if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
  return t;
}

/** Splits `a, 'b, c', d` at the commas outside quotes. */
function splitTopLevel(list: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    if (c === "'") {
      if (quoted && list[i + 1] === "'") {
        cur += "''";
        i++;
        continue;
      }
      quoted = !quoted;
    }
    if (c === "," && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** The rows `INSERT INTO <table> (cols) VALUES (...);` statements write, one statement per row, by column name. */
export function insertedRows(sql: string, table: string): Record<string, string | null>[] {
  const escaped = table.replace(/\./g, "\\.");
  const re = new RegExp(`^INSERT INTO ${escaped} \\(([^)]*)\\) VALUES \\((.*)\\);$`, "gm");
  return [...sql.matchAll(re)].map((m) => {
    const cols = m[1]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const vals = splitTopLevel(m[2]!).map(literal);
    return Object.fromEntries(cols.map((c, i) => [c, vals[i] ?? null]));
  });
}

/** A text[] literal as Postgres prints it: `{a,"b c"}`. */
export function textArray(value: string | null): string[] {
  if (!value || value === "{}") return [];
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|([^,{}]+)/g;
  for (const m of value.matchAll(re)) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : m[2]!);
  return out;
}
