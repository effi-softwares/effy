// Invoked by hand, once per environment, after the email-copy change (2026-12-04): re-renders pictures made before it so
// they get their email JPEGs. Each run takes the oldest `limit` (default 100); run it until it answers `done: true`.
//   npx serverless invoke -f renderEmailCopies --stage dev
import { S3Client } from "@aws-sdk/client-s3";
import { logger } from "@effy/edge-shared";

import { createRenditionRepository, picturesWithoutEmailCopy } from "../render/repository";
import { render } from "../render/service";

let s3: S3Client | undefined;
const repo = createRenditionRepository();

export const handler = async (event: { limit?: number } = {}): Promise<{ rendered: number; failed: number; done: boolean }> => {
  s3 ??= new S3Client({});
  const bucket = process.env.S3_MEDIA_BUCKET;
  if (!bucket) throw new Error("S3_MEDIA_BUCKET is not configured");
  const limit = Math.min(Math.max(Math.trunc(event.limit ?? 100), 1), 500);
  const keys = await picturesWithoutEmailCopy(limit);
  let rendered = 0;
  let failed = 0;
  for (const key of keys) {
    const outcome = await render(key, { s3, bucket, repo });
    if (outcome.kind === "ready") rendered += 1;
    else failed += 1;
  }
  logger.info({ rendered, failed, asked: limit }, "media: email copies re-rendered");
  return { rendered, failed, done: keys.length < limit };
};
