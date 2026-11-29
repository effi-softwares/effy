// 122: erasing people again after a database backup is restored, and (once) the label files 113 left behind. Pure of AWS:
// the ports are in reapply-erasures.ts. Runbook: docs/runbooks/restore-a-backup.md.
import { parseLedgerEntry, type ErasureLedgerEntry } from "@effy/edge-shared";

export interface Db {
  query<T>(sql: string, args?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
}

export interface LedgerPorts {
  /** Every object key under a month prefix (`2026/12/`). */
  listKeys: (prefix: string) => Promise<string[]>;
  readObject: (key: string) => Promise<string>;
  log: (line: string) => void;
}

/** `2026/11/`, `2026/12/`, … from the month of `since` to the month of `until`. */
export function monthPrefixes(since: Date, until: Date): string[] {
  const out: string[] = [];
  const at = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), 1));
  while (at <= until) {
    out.push(`${at.getUTCFullYear()}/${String(at.getUTCMonth() + 1).padStart(2, "0")}/`);
    at.setUTCMonth(at.getUTCMonth() + 1);
  }
  return out;
}

export async function readLedger(ports: LedgerPorts, since: Date, until: Date): Promise<ErasureLedgerEntry[]> {
  const out: ErasureLedgerEntry[] = [];
  for (const prefix of monthPrefixes(since, until)) {
    for (const key of await ports.listKeys(prefix)) {
      const entry = parseLedgerEntry(await ports.readObject(key));
      if (!entry) throw new Error(`${key} is not an erasure record - stop and look before going on`);
      out.push(entry);
    }
  }
  return out;
}

export interface ReapplyReport {
  /** Present and not erased: the backup brought them back. */
  back: string[];
  /** Already erased, or not in this database at all. */
  fine: number;
}

/** Which listed people this database holds un-erased. */
export async function findBack(db: Db, entries: readonly ErasureLedgerEntry[]): Promise<ReapplyReport> {
  const ids = [...new Set(entries.map((e) => e.customerId))];
  const r = await db.query<{ id: string }>(
    `SELECT id::text AS id FROM public.customer WHERE id = ANY($1::uuid[]) AND closure_state <> 'erased' ORDER BY id`,
    [ids],
  );
  return { back: r.rows.map((x) => x.id), fine: ids.length - r.rows.length };
}

/**
 * Marks them due now, with the last email already stamped, in one transaction; the hourly job erases them as usual
 * (every outside step of it is safe to repeat).
 */
export async function markDue(db: Db, customerIds: readonly string[]): Promise<void> {
  await db.query("BEGIN");
  try {
    for (const id of customerIds) {
      await db.query(`UPDATE public.customer SET closure_state = 'closing', updated_at = now() WHERE id = $1 AND closure_state <> 'erased'`, [id]);
      const live = await db.query(
        `UPDATE public.customer_closure_request
            SET erase_after = LEAST(erase_after, now() - interval '1 minute'), completion_email_at = COALESCE(completion_email_at, now()), updated_at = now()
          WHERE customer_id = $1 AND cancelled_at IS NULL`,
        [id],
      );
      if ((live.rowCount ?? 0) === 0) {
        // The backup is from before they asked: the request is made again, already due.
        await db.query(
          `INSERT INTO public.customer_closure_request (customer_id, erase_after, verification_method, completion_email_at)
           VALUES ($1, now() - interval '1 minute', 'email_code', now())`,
          [id],
        );
      }
    }
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  }
}

/** 113's label "deletes" left every older version: stored label keys no consignment points at any more. */
export async function orphanLabels(db: Db, storedKeys: readonly string[]): Promise<string[]> {
  const r = await db.query<{ label_key: string }>(`SELECT label_key FROM public.courier_consignment WHERE label_key = ANY($1::text[])`, [storedKeys]);
  const used = new Set(r.rows.map((x) => x.label_key));
  return storedKeys.filter((k) => !used.has(k));
}
