// A route for tests (135): its run (today on Effy's clock, 13:00 unless said), a van and the route, in one call.
import { OPERATING_TZ } from "@effy/shared-types";

interface Db {
  query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }>;
}

let plates = 0;

/** A route for `driverId` in `status` (default started) on today's 13:00 run; returns its id and the run's. */
export async function routeFixture(
  db: Db,
  driverId: string,
  opts: { status?: "planned" | "started" | "finished" | "ended"; runTime?: string } = {},
): Promise<{ routeId: string; runId: string; vanId: string }> {
  const status = opts.status ?? "started";
  const run = (
    await db.query(
      `INSERT INTO public.delivery_run (run_date, run_time, status, planned_at)
       VALUES ((now() AT TIME ZONE '${OPERATING_TZ}')::date, $1::time, 'planned', now())
       ON CONFLICT (run_date, run_time) DO UPDATE SET status = 'planned', planned_at = COALESCE(public.delivery_run.planned_at, now())
       RETURNING id::text`,
      [opts.runTime ?? "13:00"],
    )
  ).rows[0].id as string;
  const van = (
    await db.query(
      `INSERT INTO public.vehicle (registration_plate, make, model, body_type, payload_kg, can_carry_chilled, can_carry_frozen)
       VALUES ($1, 'Toyota', 'HiAce', 'van', 800, true, true) RETURNING id::text`,
      [`TST${String(++plates).padStart(4, "0")}${Math.floor(Math.random() * 1e6)}`.slice(0, 12)],
    )
  ).rows[0].id as string;
  const route = (
    await db.query(
      `INSERT INTO public.route (run_id, number, driver_id, vehicle_id, status, start_kind, start_latitude, start_longitude,
                                 length_km, minutes, grams, started_at, finished_at, ended_at, ended_reason)
       VALUES ($1, (SELECT coalesce(max(number), 0) + 1 FROM public.route WHERE run_id = $1), $2, $3, $4, 'quarters', -37.826, 144.925,
               5, 30, 1000,
               CASE WHEN $4 IN ('started', 'finished') THEN now() END,
               CASE WHEN $4 = 'finished' THEN now() END,
               CASE WHEN $4 = 'ended' THEN now() END,
               CASE WHEN $4 = 'ended' THEN 'test' END)
       RETURNING id::text`,
      [run, driverId, van, status],
    )
  ).rows[0].id as string;
  return { routeId: route, runId: run, vanId: van };
}
