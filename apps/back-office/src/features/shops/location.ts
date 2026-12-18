import type { ShopLocationDTO } from "@effy/shared-types"

/** The Location field's helper line (134). */
export const LOCATION_HELP = "Paste as latitude, longitude - for example -37.8136, 144.9631"
export const LOCATION_OUTSIDE = "That location is outside Australia - check latitude and longitude are not swapped"

/** The service's bounds: Australia, so two swapped numbers are caught before they are saved. */
const LAT: readonly [number, number] = [-44, -10]
const LNG: readonly [number, number] = [112, 154]

/** "-37.813600, 144.963100" → "-37.8136, 144.9631": what the field shows for a saved point. */
export function locationText(loc: ShopLocationDTO | null): string {
  return loc ? `${Number(loc.latitude)}, ${Number(loc.longitude)}` : ""
}

/**
 * What the person typed, read as a point. Empty is null (no location); anything that is not two decimal numbers, or a
 * point outside Australia, is a refusal in words.
 */
export function parseLocation(raw: string): { ok: true; value: ShopLocationDTO | null } | { ok: false; error: string } {
  const text = raw.trim()
  if (text === "") return { ok: true, value: null }
  const m = /^(-?\d{1,3}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(text)
  if (!m) return { ok: false, error: LOCATION_HELP }
  const lat = Number(m[1])
  const lng = Number(m[2])
  if (lat < LAT[0] || lat > LAT[1] || lng < LNG[0] || lng > LNG[1]) return { ok: false, error: LOCATION_OUTSIDE }
  return { ok: true, value: { latitude: lat.toFixed(6), longitude: lng.toFixed(6) } }
}
