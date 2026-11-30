import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/** Reads the real serverless.phones.yml and the handlers it names (124). */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const yaml = readFileSync(resolve(root, "serverless.phones.yml"), "utf8");
const section = yaml.slice(yaml.indexOf("\nfunctions:"));
const fns = [...section.matchAll(/\n {2}([A-Za-z]\w*):\n([\s\S]*?)(?=\n {2}[A-Za-z]\w*:\n|$)/g)].map((m) => ({
  name: m[1]!,
  block: m[2]!,
  method: /method: (\w+)/.exec(m[2]!)?.[1],
  source: readFileSync(resolve(root, `${/handler: (\S+)\.handler/.exec(m[2]!)![1]!}.ts`), "utf8"),
}));
const routes = fns.filter((f) => f.method);

describe("fleet-phones - the stack (124)", () => {
  it("has eleven routes, every one behind the back-office authorizer, on the staff gateway", () => {
    expect(routes).toHaveLength(11);
    for (const f of routes) expect(f.block, f.name).toContain("/staff/authorizer/back-office_id");
    expect(yaml).toContain("id: ${ssm:/effy/${sls:stage}/staff/http_api_id}");
  });

  it("reads for any active staff; writes for Administrator or Manager only", () => {
    for (const f of routes) expect(f.source, f.name).toMatch(f.method === "GET" ? /phonesHandler\("read"/ : /phonesHandler\("mutate"/);
  });

  it("holds the one Cognito action it needs, on the driver pool, and never the PIN's pepper", () => {
    expect([...yaml.matchAll(/cognito-idp:\w+/g)].map((m) => m[0])).toEqual(["cognito-idp:AdminUserGlobalSignOut"]);
    expect(yaml).toContain("auth/driver/user_pool_arn");
    expect(yaml).not.toContain("pin_pepper");
    expect(yaml).not.toMatch(/s3:|dynamodb:/);
  });
});
