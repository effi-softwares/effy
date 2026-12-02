// 126 Home hero's activity (104): every staff change to any slide, from admin.audit_log, in the one activity drawer.
import { activityFact, activityFactNumber, actionFallback, staffNameSql, type ActivityRow, type ActivitySource } from "@effy/edge-shared";

const WORDS: Record<string, string> = {
  "home_hero.created": "Slide created",
  "home_hero.updated": "Slide edited",
  "home_hero.deleted": "Slide deleted",
  "home_hero.hidden": "Slide hidden",
  "home_hero.shown": "Slide shown again",
  "home_hero.reordered": "Slides reordered",
  "home_hero.picture_set": "Picture set",
  "home_hero.picture_removed": "Picture removed",
};

const KIND_SQL = `CASE
  WHEN a.action LIKE 'home_hero.picture_%' THEN 'picture'
  WHEN a.action = 'home_hero.reordered' THEN 'order'
  WHEN a.action IN ('home_hero.hidden', 'home_hero.shown') THEN 'visibility'
  ELSE 'edit' END`;

/** The slide's headline as it is now, else as the log recorded it (a deleted slide). */
const headlineOf = (r: ActivityRow) => (r.facts?.current_headline as string | undefined) ?? activityFact(r, "headline");

function entry(r: ActivityRow) {
  const title = WORDS[r.action] ?? actionFallback(r.action);
  const slide = headlineOf(r);
  switch (r.action) {
    case "home_hero.created":
    case "home_hero.shown":
      return { title, detail: slide, tone: "primary" as const };
    case "home_hero.deleted":
    case "home_hero.hidden":
      return { title, detail: slide, tone: "problem" as const };
    case "home_hero.updated": {
      const changed = Array.isArray(r.facts?.changed) ? (r.facts.changed as unknown[]).filter((c) => typeof c === "string") : [];
      return { title, detail: [slide, changed.length > 0 ? `Changed: ${changed.join(", ")}` : null].filter(Boolean).join(" · ") || null };
    }
    case "home_hero.reordered": {
      const from = activityFactNumber(r, "from");
      const to = activityFactNumber(r, "to");
      return { title, detail: [slide, from && to ? `moved from ${from} to ${to}` : null].filter(Boolean).join(" · ") || null };
    }
    default:
      return { title, detail: slide };
  }
}

export function homeHeroActivitySource(): ActivitySource {
  return {
    sql: `
      SELECT a.id::text AS id, a.created_at AS at, ${KIND_SQL} AS kind, a.action,
             ${staffNameSql("a.actor_sub")} AS actor,
             concat_ws(' ', a.detail::text, s.headline) AS search_text,
             a.detail || jsonb_strip_nulls(jsonb_build_object('current_headline', s.headline)) AS facts
        FROM admin.audit_log a
        LEFT JOIN public.home_hero_slide s ON s.id = a.target_id
       WHERE a.target_type = 'home_hero_slide'`,
    args: [],
    actionWords: WORDS,
    entry,
  };
}
