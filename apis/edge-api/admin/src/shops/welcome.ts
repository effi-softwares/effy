// The shop welcome email: to the manager when a shop is created, and to each person added to its team. No code, no
// password, no link that signs in. A failed send (a missing SHOP_WEB_URL included) is logged, never the change's failure.
import { logger } from "@effy/edge-shared";
import { sendEmail } from "@effy/emails/send";

import type { ShopRole } from "./types";

/** As back-office's roster says them. */
const ROLE_WORDS: Record<ShopRole, string> = { shop_manager: "Warehouse manager", shop_staff: "Warehouse staff" };

export async function sendShopWelcome(to: string, person: { name: string; shopName: string; role: ShopRole }): Promise<void> {
  await sendEmail(
    "shop-welcome",
    { firstName: person.name.split(/\s+/)[0] || "there", shopName: person.shopName, role: ROLE_WORDS[person.role], shopUrl: process.env.SHOP_WEB_URL ?? "" },
    { to, audience: "shop" },
    logger,
  );
}
