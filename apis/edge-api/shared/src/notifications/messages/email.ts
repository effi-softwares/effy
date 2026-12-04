// 115: a back-office message by email - the ONE building of its email (research R1, R5), used by the notifications
// drain for every recipient and by the admin service's test send. The words are the inbox item's own; marketing kinds
// (offers, news) carry the unsubscribe link and the RFC 8058 one-click headers. Pure, so both callers and the tests share it.
import { customerWebUrlFor, fillFirstName, parseDestination, type CustomerDestination } from "@effy/shared-types";

import type { Queryable } from "../../lib/db";
import { emailCopySql, emailPictureAddress } from "../../lib/media-public";

export interface MessageEmail {
  to: string;
  recipientSub: string;
  /** The message id (the notification's entity id), for the unsubscribe count. Empty for a test. */
  messageId: string;
  category: string;
  title: string;
  body: string;
  destination: Record<string, unknown>;
  imageUrl: string | null;
}

/** The `message` template's data (@effy/emails): an important or direct message. */
export interface MessageEmailVars {
  title: string;
  preheader: string;
  paragraphs: { text: string }[];
  /** The picture's email JPEG; absent when it has none, or none yet (`emailImageOf`). */
  imageUrl?: string;
  buttonLabel: string;
  buttonUrl: string;
}

/** The `message-offer` template's data: offers and news, with what they said yes to and the way out. */
export interface MessageOfferVars extends MessageEmailVars {
  reason: string;
  unsubscribeUrl: string;
}

const MARKETING_REASON: Record<string, string> = { offers: "offers", news: "news" };

export function isMarketingCategory(category: string): boolean {
  return category in MARKETING_REASON;
}

/**
 * The email's parts: `offer` (sent as `message-offer`) for offers and news, else `vars` (sent as `message`). null for a
 * marketing email with no unsubscribe token: never sent without a way out. `emailImageUrl` is the picture's email JPEG.
 */
export function messageEmailVars(
  m: MessageEmail,
  r: { givenName: string | null; token: string | null },
  urls: { site: string; edge: string },
  emailImageUrl?: string,
): { vars: MessageEmailVars; offer?: MessageOfferVars; headers: { name: string; value: string }[] } | null {
  const marketing = isMarketingCategory(m.category);
  if (marketing && !r.token) return null;
  const destination = parseDestination("customer", JSON.stringify(m.destination)) as CustomerDestination | null;
  const body = fillFirstName(m.body, r.givenName);
  const paragraphs = body.split(/\n{2,}|\r?\n/).map((t) => t.trim()).filter(Boolean).map((text) => ({ text }));
  const query = marketing ? `t=${encodeURIComponent(r.token!)}${m.messageId ? `&m=${encodeURIComponent(m.messageId)}` : ""}` : "";
  const vars: MessageEmailVars = {
    title: m.title,
    // The preheader shows in a mail app's preview: the fallback, never the name.
    preheader: (fillFirstName(m.body, null).split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? m.title).slice(0, 120),
    paragraphs,
    ...(emailImageUrl ? { imageUrl: emailImageUrl } : {}),
    buttonLabel: "Open in Effy",
    buttonUrl: customerWebUrlFor(urls.site, destination),
  };
  return {
    vars,
    ...(marketing ? { offer: { ...vars, reason: MARKETING_REASON[m.category]!, unsubscribeUrl: `${urls.site}/email/unsubscribe?${query}` } } : {}),
    headers: marketing
      ? [
          { name: "List-Unsubscribe", value: `<${urls.edge}/customer/v1/email-unsubscribe?${query}>` },
          { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
        ]
      : [],
  };
}

/** The address bounces permanently or reported spam (038's record): no message email goes to it (115 FR-008). */
export async function isSuppressed(db: Queryable, address: string): Promise<boolean> {
  const row = (await db.query<{ state: string }>(`SELECT state FROM public.email_delivery_status WHERE address = $1`, [address])).rows[0];
  return row?.state === "undeliverable" || row?.state === "complained";
}

/** The customer's first name and unsubscribe token (null when none). */
export async function emailRecipientOf(db: Queryable, sub: string): Promise<{ givenName: string | null; token: string | null }> {
  const row = (await db.query<{ given_name: string | null; token: string | null }>(
    `SELECT given_name, email_unsubscribe_token AS token FROM public.customer WHERE cognito_sub = $1`,
    [sub],
  )).rows[0];
  return { givenName: row?.given_name?.trim() || null, token: row?.token ?? null };
}

/**
 * The email JPEG of a message's picture (mail programs cannot all show WebP), or undefined when it has none yet. The
 * picture's public address is `<media base>/<key>`; its copy is named only when `media_rendition.email_copy` says so.
 */
export async function emailImageOf(db: Queryable, imageUrl: string | null): Promise<string | undefined> {
  if (!imageUrl) return undefined;
  let key: string;
  try {
    key = decodeURIComponent(new URL(imageUrl).pathname.replace(/^\/+/, ""));
  } catch {
    return undefined;
  }
  const row = (await db.query<{ email_copy: boolean | null }>(`SELECT ${emailCopySql("$1")} AS email_copy`, [key])).rows[0];
  return emailPictureAddress(key, row?.email_copy, "wide");
}
