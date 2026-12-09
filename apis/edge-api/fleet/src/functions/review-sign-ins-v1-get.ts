import { json, logger, pooled } from "@effy/edge-shared";
import { readUses } from "@effy/edge-shared/review";
import { REVIEW_LIST_CAP, type ReviewCapped, type ReviewSignInRow } from "@effy/shared-types";

import { reviewHandler } from "../review/handler";
import { reviewDriverSubs } from "../review/repository";

/** Sign-ins with a review driver's code, newest first (the auth trigger's records, 90 days) - 129. */
export const handler = reviewHandler("read", async (_event, scope) => {
  const all: ReviewSignInRow[] = [];
  for (const d of await reviewDriverSubs(pooled)) {
    try {
      for (const u of await readUses(d.sub)) all.push({ slot: d.slot, at: u.at.toISOString(), app: "driver" });
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.name : "UnknownError", slot: d.slot }, "review: sign-ins unreadable");
      throw err;
    }
  }
  all.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const out: ReviewCapped<ReviewSignInRow> = { items: all.slice(0, REVIEW_LIST_CAP), capped: all.length > REVIEW_LIST_CAP };
  return json(200, out, scope);
});
