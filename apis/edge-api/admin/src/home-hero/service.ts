// 126 Home hero: the rules for a slide. The words' limits, the colour's readability (`heroInk`) and where a slide may lead are
// declared in @effy/shared-types (home-hero.ts); back-office shows them as staff type, but only this service decides what is
// saved. Every change is announced to back-office after commit (ops `promotions`); shoppers read the new slides the next time
// Home is shown.
import { emitMetric, metricNamespace, readObjectPrefix } from "@effy/edge-shared";
import { announce } from "@effy/edge-shared/live";
import {
  HOME_HERO_LIMITS,
  HOME_HERO_LINK_KINDS,
  HERO_MIN_CONTRAST,
  heroInk,
  heroInkRatio,
  normaliseGround,
  type AdminHomeHeroListDTO,
  type AdminHomeHeroSlideDTO,
  type HomeHeroLinkKind,
} from "@effy/shared-types";

import { PromoError, type FieldIssue } from "../promotions/types";
import { deletePictureFiles, inspect, uploadUrl } from "./picture";
import * as repo from "./repository";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const changed = () => announce([{ scope: "ops", kind: "promotions" }]);
const notFound = () => new PromoError(404, "not_found", "slide not found");
const stale = () => new PromoError(409, "slide_changed", "Someone else changed this slide while you were editing it. Here is the newer version.");
const invalid = (fields: FieldIssue[]) => new PromoError(422, "validation_failed", fields.map((f) => `${f.field}: ${f.message}`).join("; "), fields);

/** A deleted or replaced picture's files go after the change commits; a failure there never undoes the change. */
async function forget(key: string | null): Promise<void> {
  if (!key) return;
  await deletePictureFiles(key).catch(() => emitMetric(metricNamespace(), "HomeHeroPictureDeleteFailed", 1));
}

function version(v: unknown): number {
  if (!Number.isInteger(v)) throw invalid([{ field: "version", message: "the version you edited" }]);
  return v as number;
}

/** Trimmed words within a limit; empty is absent (or refused when required). */
function words(fields: FieldIssue[], field: string, v: unknown, limit: number, required: boolean): string | null {
  if (v !== undefined && v !== null && typeof v !== "string") {
    fields.push({ field, message: "words" });
    return null;
  }
  const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (!s) {
    if (required) fields.push({ field, message: "required" });
    return null;
  }
  if ([...s].length > limit) fields.push({ field, message: `at most ${limit} characters` });
  return s;
}

function when(fields: FieldIssue[], field: string, v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  const t = typeof v === "string" ? Date.parse(v) : Number.NaN;
  if (Number.isNaN(t)) {
    fields.push({ field, message: "a date and time" });
    return null;
  }
  return new Date(t).toISOString();
}

/** The body → what is written, or every problem at once. */
export async function parseSlide(body: Record<string, unknown>): Promise<repo.SlideWrite> {
  const fields: FieldIssue[] = [];
  const eyebrow = words(fields, "eyebrow", body.eyebrow, HOME_HERO_LIMITS.eyebrow, false);
  const headline = words(fields, "headline", body.headline, HOME_HERO_LIMITS.headline, true);
  const supporting = words(fields, "supporting", body.supporting, HOME_HERO_LIMITS.supporting, false);
  const button = words(fields, "button", body.button, HOME_HERO_LIMITS.button, false);

  const link = body.link && typeof body.link === "object" ? (body.link as Record<string, unknown>) : null;
  const kind = link ? (link.kind as HomeHeroLinkKind) : null;
  let linkQuery: string | null = null;
  const ids: { category: string | null; product: string | null; promotion: string | null } = { category: null, product: null, promotion: null };
  if (link && !HOME_HERO_LINK_KINDS.includes(kind!)) fields.push({ field: "link.kind", message: `one of ${HOME_HERO_LINK_KINDS.join(", ")}` });
  else if (kind === "search") linkQuery = words(fields, "link.query", link!.query, HOME_HERO_LIMITS.query, false);
  else if (kind === "category" || kind === "product" || kind === "promotion") {
    const field = `link.${kind}Id`;
    const id = link![`${kind}Id`];
    if (typeof id !== "string" || !UUID.test(id)) fields.push({ field, message: `choose the ${kind === "category" ? "aisle" : kind}` });
    else if (!(await repo.destinationExists(kind, id))) fields.push({ field, message: "not found" });
    else ids[kind] = id;
  }
  if (kind && !button) fields.push({ field: "button", message: "a slide that leads somewhere needs a button" });
  if (!kind && button) fields.push({ field: "button", message: "choose where the button leads" });

  const ground = typeof body.ground === "string" ? normaliseGround(body.ground) : null;
  if (!ground) fields.push({ field: "ground", message: "a colour as #RRGGBB" });

  const startsAt = when(fields, "startsAt", body.startsAt);
  const endsAt = when(fields, "endsAt", body.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt) fields.push({ field: "endsAt", message: "after the start" });

  if (fields.length > 0) throw invalid(fields);
  if (!heroInk(ground!)) {
    const best = heroInkRatio(ground!);
    emitMetric(metricNamespace(), "HomeHeroColourUnreadable", 1);
    throw new PromoError(
      422,
      "colour_unreadable",
      `Words would be hard to read on ${ground}: ${Math.floor(best.ratio * 100) / 100} : 1 at best, needs ${HERO_MIN_CONTRAST} : 1. Choose a darker or lighter colour.`,
      [{ field: "ground", message: `${Math.floor(best.ratio * 100) / 100} : 1, needs ${HERO_MIN_CONTRAST} : 1` }],
    );
  }
  return {
    eyebrow, headline: headline!, supporting, button: kind ? button : null,
    linkKind: kind, linkQuery, linkCategoryId: ids.category, linkProductId: ids.product, linkPromotionId: ids.promotion,
    ground: ground!, startsAt, endsAt,
  };
}

export async function listSlides(): Promise<AdminHomeHeroListDTO> {
  const slides = await repo.listSlides();
  return { slides, showing: slides.filter((s) => s.state === "showing").length };
}

export async function readSlide(id: string): Promise<AdminHomeHeroSlideDTO> {
  if (!UUID.test(id)) throw notFound();
  return (await repo.readSlide(id)) ?? Promise.reject(notFound());
}

export async function createSlide(body: Record<string, unknown>, actor: string): Promise<AdminHomeHeroSlideDTO> {
  const id = await repo.insertSlide(await parseSlide(body), actor);
  await changed();
  return readSlide(id);
}

function settle(outcome: "done" | "missing" | "stale"): void {
  if (outcome === "missing") throw notFound();
  if (outcome === "stale") throw stale();
}

export async function updateSlide(id: string, body: Record<string, unknown>, actor: string): Promise<AdminHomeHeroSlideDTO> {
  if (!UUID.test(id)) throw notFound();
  const v = version(body.version);
  settle(await repo.updateSlide(id, await parseSlide(body), v, actor));
  await changed();
  return readSlide(id);
}

export async function slideAction(id: string, body: Record<string, unknown>, actor: string): Promise<AdminHomeHeroSlideDTO> {
  if (!UUID.test(id)) throw notFound();
  if (body.action !== "hide" && body.action !== "show") throw invalid([{ field: "action", message: "hide or show" }]);
  settle(await repo.setHidden(id, body.action === "hide", version(body.version), actor));
  await changed();
  return readSlide(id);
}

export async function deleteSlide(id: string, expectedVersion: unknown, actor: string): Promise<void> {
  if (!UUID.test(id)) throw notFound();
  const res = await repo.deleteSlide(id, version(expectedVersion), actor);
  if (res.outcome !== "done") return settle(res.outcome);
  await changed();
  await forget(res.picture);
}

export async function reorder(body: Record<string, unknown>, actor: string): Promise<{ slides: AdminHomeHeroSlideDTO[] }> {
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string" && UUID.test(x))) throw invalid([{ field: "ids", message: "every slide, in the new order" }]);
  const outcome = await repo.reorder(ids as string[], actor);
  if (outcome === "order_changed") throw new PromoError(409, "order_changed", "The slides changed while you were ordering them. Here is the list as it is now.");
  await changed();
  return { slides: await repo.listSlides() };
}

/** `step`: "upload" (a presigned PUT), "confirm" (keep what was uploaded, if it may be used), "remove". */
export async function picture(id: string, body: Record<string, unknown>, actor: string): Promise<AdminHomeHeroSlideDTO | { uploadUrl: string; storageKey: string }> {
  await readSlide(id);
  if (body.step === "upload") return uploadUrl(id, body);
  if (body.step !== "confirm" && body.step !== "remove") throw invalid([{ field: "step", message: "upload, confirm or remove" }]);
  const v = version(body.version);
  const next = body.step === "confirm" ? await inspect(id, typeof body.storageKey === "string" ? body.storageKey : "", readObjectPrefix) : null;
  const res = await repo.setPicture(id, next, v, actor);
  if (res.outcome !== "done") {
    await forget(next?.key ?? null);
    settle(res.outcome);
  } else {
    await changed();
    await forget(res.replaced);
  }
  return readSlide(id);
}
