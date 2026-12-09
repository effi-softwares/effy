// `make seed-products` (129): loads ONE product list into several shops, through the import's own steps - the same
// `check` (every row judged by its aisle's form, pictures fetched with `fetchPicture` and staged privately) and `create`
// (each product through `insertProduct`, the one writer, its pictures promoted so the media worker makes their copies)
// that back-office › Products › Import runs. Only the queue is skipped: the steps run here, one shop after another.
//
// The list's `Shop` column names a supplier GROUP (NTH01, PTM01, BRU01 - db/seeds/shops_dev.json); SHOPS maps each group to a real shop code, so
// one file serves every environment. Safe to run again: a product whose SKU the shop already has is reported and left.
//
// Each product it creates goes on sale at once (the import's own `completeIfReady`) and is given stock. A new size starts
// counted at zero, so nothing could be bought: about nine in ten products receive a delivery (5-120 of each size) and
// one in ten stays sold out - chosen from the SKU, so a re-run picks the same. A delivery is written as `setCount` writes
// it: the count and one `received` movement. A product that could not go on sale is listed with what it lacks.
//
// Run by scripts/seed-products.sh (which supplies the database and bucket from SSM), never by hand.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

import { pooled, withTransaction } from "@effy/edge-shared";
import { completenessIssues } from "@effy/edge-shared/catalog";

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
  if (shopCol < 0) fail('the list needs a "Shop" column (a supplier group such as NTH01)');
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

  // Food with no allergens says "None" - a value staff add to the library (back-office › Categories & attributes).
  if (head.some((c) => c.trim().toLowerCase() === "detail: allergens")) {
    const none = await pooled.query(
      `SELECT 1 FROM public.attribute_allowed_value v JOIN public.attribute_definition a ON a.id = v.attribute_definition_id
        WHERE a.name = 'Allergens' AND lower(v.label) = 'none'`,
    );
    if (none.rowCount === 0) fail('add the value "None" to the Allergens attribute in back-office › Categories & attributes first');
  }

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
    const productIds = [...new Set((await repo.readRows(importId)).filter((r) => r.result === "created" && r.product_id).map((r) => r.product_id!))];
    const { soldOut, counted, notOnSale } = await stockAndCheck(shop.id, productIds, actor.sub);
    console.log(`  stock: ${counted} products on the shelf, ${soldOut} sold out`);
    for (const p of notOnSale) console.log(`  NOT ON SALE  ${p.name}: needs ${p.missing.join(", ")}`);
    created += done?.created_count ?? 0;
    left += rows.length - (done?.created_count ?? 0);
  }
  console.log(`\nseed-products: ${created} rows created, ${left} not. Each shop's import is in back-office › Products › Imports.`);
  process.exit(0);
}

/** 0-99 from a SKU: the same on every run. */
function bucket(sku: string): number {
  return createHash("sha256").update(sku).digest().readUInt32BE(0) % 100;
}

/** Stock for the products just created, then which of them are not on sale and why. */
async function stockAndCheck(
  shopId: string,
  productIds: string[],
  actorSub: string,
): Promise<{ soldOut: number; counted: number; notOnSale: { name: string; missing: string[] }[] }> {
  let soldOut = 0;
  let counted = 0;
  const notOnSale: { name: string; missing: string[] }[] = [];
  for (const productId of productIds) {
    await withTransaction(async (tx) => {
      const variants = (
        await tx.query<{ id: string; sku: string | null }>(
          `SELECT v.id::text, v.sku FROM public.product_variant v
            WHERE v.product_id = $1 AND v.shop_id = $2 AND v.state <> 'removed' AND v.stock_tracked AND v.stock_on_hand = 0
              AND NOT EXISTS (SELECT 1 FROM public.stock_movement m WHERE m.variant_id = v.id)
            ORDER BY v.position FOR UPDATE OF v`,
          [productId, shopId],
        )
      ).rows;
      if (variants.length === 0) return;
      const out = bucket(variants[0]!.sku ?? productId) < 10;
      for (const v of out ? [] : variants) {
        const onHand = 5 + (bucket(`${v.sku ?? v.id}:count`) % 116);
        await tx.query(`UPDATE public.product_variant SET stock_on_hand = $2 WHERE id = $1`, [v.id, onHand]);
        await tx.query(
          `INSERT INTO public.stock_movement
             (product_id, variant_id, shop_id, quantity_delta, quantity_before, quantity_after, reason, actor_kind, actor_sub, note)
           VALUES ($1, $2, $3, $4, 0, $4, 'received', 'back_office', $5, 'make seed-products')`,
          [productId, v.id, shopId, onHand, actorSub],
        );
      }
      if (out) soldOut += 1;
      else counted += 1;
    });
    const p = (await pooled.query<{ name: string; status: string }>(`SELECT name, status FROM public.product WHERE id = $1`, [productId])).rows[0];
    if (p && p.status !== "active") notOnSale.push({ name: p.name, missing: await completenessIssues(pooled, productId) });
  }
  return { soldOut, counted, notOnSale };
}

main().catch((err) => {
  console.error("seed-products: failed -", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
