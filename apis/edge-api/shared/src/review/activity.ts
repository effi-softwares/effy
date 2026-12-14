// Settings › Review access's log (104): what was turned on and off, marked and unmarked, every new code and reset.
// Never a code: `review_access_change.detail` holds none.
import { isReviewSet, OPERATING_TZ, REVIEW_SETS, reviewAccount, type ReviewSlot } from "@effy/shared-types";

import { activityFact, staffNameSql, type ActivityRow, type ActivitySource } from "../lib/activity";

const WORDS: Record<string, string> = {
  turned_on: "Turned review access on",
  end_changed: "Changed the end",
  turned_off: "Turned review access off",
  ended_by_date: "Review access ended",
  marked: "Marked",
  unmarked: "Unmarked",
  code_set: "Set a new driver code",
  demo_reset: "Reset the demo work for",
  history_reset: "Reset the history for",
  phone_code_set: "Set a new phone setup code",
  phones_removed: "Removed the review phones",
};

const KIND_SQL = `CASE WHEN c.kind IN ('turned_on', 'end_changed', 'turned_off', 'ended_by_date') THEN 'access'
                      WHEN c.kind IN ('marked', 'unmarked', 'code_set', 'phone_code_set', 'phones_removed') THEN 'account'
                      ELSE 'demo' END`;

/** "App Store" / "Google Play" (amendment B: every change belongs to one review set). */
function storeOf(r: ActivityRow): string | null {
  const set = activityFact(r, "set");
  return isReviewSet(set) ? REVIEW_SETS[set].store : null;
}

function entry(r: ActivityRow) {
  const title = WORDS[r.action] ?? r.action;
  const slot = activityFact(r, "slot") as ReviewSlot | null;
  const address = slot ? (reviewAccount(slot)?.address ?? slot) : null;
  const store = storeOf(r);
  const withStore = (detail: string | null) => [store, detail].filter((x): x is string => !!x).join(" · ") || null;
  // The last day review access is on, on Effy's clock (it ends at 23:59 that day).
  const ends = activityFact(r, "endsOn");
  switch (r.action) {
    case "turned_on":
      return { title, detail: withStore(ends ? `Until ${ends}` : null), tone: "primary" as const };
    case "end_changed":
      return { title, detail: withStore(ends ? `To ${ends}` : null) };
    case "ended_by_date":
      return { title, detail: withStore(ends ? `On ${ends}` : null) };
    case "turned_off":
    case "phone_code_set":
    case "code_set":
      return { title, detail: withStore(null) };
    case "phones_removed": {
      const n = activityFact(r, "count");
      return { title, detail: withStore(n ? `${n} phone${n === "1" ? "" : "s"}, when review access ended` : null) };
    }
    default:
      return { title, detail: withStore(address) };
  }
}

export function reviewAccessActivitySource(): ActivitySource {
  return {
    sql: `
      SELECT c.id::text AS id, c.at, ${KIND_SQL} AS kind, c.kind AS action,
             CASE WHEN c.actor_sub IS NULL THEN 'Automatic' ELSE ${staffNameSql("c.actor_sub")} END AS actor,
             concat_ws(' ', c.kind, c.set_key, c.slot) AS search_text,
             jsonb_build_object('slot', c.slot, 'set', c.set_key, 'count', c.detail->>'count',
                                'endsOn', to_char(c.ends_at AT TIME ZONE '${OPERATING_TZ}', 'FMDD FMMonth YYYY')) AS facts
        FROM public.review_access_change c`,
    args: [],
    actionWords: WORDS,
    entry,
  };
}
