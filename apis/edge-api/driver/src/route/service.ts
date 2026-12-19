// The driver's route (135, research R9): today's view, the stop steps through the shared step writers, the location,
// the proof upload slot and history. After each commit: the customer's order page, the warehouses' and operations'
// screens and the driver's own Today (`announceOrder`, `announceMoves` + `dispatch` + `work`).

import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { emitMetric, metricNamespace, pooled, presignUpload, PROOF_MEDIA_PREFIX, withTransaction, type RequestScope } from "@effy/edge-shared";
import { judgeDay, loadDayInputs } from "@effy/edge-shared/delivery";
import { ParcelsUnaccounted, parcelsUnaccountedProblem } from "@effy/edge-shared/labels";
import { announceMoves, announceOrder } from "@effy/edge-shared/live";
import {
  arrive,
  deliver,
  fail,
  loadRoutingSettings,
  pickup,
  recordLocation,
  StepRefusal,
  validLocation,
  type StepOutcome,
} from "@effy/edge-shared/routing";
import { melbourneDate, OPERATING_TZ, type DriverRouteDTO, type DriverRouteTodayDTO } from "@effy/shared-types";
import { problem } from "@effy/edge-shared";

import type { DriverRecord } from "../driver/types";
import * as repo from "./repository";

const effyTime = (at: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: OPERATING_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/** `GET /driver/v1/route`: the next run today (null = no more), the live route, today's finished ones. */
export async function today(driver: DriverRecord, now: Date = new Date()): Promise<DriverRouteTodayDTO> {
  const date = melbourneDate(now);
  const [settings, inputs] = await Promise.all([loadRoutingSettings(pooled), loadDayInputs(pooled, [], now)]);
  const open = judgeDay(date, inputs, { ignoreLimit: true }) === "open";
  const nowTime = effyTime(now);
  const nextTime = open ? (settings?.runTimes ?? []).find((t) => t > nowTime) ?? null : null;
  const liveId = await repo.liveRouteId(pooled, driver.id);
  return {
    date,
    onDuty: driver.dutyStatus === "on_duty",
    next: nextTime ? { runTime: nextTime } : null,
    current: liveId ? await repo.routeDTO(pooled, liveId) : null,
    finished: await repo.finishedToday(pooled, driver.id, now),
    locationWanted: driver.dutyStatus === "on_duty",
  };
}

/** After commit: the customer's order page, the warehouses' and ops' screens, the driver's own Today. */
async function announceStep(driver: DriverRecord, out: StepOutcome): Promise<void> {
  if (out.repeat) return;
  for (const orderId of new Set(out.orderIds)) await announceOrder(orderId, { shops: false });
  await announceMoves(out.moves, {
    also: [
      { scope: "ops", kind: "dispatch" },
      { scope: "driver", driverId: driver.id, kind: "work" },
    ],
  });
}

export type StepName = "arrive" | "pickup" | "deliver" | "fail";

/** Runs one step in its own transaction and answers the route as it now is. */
export async function step(driver: DriverRecord, name: StepName, stopId: string, body: Record<string, unknown>): Promise<DriverRouteDTO | null> {
  const changeId = typeof body.changeId === "string" ? body.changeId : "";
  const out = await withTransaction(async (tx) => {
    switch (name) {
      case "arrive":
        return arrive(tx, { driverId: driver.id, stopId, location: body.location });
      case "pickup":
        return pickup(tx, { driverId: driver.id, stopId, changeId, reads: body.reads, missing: body.missing, location: body.location });
      case "deliver":
        return deliver(tx, { driverId: driver.id, stopId, changeId, proof: body.proof, parcels: body.parcels, location: body.location });
      case "fail":
        return fail(tx, { driverId: driver.id, stopId, changeId, reason: body.reason, note: body.note, photoKey: body.photoKey, location: body.location });
    }
  });
  await announceStep(driver, out);
  // The reads are kept; the pickup itself is refused until every bag is accounted for.
  if (out.unaccounted) throw out.unaccounted;
  if (!out.repeat) {
    if (name === "pickup") emitMetric(metricNamespace(), "PickupCompleted", 1);
    if (name === "deliver") emitMetric(metricNamespace(), "DropDelivered", 1);
    if (name === "fail") {
      emitMetric(metricNamespace(), "DropFailed", 1, { reason: String(body.reason) });
      if (out.attempt?.couldNotDeliver) emitMetric(metricNamespace(), "CouldNotDeliver", 1);
    }
  }
  return repo.routeDTO(pooled, out.routeId);
}

/** `POST /driver/v1/location`: kept only while on duty (204 either way). */
export async function reportLocation(driver: DriverRecord, body: unknown): Promise<"stored" | "ignored" | "invalid"> {
  const loc = validLocation(body);
  if (!loc) return "invalid";
  const stored = await withTransaction((tx) => recordLocation(tx, driver.id, loc));
  emitMetric(metricNamespace(), "LocationReported", 1, { fresh: String(stored) });
  return stored ? "stored" : "ignored";
}

/** `POST /driver/v1/stops/{id}/proof/presign`: a slot under `proof/<stopId>/` for a drop of their live route. */
export async function presignProof(driver: DriverRecord, stopId: string, body: Record<string, unknown>): Promise<{ uploadUrl: string; mediaKey: string } | null> {
  if (!(await repo.ownLiveStop(pooled, driver.id, stopId))) return null;
  const r = await presignUpload(PROOF_MEDIA_PREFIX, stopId, body.contentType, body.fileSize);
  return { uploadUrl: r.uploadUrl, mediaKey: r.storageKey };
}

/** The refusal a step's route answers - never 401/403 (the app ends a sign-in on those). */
export function stepProblem(err: unknown, scope: RequestScope): APIGatewayProxyStructuredResultV2 | null {
  if (err instanceof ParcelsUnaccounted) return parcelsUnaccountedProblem(err, scope);
  if (err instanceof StepRefusal) return problem(err.status, err.code, STEP_TITLES[err.code], STEP_TITLES[err.code], scope);
  return null;
}

const STEP_TITLES: Record<StepRefusal["code"], string> = {
  not_found: "That stop isn't on your route",
  stop_settled: "That stop is already done",
  not_a_pickup: "That stop isn't a pickup",
  not_a_drop: "That stop isn't a drop",
  pickups_first: "Finish your pickups first",
  proof_invalid: "Check the proof",
  photo_required: "Take a photo of the door",
  note_required: "Say what happened",
  reason_invalid: "Choose why",
};
