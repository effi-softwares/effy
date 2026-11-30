// What happened to one Effy phone (104): registering, renaming, removing - and PINs that locked on it.
import { actionFallback, activityFact, staffNameSql, type ActivityRow, type ActivitySource } from "../lib/activity";

const WORDS: Record<string, string> = {
  "phone.registered": "Set up as an Effy phone",
  "phone.renamed": "Renamed",
  "phone.removed": "Removed",
  "driver.pin_locked": "PIN locked after 5 wrong tries",
};

const REASONS: Record<string, string> = { lost: "Lost or stolen", retired: "Broken or retired", other: "Something else" };

function entry(r: ActivityRow) {
  const title = WORDS[r.action] ?? actionFallback(r.action);
  switch (r.action) {
    case "phone.registered":
      return { title, detail: activityFact(r, "name"), tone: "done" as const };
    case "phone.renamed": {
      const from = activityFact(r, "from");
      const to = activityFact(r, "to");
      return { title, detail: from && to ? `${from} to ${to}` : null };
    }
    case "phone.removed": {
      const reason = activityFact(r, "reason");
      return { title, detail: reason ? (REASONS[reason] ?? reason) : null, tone: "problem" as const };
    }
    case "driver.pin_locked":
      return { title, detail: activityFact(r, "driverName"), tone: "problem" as const };
    default:
      return { title };
  }
}

export function phoneActivitySource(phoneId: string): ActivitySource {
  return {
    sql: `
      SELECT a.id::text AS id, a.created_at AS at, CASE WHEN a.target_type = 'driver' THEN 'pin' ELSE 'phone' END AS kind, a.action,
             ${staffNameSql("a.actor_sub")} AS actor,
             concat_ws(' ', a.detail::text, d.name) AS search_text,
             a.detail || jsonb_build_object('driverName', d.name) AS facts
        FROM admin.audit_log a
        LEFT JOIN public.driver d ON a.target_type = 'driver' AND d.id = a.target_id
       WHERE (a.target_type = 'shared_phone' AND a.target_id = $1::uuid)
          OR (a.target_type = 'driver' AND a.action = 'driver.pin_locked' AND a.detail->>'phoneId' = $1::text)`,
    args: [phoneId],
    actionWords: WORDS,
    entry,
  };
}
