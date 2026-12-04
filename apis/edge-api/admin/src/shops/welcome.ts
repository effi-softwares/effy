// A shop sign-in made from back-office gets a welcome email (2026-12-04): the shop's manager when the shop is created, and
// each person added to its team. No code, no password, no link that signs in - only the shop console's address, which
// is REQUIRED (`SHOP_WEB_URL`, from Terraform's own output): never a guessed default. Never fails the change.
import { logger } from "@effy/edge-shared";
import { sendEmail } from "@effy/emails/send";

import type { ShopRole } from "./types";

/** As back-office's roster says them. */
export const SHOP_ROLE_WORDS: Record<ShopRole, string> = { shop_manager: "Shop manager", shop_staff: "Shop staff" };

export function shopWebUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.SHOP_WEB_URL;
  if (!url) throw new Error("SHOP_WEB_URL is not set (SSM /effy/<env>/web/shop_url)");
  return url;
}

export async function sendShopWelcome(to: string, person: { name: string; shopName: string; role: ShopRole }): Promise<void> {
  try {
    await sendEmail(
      "shop-welcome",
      { firstName: person.name.trim().split(/\s+/)[0] || "there", shopName: person.shopName, role: SHOP_ROLE_WORDS[person.role], shopUrl: shopWebUrl() },
      { to, audience: "shop" },
      logger,
    );
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, "shops: welcome email not sent");
  }
}
