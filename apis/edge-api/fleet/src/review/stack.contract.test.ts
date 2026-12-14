import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/** Reads the real serverless.review.yml and the handlers it names (129). */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const yaml = readFileSync(resolve(root, "serverless.review.yml"), "utf8");
const section = yaml.slice(yaml.indexOf("\nfunctions:"));
const fns = [...section.matchAll(/\n {2}([A-Za-z]\w*):\n([\s\S]*?)(?=\n {2}[A-Za-z]\w*:\n|$)/g)].map((m) => ({
  name: m[1]!,
  block: m[2]!,
  method: /method: (\w+)/.exec(m[2]!)?.[1],
  source: readFileSync(resolve(root, `${/handler: (\S+)\.handler/.exec(m[2]!)![1]!}.ts`), "utf8"),
}));
const routes = fns.filter((f) => f.method);

describe("fleet-review - the stack (129)", () => {
  it("has ten routes (129 A added the phone setup code; amendment B made three of them per set), every one behind the back-office authorizer, on the staff gateway", () => {
    expect(routes).toHaveLength(10);
    for (const f of routes) expect(f.block, f.name).toContain("/staff/authorizer/back-office_id");
    expect(yaml).toContain("id: ${ssm:/effy/${sls:stage}/staff/http_api_id}");
  });

  it("reads for any active staff; every write for an Administrator only", () => {
    for (const f of routes) expect(f.source, f.name).toMatch(f.method === "GET" ? /reviewHandler\("read"/ : /reviewHandler\("admin"/);
  });

  it("holds only what it needs: the driver pool's sign-out, the OTP table and key, never S3", () => {
    expect([...yaml.matchAll(/cognito-idp:\w+/g)].map((m) => m[0])).toEqual(["cognito-idp:AdminUserGlobalSignOut"]);
    expect(yaml).toContain("auth/driver/user_pool_arn");
    expect(yaml).toContain("auth/otp/table_arn");
    expect(yaml).toContain("auth/otp/hmac_secret_arn");
    expect(yaml).not.toMatch(/s3:/);
    expect([...yaml.matchAll(/dynamodb:\w+/g)].map((m) => m[0]).sort()).toEqual(
      ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],
    );
  });

  it("runs the upkeep every minute (a delivery round follows the pickups within a minute)", () => {
    const upkeep = fns.find((f) => f.name === "reviewUpkeep");
    expect(upkeep?.block).toContain("rate(1 minute)");
  });
});
