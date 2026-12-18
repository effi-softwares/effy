import { upsertOnContact } from "./repository";
import type { ShopStaffRecord } from "./types";

/** Records the operator and returns the platform's record. */
export async function recordAndLoad(
  sub: string,
  email: string | null,
  tokenRoles: readonly string[],
): Promise<ShopStaffRecord> {
  return upsertOnContact(sub, email, tokenRoles);
}
