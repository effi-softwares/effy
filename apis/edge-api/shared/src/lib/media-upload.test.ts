import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: vi.fn(async () => "https://upload.example/signed") }));

import { MediaValidationError, presignUpload } from "./media";

describe("presignUpload: vector drawings only where asked (126)", () => {
  beforeEach(() => {
    process.env.S3_MEDIA_BUCKET = "media";
  });

  it("refuses an SVG by default, as products, promotions and messages always have", async () => {
    await expect(presignUpload("promotions", "p1", "image/svg+xml", 1000)).rejects.toBeInstanceOf(MediaValidationError);
  });

  it("takes an SVG when the caller allows a vector, under its .svg key", async () => {
    const { storageKey } = await presignUpload("promotions", "home-hero-s1", "image/svg+xml", 1000, { allowVector: true });
    expect(storageKey).toMatch(/^promotions\/home-hero-s1\/[^/]+\.svg$/);
  });

  it("holds a vector to its own, smaller size limit", async () => {
    await expect(
      presignUpload("promotions", "home-hero-s1", "image/svg+xml", 2 * 1024 * 1024, { allowVector: true }),
    ).rejects.toBeInstanceOf(MediaValidationError);
  });

  it("still takes a PNG when a vector is allowed", async () => {
    const { storageKey } = await presignUpload("promotions", "home-hero-s1", "image/png", 5000, { allowVector: true });
    expect(storageKey).toMatch(/\.png$/);
  });
});
