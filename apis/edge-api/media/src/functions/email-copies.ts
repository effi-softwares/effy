// By hand, once per environment: re-renders pictures made before the email copies existed, `limit` (default 100) a run,
// until it answers `done: true`. A deleted picture's row is removed; any other failure is listed in `errors`.
//   AWS_PROFILE=ef npx serverless invoke -f renderEmailCopies --stage dev
import { S3Client } from "@aws-sdk/client-s3";
import { logger } from "@effy/edge-shared";

import { createRenditionRepository, forgetPicture, picturesWithoutEmailCopy } from "../render/repository";
import { render, type RenderDeps } from "../render/service";

let s3: S3Client | undefined;

export interface BackfillResult {
  rendered: number;
  /** Deleted from the bucket: their rows were removed. */
  gone: number;
  /** Unreadable or unsupported pictures, recorded as failed (as at upload). */
  failed: number;
  errors: string[];
  done: boolean;
}

export async function backfill(
  limit: number,
  deps: RenderDeps,
  store: { pending(limit: number): Promise<string[]>; forget(key: string): Promise<void> },
): Promise<BackfillResult> {
  const keys = await store.pending(limit);
  const out: BackfillResult = { rendered: 0, gone: 0, failed: 0, errors: [], done: false };
  for (const key of keys) {
    try {
      const outcome = await render(key, deps);
      if (outcome.kind === "ready") out.rendered += 1;
      else if (outcome.kind === "gone") {
        await store.forget(key);
        out.gone += 1;
      } else out.failed += 1;
    } catch (err) {
      out.errors.push(key);
      logger.warn({ key, err: err instanceof Error ? err.name : "unknown" }, "media: email copy not made");
    }
  }
  // Done when this run saw fewer than it asked for and nothing is left that a rerun could fix.
  out.done = keys.length < limit && out.errors.length === 0;
  return out;
}

export const handler = async (event: { limit?: number } = {}): Promise<BackfillResult> => {
  s3 ??= new S3Client({});
  const bucket = process.env.S3_MEDIA_BUCKET;
  if (!bucket) throw new Error("S3_MEDIA_BUCKET is not configured");
  const limit = Math.min(Math.max(Math.trunc(event.limit ?? 100), 1), 500);
  const result = await backfill(limit, { s3, bucket, repo: createRenditionRepository() }, { pending: picturesWithoutEmailCopy, forget: forgetPicture });
  logger.info({ ...result, errors: result.errors.length, asked: limit }, "media: email copies re-rendered");
  return result;
};
