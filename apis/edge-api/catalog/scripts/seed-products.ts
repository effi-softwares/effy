// `make seed-products` (129): loads ONE product list into several shops, through the import's own steps - the same
// `check` (every row judged by its aisle's form, pictures fetched with `fetchPicture` and staged privately) and `create`
// (each product through `insertProduct`, the one writer, its pictures promoted so the media worker makes their copies)
// that back-office › Products › Import runs. Only the queue is skipped: the steps run here, one shop after another.
//
// The list's `Shop` column names a supplier GROUP (FRESH, CHILLED, PANTRY); SHOPS maps each group to a real shop code, so
// one file serves every environment. Safe to run again: a product whose SKU the shop already has is reported and left.
//
// Run by scripts/seed-products.sh (which supplies the database and bucket from SSM), never by hand.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { pooled, withTransaction } from "@effy/edge-shared";

import * as repo from "../src/imports/repository";
import { readHeader } from "../src/imports/rows";
import { check, create } from "../src/imports/worker";

/** RFC 4180: quoted fields, doubled quotes, commas and newlines inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length > 0) { row.push(field); if (row.some((x) => x !== "")) rows.push(row); }
  return rows;
}

function fail(message: string): never {
  console.error(`seed-products: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const [file] = process.argv.slice(2);
  if (!file) fail("usage: seed-products.ts <list.csv>");
  const shopsArg = process.env.SHOPS ?? "";
  const groups = new Map(
    shopsArg.split(/[\s,]+/).filter(Boolean).map((pair) => {
      const [g, code] = pair.split("=");
      if (!g || !code) fail(`SHOPS entries are GROUP=SHOPCODE, got "${pair}"`);
      return [g.toUpperCase(), code] as const;
    }),
  );
  const marginText = process.env.MARGIN ?? "percent:25";
  const [marginKind, marginValue] = marginText.split(":");
  if ((marginKind !== "percent" && marginKind !== "amount") || !marginValue || !/^\d+(\.\d+)?$/.test(marginValue)) {
    fail(`MARGIN is percent:<n> or amount:<n>, got "${marginText}"`);
  }

  const text = readFileSync(file, "utf8");
  const [head, ...body] = parseCsv(text);
  if (!head || body.length === 0) fail("the list has no rows");
  const shopCol = head.indexOf("Shop");
  if (shopCol < 0) fail('the list needs a "Shop" column (a supplier group such as FRESH)');
  const columns = head.filter((_, i) => i !== shopCol);
  const header = readHeader(columns);
  if ("problems" in header) fail(header.problems.join("; "));
  const keyCol = columns.indexOf("Product key");

  // Rows by group, keeping each row's number in the file (as an import names its rows).
  const byGroup = new Map<string, { rowNumber: number; cells: string[] }[]>();
  body.forEach((cells, i) => {
    const group = (cells[shopCol] ?? "").trim().toUpperCase();
    const rest = cells.filter((_, j) => j !== shopCol);
    while (rest.length < columns.length) rest.push("");
    byGroup.set(group, [...(byGroup.get(group) ?? []), { rowNumber: i + 2, cells: rest }]);
  });
  const unmapped = [...byGroup.keys()].filter((g) => !groups.has(g));
  if (unmapped.length > 0) fail(`no shop given for group(s) ${unmapped.join(", ")} - add them to SHOPS, e.g. SHOPS="${unmapped.map((g) => `${g}=<shop code>`).join(" ")}"`);

  // Whoever runs it is recorded as the importer: the first active back-office person (the break-glass admin).
  const actor = (
    await pooled.query<{ sub: string; name: string }>(
      `SELECT cognito_sub AS sub, name FROM admin.staff WHERE status = 'active' AND removed_at IS NULL ORDER BY created_at LIMIT 1`,
    )
  ).rows[0];
  if (!actor) fail("no active back-office person to record as the importer");

  const sha = createHash("sha256").update(text).digest("hex");
  let created = 0;
  let left = 0;
  for (const [group, rows] of byGroup) {
    const code = groups.get(group)!;
    const shop = (await pooled.query<{ id: string; name: string; status: string }>(`SELECT id::text, name, status FROM public.shop WHERE code = $1`, [code])).rows[0];
    if (!shop) fail(`no shop with code ${code} (group ${group})`);
    if (shop.status !== "active") fail(`shop ${code} is not active`);
    console.log(`\n${group} → ${shop.name} (${code}): ${rows.length} rows`);

    const importId = await withTransaction(async (tx) => {
      const id = await repo.insertImport(tx, {
        shopId: shop.id, fileName: `${basename(file)} (${group})`, sha, columns,
        margin: { kind: marginKind, value: marginValue }, createdBy: actor.sub,
        rows: rows.map((r) => ({ ...r, productKey: r.cells[keyCol]?.trim() || `row-${r.rowNumber}` })),
      });
      await repo.auditImport(tx, actor.sub, "product_import.created", id, { shopId: shop.id, fileName: basename(file), rows: rows.length, by: "make seed-products" });
      return id;
    });

    console.log("  checking rows and fetching pictures…");
    await check(importId);
    const checked = await repo.readImport(importId);
    const notReady = (await repo.readRows(importId)).filter((r) => r.result === "not_ready");
    for (const r of notReady) {
      for (const p of r.problems) console.log(`  not ready  row ${r.row_number} ${r.product_key}: ${p.column ? `${p.column} ` : ""}${p.message}`);
    }
    if (!checked || checked.ready_count === 0) {
      console.log("  nothing ready - nothing created");
      left += rows.length;
      continue;
    }
    await withTransaction(async (tx) => {
      if (!(await repo.moveState(tx, importId, "checked", "creating"))) fail("the import moved on its own - is another run going?");
      await repo.auditImport(tx, actor.sub, "product_import.create_asked", importId, { shopId: shop.id, ready: checked.ready_count });
    });
    console.log(`  creating ${checked.ready_count} ready rows…`);
    await create(importId);
    const done = await repo.readImport(importId);
    console.log(`  created ${done?.created_count ?? 0}; left out ${rows.length - (done?.created_count ?? 0)}`);
    created += done?.created_count ?? 0;
    left += rows.length - (done?.created_count ?? 0);
  }
  console.log(`\nseed-products: ${created} rows created, ${left} not. Each shop's import is in back-office › Products › Imports.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("seed-products: failed -", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
