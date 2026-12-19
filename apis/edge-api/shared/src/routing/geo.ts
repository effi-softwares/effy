// Distances and directions for the route engine (135, research R2). Pure: no I/O, no clock, no randomness.

import type { Point } from "./types";

const EARTH_KM = 6371.0088;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A road distance: the straight line times the road factor. */
export function roadKm(a: Point, b: Point, roadFactor: number): number {
  return haversineKm(a, b) * roadFactor;
}

/**
 * The direction of `p` seen from `c`, in [0, 2π): 0 is north, turning east. An equirectangular offset - fine at a city's
 * scale, and the same code path for the same input.
 */
export function bearing(c: Point, p: Point): number {
  const east = (p.lng - c.lng) * Math.cos(rad(c.lat));
  const north = p.lat - c.lat;
  if (east === 0 && north === 0) return 0;
  const t = Math.atan2(east, north);
  return t < 0 ? t + 2 * Math.PI : t;
}

/** The mean of the points (null for none). */
export function centroid(points: readonly Point[]): Point | null {
  if (points.length === 0) return null;
  let lat = 0;
  let lng = 0;
  for (const p of points) {
    lat += p.lat;
    lng += p.lng;
  }
  return { lat: lat / points.length, lng: lng / points.length };
}
