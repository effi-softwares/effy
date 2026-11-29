/**
 * 122: the list of erased accounts, kept apart from the database (`infra/envs/dev/erasure-ledger.tf`). Internal ids only:
 * it exists so that people already erased can be erased again after a database backup is restored, before the system is
 * opened (`make reapply-erasures`). Written once per account, before anything of theirs is deleted.
 */
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

export interface ErasureLedgerEntry {
  customerId: string;
  closureId: string;
  /** The date the customer was told, ISO. */
  eraseAfter: string;
}

/** `2026/12/<closure id>.json` - by the month it was due, so a retry writes the same object. */
export function ledgerKey(entry: ErasureLedgerEntry): string {
  return `${entry.eraseAfter.slice(0, 4)}/${entry.eraseAfter.slice(5, 7)}/${entry.closureId}.json`;
}

let cached: S3Client | null = null;

export async function writeErasureLedger(
  entry: ErasureLedgerEntry,
  s3: Pick<S3Client, "send"> = (cached ??= new S3Client({})),
): Promise<void> {
  const Bucket = process.env.ERASURE_LEDGER_BUCKET;
  if (!Bucket) throw new Error("erasure: ERASURE_LEDGER_BUCKET is not set");
  // Field by field, so nothing else a caller holds can travel.
  const body = JSON.stringify({ customerId: entry.customerId, closureId: entry.closureId, eraseAfter: entry.eraseAfter });
  await s3.send(new PutObjectCommand({ Bucket, Key: ledgerKey(entry), Body: body, ContentType: "application/json" }));
}

/** null for anything that isn't a ledger object. */
export function parseLedgerEntry(raw: string): ErasureLedgerEntry | null {
  try {
    const o = JSON.parse(raw) as Partial<ErasureLedgerEntry>;
    const uuid = /^[0-9a-f-]{36}$/;
    if (!uuid.test(o.customerId ?? "") || !uuid.test(o.closureId ?? "") || Number.isNaN(Date.parse(o.eraseAfter ?? ""))) return null;
    return { customerId: o.customerId!, closureId: o.closureId!, eraseAfter: o.eraseAfter! };
  } catch {
    return null;
  }
}
