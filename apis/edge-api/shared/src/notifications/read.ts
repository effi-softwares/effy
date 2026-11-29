// Recording that a person opened a notification (109 FR-017). Used by each audience's read route.
//
// Matching on the subject AND the audience is the ownership check: another person's notification, or one addressed to
// the same person under another audience, is simply not found - never "forbidden", which would confirm it exists.
import type { NotificationAudience } from "@effy/shared-types";

import { pooled, type Queryable } from "../lib/db";
import { threadSql } from "./thread";

export interface ReadNotification {
  notificationId: string;
  /** The first read time; a repeat keeps it. */
  readAt: string;
  /** As stored. */
  destination: Record<string, string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isNotificationId(value: string | undefined | null): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * Read and seen, now (or as first recorded) - with everything said earlier about the same order or run (123 R3): opening
 * it is reading them. `null` when it is not this person's notification for this audience.
 */
export async function markRead(
  sub: string,
  audience: NotificationAudience,
  notificationId: string,
  db: Queryable = pooled,
): Promise<ReadNotification | null> {
  if (!sub || !isNotificationId(notificationId)) return null;
  const res = await db.query<{ id: string; read_at: Date; destination: Record<string, string> }>(
    `WITH target AS (
       SELECT t.id, t.created_at, ${threadSql("t")} AS thread
         FROM public.notification t WHERE t.id = $1 AND t.recipient_sub = $2 AND t.audience = $3
     ), changed AS (
       UPDATE public.notification n
          SET read_at = COALESCE(n.read_at, now()),
              seen_at = COALESCE(n.seen_at, n.read_at, now())
         FROM target t
        WHERE n.recipient_sub = $2 AND n.audience = $3
          AND (n.id = t.id
               OR (t.thread IS NOT NULL AND n.read_at IS NULL AND ${threadSql("n")} = t.thread AND (n.created_at, n.id) <= (t.created_at, t.id)))
        RETURNING n.id, n.read_at, n.destination
     )
     SELECT c.id::text AS id, c.read_at, c.destination FROM changed c JOIN target t ON t.id = c.id`,
    [notificationId, sub, audience],
  );
  const row = res.rows[0];
  if (!row) return null;
  return { notificationId: row.id, readAt: new Date(row.read_at).toISOString(), destination: row.destination };
}
