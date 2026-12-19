// 133: Coverage is one flat list of postcodes with their distances from the pricing point - add, import, remove, set a
// distance by hand, and check a postcode with the same answer checkout gives. No groups, no per-postcode switches.
import { offsetListPage, parseListQuery, pooled } from "@effy/edge-shared";
import { coverageForPostcode, normalizePostcode } from "@effy/edge-shared/delivery";
import { announce } from "@effy/edge-shared/live";
import type {
  AddCoveragePostcodesRequest, AddCoveragePostcodesResult, AustralianState, CoverageCheckDTO,
  CoverageCheckResultDTO, CoverageListDTO, CoveragePlaceSearchDTO, PatchCoveragePostcodesRequest,
} from "@effy/shared-types";

import { COVERAGE_LIST_SPEC } from "./coverage.list";
import * as repo from "./coverage.repository";

/** `code` becomes the problem's type. */
export class CoverageError extends Error {
  constructor(
    public readonly status: 400 | 404 | 409 | 422,
    public readonly code: string,
    message: string,
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CoverageError";
  }
}

const SEARCH_LIMIT = 20;
/** Catches a distance typed in metres. */
const MAX_KM = 5000;
/** An import of a long list goes in one request. */
const MAX_ADD = 500;

/** After commit; never throws. */
const changed = (): Promise<void> => announce([{ scope: "ops", kind: "coverage" }]);

function postcodeOf(input: unknown): string {
  const pc = typeof input === "string" ? normalizePostcode(input) : null;
  if (!pc) throw new CoverageError(400, "invalid_postcode", "a postcode is exactly four digits");
  return pc;
}

/** 0 to 5000 km, two decimals; null when it is not one. */
function kmOrNull(input: unknown): string | null {
  const n = typeof input === "string" && input.trim() !== "" ? Number(input) : typeof input === "number" ? input : Number.NaN;
  return Number.isFinite(n) && n >= 0 && n <= MAX_KM ? n.toFixed(2) : null;
}

/** The postcode list as a console list (103), with its totals. */
export async function list(qs: Readonly<Record<string, string | undefined>> | null | undefined): Promise<CoverageListDTO> {
  const req = parseListQuery(qs, COVERAGE_LIST_SPEC);
  const [page, totals] = await Promise.all([repo.listPostcodes(req), repo.totals()]);
  return {
    ...offsetListPage(page.rows.map((r) => ({ ...r, state: r.state as AustralianState | null })), req, page),
    counts: totals,
  };
}

export async function searchPlaces(q: string): Promise<CoveragePlaceSearchDTO> {
  const term = q.trim();
  if (term.length < 2) return { results: [] };
  const results = await repo.searchPlaces(term, SEARCH_LIMIT);
  return { results: results.map((r) => ({ ...r, state: r.state as AustralianState | null })) };
}

async function checkOne(postcode: string): Promise<CoverageCheckDTO> {
  const [coverage, place, listed] = await Promise.all([
    coverageForPostcode(pooled, postcode),
    repo.placesOf(postcode),
    repo.listedRow(postcode),
  ]);
  return {
    postcode,
    places: place.places,
    state: place.state as AustralianState | null,
    coverage: coverage.kind,
    reason: coverage.reason,
    distanceKm: coverage.distanceKm === null ? null : coverage.distanceKm.toFixed(2),
    distanceSource: listed?.distanceSource ?? null,
  };
}

/** One answer per postcode, from `coverageForPostcode`, so the checker says what checkout does. */
export async function check(q: string): Promise<CoverageCheckResultDTO> {
  const term = q.trim();
  if (/^[0-9]{4}$/.test(term)) return { matches: [await checkOne(term)] };
  if (term.length < 2 || /^[0-9]+$/.test(term)) throw new CoverageError(400, "invalid_query", "enter a four-digit postcode or a place name");
  const postcodes = await repo.postcodesForPlace(term, 10);
  return { matches: await Promise.all(postcodes.map(checkOne)) };
}

/**
 * Adds or imports postcodes. Never all-or-nothing for an import: what can be listed is listed, and every postcode that
 * cannot - malformed, unknown to the place data, or with no distance worked out and none entered - is reported.
 */
export async function addPostcodes(body: AddCoveragePostcodesRequest, sub: string): Promise<AddCoveragePostcodesResult> {
  if (!Array.isArray(body?.postcodes) || body.postcodes.length === 0 || body.postcodes.length > MAX_ADD) {
    throw new CoverageError(400, "invalid_request", `name between 1 and ${MAX_ADD} postcodes to add`);
  }
  const refused: AddCoveragePostcodesResult["refused"] = [];
  const wanted = new Map<string, string | null>();
  for (const item of body.postcodes) {
    const raw = typeof item?.postcode === "string" ? item.postcode : "";
    const pc = normalizePostcode(raw);
    if (!pc) {
      refused.push({ postcode: raw.trim(), why: "malformed" });
      continue;
    }
    const manual = item?.manualDistanceKm;
    const km = manual === null || manual === undefined || manual === "" ? null : kmOrNull(manual);
    if (manual !== null && manual !== undefined && manual !== "" && km === null) {
      throw new CoverageError(422, "distance_out_of_range", `a distance is between 0 and ${MAX_KM} km`, { maxKm: MAX_KM });
    }
    wanted.set(pc, km);
  }

  const facts = await repo.postcodeFacts([...wanted.keys()]);
  const alreadyListed: string[] = [];
  const toAdd: repo.NewPostcode[] = [];
  for (const [postcode, manualKm] of wanted) {
    const f = facts.get(postcode);
    if (!f?.known) refused.push({ postcode, why: "malformed" });
    else if (f.listed) alreadyListed.push(postcode);
    // 135 (FR-053): routes need the postcode's point; a postcode with none can't be listed, whatever its distance.
    else if (!f.located) refused.push({ postcode, why: "no_location" });
    // A person's distance wins, then the platform's; otherwise it cannot be listed.
    else if (manualKm !== null) toAdd.push({ postcode, distanceKm: manualKm, source: "manual" });
    else if (f.computedKm !== null) toAdd.push({ postcode, distanceKm: f.computedKm, source: "computed" });
    else refused.push({ postcode, why: "no_distance" });
  }
  // One postcode asked for and refused for having no place: said as the one refusal (422 postcode_location_unknown).
  if (wanted.size === 1 && refused.length === 1 && refused[0]!.why === "no_location") {
    throw new CoverageError(422, "postcode_location_unknown", "Effy has no location for that postcode, so a driver's route can't reach it");
  }
  const added = toAdd.length === 0 ? [] : await repo.addPostcodes(toAdd, sub);
  if (added.length > 0) await changed();
  // Listed by someone else meanwhile: "already listed", not an error.
  return { added, alreadyListed: [...alreadyListed, ...toAdd.map((t) => t.postcode).filter((p) => !added.includes(p))], refused };
}

export async function removePostcode(postcode: string, sub: string): Promise<void> {
  if (!(await repo.removePostcode(postcodeOf(postcode), sub))) throw new CoverageError(404, "not_listed", "that postcode is not on the list");
  await changed();
}

/** Sets one postcode's distance by hand, or back to the computed one. */
export async function patchPostcodes(body: PatchCoveragePostcodesRequest, sub: string): Promise<void> {
  if (!Array.isArray(body?.postcodes) || body.postcodes.length !== 1 || !body.distance) {
    throw new CoverageError(400, "invalid_request", "a distance is set for one postcode at a time");
  }
  const postcode = postcodeOf(body.postcodes[0]);
  let change: repo.DistanceChange;
  if (body.distance.source === "manual") {
    const km = kmOrNull(body.distance.km);
    if (km === null) throw new CoverageError(422, "distance_out_of_range", `a distance is between 0 and ${MAX_KM} km`, { maxKm: MAX_KM });
    change = { source: "manual", km };
  } else {
    change = { source: "computed" };
  }
  const res = await repo.setDistance(postcode, change, sub);
  if (res === "not_listed") throw new CoverageError(404, "not_listed", "that postcode is not on the list");
  if (res === "not_computable") {
    throw new CoverageError(409, "distance_not_computable", "no place in this postcode has a known location, so its distance cannot be worked out");
  }
  await changed();
}
