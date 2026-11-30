import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Reads the real serverless.yml: every authenticated /driver/v1/* route carries the driver authorizer,
 * and every env key the code reads is declared.
 */

const here = dirname(fileURLToPath(import.meta.url));
const serviceRoot = resolve(here, "..");
const yaml = readFileSync(resolve(serviceRoot, "serverless.yml"), "utf8");

function functionBlock(fn: string): string {
  const start = yaml.indexOf(`  ${fn}:`);
  expect(start, `${fn} is not declared in serverless.yml`).toBeGreaterThan(-1);
  const rest = yaml.slice(start + fn.length);
  const end = rest.search(/\n {2}[a-zA-Z]/);
  return end < 0 ? rest : rest.slice(0, end);
}

describe("driver deployment contract — serverless.yml declares what the service needs", () => {
  it("carries the DRIVER authorizer on the core authenticated /driver/v1 routes", () => {
    for (const fn of [
      "driverMeV1", "driverDutyV1",
      "driverDevicesV1Post", "driverDevicesV1IdDelete",
    ]) {
      const block = functionBlock(fn);
      expect(block, `${fn} must be authenticated`).toContain("authorizer");
      expect(block, `${fn} must use the DRIVER authorizer`).toContain("/edge/authorizer/driver_id");
    }
  });

  /** 124: three routes take no token because the phone's signature is the credential; no other /driver/v1 route may. */
  it("leaves only the phone-signed routes without an authorizer, and each of those verifies the phone", () => {
    const keys = [...yaml.slice(yaml.indexOf("\nfunctions:")).matchAll(/\n {2}([A-Za-z]\w*):\n/g)].map((m) => m[1]!);
    const open = keys.filter((k) => /path: \/driver\/v1\//.test(functionBlock(k)) && !functionBlock(k).includes("authorizer"));
    expect(open.sort()).toEqual(["phoneRegisterV1", "phoneRosterV1", "phoneSignInV1"]);
    for (const k of open) {
      const file = /handler: (\S+)\.handler/.exec(functionBlock(k))![1]!;
      expect(readFileSync(resolve(serviceRoot, `${file}.ts`), "utf8"), k).toMatch(/phoneSigned\(|verifyNewPhone\(/);
    }
  });

  /** 124: shared handlers know only the token's subject, so each goes through the driver check first. */
  it("puts the driver check in front of every authenticated route", () => {
    const keys = [...yaml.slice(yaml.indexOf("\nfunctions:")).matchAll(/\n {2}([A-Za-z]\w*):\n/g)].map((m) => m[1]!);
    const unchecked = keys
      .filter((k) => functionBlock(k).includes("authorizer/driver_id"))
      .filter((k) => {
        const file = /handler: (\S+)\.handler/.exec(functionBlock(k))![1]!;
        return !/\b(authenticate|gated)\(/.test(readFileSync(resolve(serviceRoot, `${file}.ts`), "utf8"));
      });
    // Forgetting a push registration is the one thing an ended sign-in may still do.
    expect(unchecked).toEqual(["driverDevicesV1IdDelete"]);
  });

  /** 124: the app's client takes any 401 or 403 to mean the sign-in is over. A mistyped PIN is not that. */
  it("answers a PIN or a phone's refusal with neither 401 nor 403", () => {
    const keys = [...yaml.slice(yaml.indexOf("\nfunctions:")).matchAll(/\n {2}((?:phone|pin)\w*):\n/g)].map((m) => m[1]!);
    expect(keys.length).toBe(7);
    const files = keys.map((k) => `${/handler: (\S+)\.handler/.exec(functionBlock(k))![1]!}.ts`).concat("src/phone/handler-support.ts");
    for (const f of files) expect(readFileSync(resolve(serviceRoot, f), "utf8"), f).not.toMatch(/refused\(\s*scope,\s*40[13]\b/);
  });

  it("may only write a PIN ticket to the sign-in table (124)", () => {
    expect(yaml).toContain("dynamodb:PutItem");
    expect(yaml).not.toMatch(/dynamodb:(GetItem|UpdateItem|Scan|Query|DeleteItem|\*)/);
    expect(yaml).toContain("- pin#*");
  });

  it("keeps the health probes PUBLIC (no authorizer)", () => {
    for (const fn of ["healthz", "readyz"]) {
      expect(functionBlock(fn), `${fn} must stay public`).not.toContain("authorizer");
    }
  });

  it("declares the environment keys the service reads", () => {
    for (const key of [
      "DB_HOST",
      "DB_PORT",
      "DB_NAME",
      "DB_USER",
      "DB_SECRET_ARN",
      // The shared media helper reads this to presign proof uploads.
      "S3_MEDIA_BUCKET",
    ]) {
      expect(yaml.includes(`${key}:`), `serverless.yml does not declare ${key}`).toBe(true);
    }
  });

  /** Without this grant every proof capture fails at the presign. */
  it("grants S3 object access for proof media, scoped to objects and not the bucket", () => {
    expect(yaml).toMatch(/s3:PutObject/);
    expect(yaml).toMatch(/s3:GetObject/);
    // Objects only: a bucket grant would let a driver credential list the shared bucket.
    expect(yaml).toMatch(/arn:aws:s3:::effy-\$\{sls:stage\}-product-media\/\*/);
    expect(yaml).not.toMatch(/s3:ListBucket/);
  });

  /**
   * Effy does not track driver position: no location route. If it is ever wanted, consent, notice and a
   * retention rule land in the same change.
   */
  it("exposes no route that accepts a driver location, and stores none", () => {
    expect(yaml).not.toMatch(/path: .*location/i);
    expect(yaml).not.toContain("driverLocationV1");
  });

  /** Nothing in this service runs on a timer. */
  it("schedules nothing — the 049 assignment sweep is retired, not disabled", () => {
    expect(yaml).not.toContain("schedule:");
    expect(yaml).not.toContain("assignmentSchedule");
  });

  // The file must parse as YAML (CloudFormation tags accepted as opaque); the regex checks cannot see that.
  it("is valid YAML that parses into functions (063)", async () => {
    const { parse } = await import("yaml");
    const doc = parse(yaml, { logLevel: "error" }) as { functions?: Record<string, unknown> };
    expect(doc, "serverless.yml did not parse").toBeTruthy();
    expect(
      Object.keys(doc.functions ?? {}).length,
      "no functions parsed — the document is valid YAML but not a serverless service",
    ).toBeGreaterThan(5);
  });

  // AWS property limits (a Lambda Description is 256 characters), which CloudFormation reports only at deploy.
  it("keeps every function property inside its AWS limit (063)", async () => {
    const { parse } = await import("yaml");
    const doc = parse(yaml, { logLevel: "error" }) as {
      service?: string;
      functions?: Record<string, { description?: unknown; timeout?: unknown }>;
    };

    const service = typeof doc.service === "string" ? doc.service : "";
    for (const [name, fn] of Object.entries(doc.functions ?? {})) {
      if (typeof fn.description === "string") {
        expect(
          fn.description.length,
          `${name}: Lambda Description is capped at 256 characters — this is ${fn.description.length}. ` +
            `Put the reasoning in a YAML comment above it instead; CloudFormation will refuse the ` +
            `stack without telling you which property is wrong.`,
        ).toBeLessThanOrEqual(256);
      }
      const fullName = `${service}-dev-${name}`;
      expect(
        fullName.length,
        `${name}: the deployed function name "${fullName}" is ${fullName.length} characters; Lambda ` +
          `caps FunctionName at 64.`,
      ).toBeLessThanOrEqual(64);
      if (fn.timeout !== undefined) {
        expect(Number(fn.timeout), `${name}: Lambda timeout must be 1-900 seconds`).toBeGreaterThan(0);
        expect(Number(fn.timeout), `${name}: Lambda timeout must be 1-900 seconds`).toBeLessThanOrEqual(900);
      }
    }
  });

});
