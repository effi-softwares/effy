// The S3 prefix every delivery proof is written under, shared by driver (writing) and fleet (reading).
// The media bucket also holds the catalogue and promotions, and the lifecycle rule archiving proof is
// scoped to this prefix; `proof-prefix.guard.test.ts` holds the two together.
export const PROOF_MEDIA_PREFIX = "proof";

/**
 * True when `key` is a proof upload slot for this drop, exactly as `presignUpload` makes one:
 * `proof/<dropId>/<32 hex>.<jpg|png|webp>`. A key for another drop, another prefix or a path trick is not.
 */
export function isProofKeyFor(dropId: string, key: string): boolean {
  const prefix = `${PROOF_MEDIA_PREFIX}/${dropId}/`;
  if (!key.startsWith(prefix)) return false;
  return /^[0-9a-f]{32}\.(jpg|png|webp)$/.test(key.slice(prefix.length));
}
