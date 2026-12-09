import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { BACK_OFFICE_GATEWAYS, EDGE_API_DIR, functionsOf, httpRoutes, INFRA_DEV_DIR, listStacks, type Gateway } from "./serverless-stacks.js";

/**
 * Which gateway a stack is on is a security boundary: the staff gateway carries only the back-office
 * authorizer, the shared one none for back-office. A wrong line deploys cleanly, so every stack is
 * pinned here. Placement rules: docs/api/path-assignment.md.
 */

/** A new stack must be added to exactly one line. */
const PLACEMENT: Record<string, Gateway | null> = {
  // customers and the public
  storefront: "shared",
  commerce: "shared",
  customer: "shared",
  // shops
  shop: "shared",
  inventory: "shared",
  // drivers
  driver: "shared",
  // a provider callback, not an audience
  notifications: "shared",
  // back-office
  admin: "staff",
  "admin-promotions": "staff",
  // 112: back-office messages, a third stack of the admin service (resource limit).
  "admin-messages": "staff",
  // 119: back-office team management, a fourth stack of the admin service.
  "admin-team": "staff",
  fleet: "staff",
  // 124: Fleet › Phones, a second stack of the fleet service.
  "fleet-phones": "staff",
  "fleet-review": "staff",
  orders: "staff",
  // 124: the catalogue gateway (constitution v4.1.0) - back-office catalogue and stock.
  catalog: "catalogue",
  "inventory-staff": "catalogue",
  // no route at all
  auth: null,
  live: null,
  // Fed by the bucket's upload notifications through a queue.
  media: null,
};

const stacks = listStacks();
/** Each back-office gateway's one authorizer parameter. */
const BACK_OFFICE: Record<string, string> = { staff: "/staff/authorizer/back-office_id", catalogue: "/catalogue/authorizer/back-office_id" };
const isBackOffice = (g: Gateway | null): boolean => g !== null && BACK_OFFICE_GATEWAYS.includes(g);

describe("gateway placement - every stack is on the gateway its audience uses", () => {
  it("every stack is placed, and every placement is a stack that exists", () => {
    const unplaced = stacks.map((s) => s.name).filter((n) => !(n in PLACEMENT));
    expect(unplaced, `not in the placement table - decide its gateway (docs/api/path-assignment.md), then add it here:\n  ${unplaced.join("\n  ")}`).toEqual([]);
    const gone = Object.keys(PLACEMENT).filter((n) => !stacks.some((s) => s.name === n));
    expect(gone, `placed but no such stack exists any more: ${gone.join(", ")}`).toEqual([]);
  });

  it.each(stacks.map((s) => [s.name, s] as const))("%s attaches where the table says", (name, stack) => {
    expect(stack.gateway, `${stack.dir}/${stack.file} reads the wrong gateway's http_api_id parameter`).toBe(PLACEMENT[name]);
  });
});

describe("⚠ the audiences stay apart - per gateway, not only per route", () => {
  it("no route on the SHARED gateway names a back-office authorizer", () => {
    const bad = stacks
      .filter((s) => s.gateway === "shared")
      .flatMap((s) => httpRoutes(s).filter((r) => r.authorizerParam?.includes("back-office")).map((r) => `${s.name}: ${r.method} ${r.path}`));
    expect(bad, `a staff sign-in would be accepted on the shared gateway:\n  ${bad.join("\n  ")}`).toEqual([]);
  });

  it("every authenticated route on a BACK-OFFICE gateway names that gateway's own back-office authorizer, and nothing else", () => {
    const bad = stacks
      .filter((s) => isBackOffice(s.gateway))
      .flatMap((s) => httpRoutes(s).filter((r) => r.authorizerParam !== null && r.authorizerParam !== BACK_OFFICE[s.gateway!]).map((r) => `${s.name}: ${r.method} ${r.path} → ${r.authorizerParam}`));
    expect(bad, `a back-office route reads an authorizer that is not its own gateway's:\n  ${bad.join("\n  ")}`).toEqual([]);
  });

  it("the only public routes on a BACK-OFFICE gateway are each stack's own health probes", () => {
    const open = stacks
      .filter((s) => isBackOffice(s.gateway))
      .flatMap((s) => httpRoutes(s).filter((r) => r.authorizerParam === null && !new RegExp(`^/${s.name}/(healthz|readyz)$`).test(r.path)).map((r) => `${s.name}: ${r.method} ${r.path}`));
    expect(open, `reachable by anyone, with no sign-in, on a back-office gateway:\n  ${open.join("\n  ")}`).toEqual([]);
  });

  it("no stack reads an AUTHORIZER from the other gateway's prefix", () => {
    // Authorizers only: a gateway id may be read by a stack not on it (the usage check counts both).
    for (const s of stacks) {
      if (isBackOffice(s.gateway)) expect(s.yml, `${s.dir}/${s.file} is on a back-office gateway but reads an /edge/ authorizer`).not.toMatch(/\/effy\/\$\{sls:stage\}\/edge\/authorizer\//);
      if (s.gateway === "shared") expect(s.yml, `${s.dir}/${s.file} is on the shared gateway but reads a back-office authorizer`).not.toMatch(/\/effy\/\$\{sls:stage\}\/(staff|catalogue)\/authorizer\//);
      if (s.gateway === "staff") expect(s.yml, `${s.dir}/${s.file} is on the staff gateway but reads the catalogue gateway's authorizer`).not.toMatch(/\/catalogue\/authorizer\//);
      if (s.gateway === "catalogue") expect(s.yml, `${s.dir}/${s.file} is on the catalogue gateway but reads the staff gateway's authorizer`).not.toMatch(/\/staff\/authorizer\//);
    }
  });

  it.each([
    ["staff-gateway.tf", "staff_back_office"],
    ["catalogue-gateway.tf", "catalogue_back_office"],
  ])("%s declares exactly one authorizer, the back-office one", (file, name) => {
    const tf = readFileSync(resolve(INFRA_DEV_DIR, file), "utf8");
    const authorizers = [...tf.matchAll(/^resource "aws_apigatewayv2_authorizer" "(\w+)"/gm)].map((m) => m[1]);
    expect(authorizers).toEqual([name]);
    expect(tf).not.toMatch(/for_each\s*=\s*local\.edge_pools/);
    expect(tf).toContain('local.edge_pools["back-office"].pool_id');
  });

  it("Terraform publishes every parameter the stacks read from either gateway", () => {
    const tf = ["edge-gateway.tf", "edge-domain.tf", "staff-gateway.tf", "catalogue-gateway.tf"].map((f) => readFileSync(resolve(INFRA_DEV_DIR, f), "utf8")).join("\n");
    const read = new Set(stacks.flatMap((s) => [...s.yml.matchAll(/\$\{ssm:\/effy\/\$\{sls:stage\}(\/(?:edge|staff|catalogue)\/[a-z_/-]+)\}/g)].map((m) => m[1]!)));
    expect(read.size).toBeGreaterThanOrEqual(6);
    for (const param of read) {
      const literal = `"/effy/\${var.env}${param}"`;
      const viaLoop = /^\/edge\/authorizer\/(customer|shop|driver)_id$/.test(param) && tf.includes('"/effy/${var.env}/edge/authorizer/${each.key}_id"');
      expect(tf.includes(literal) || viaLoop, `a stack reads ${param}, which Terraform does not publish`).toBe(true);
    }
  });
});

describe("inventory - one service, two stacks, nothing declared twice and nothing left out", () => {
  const shop = stacks.find((s) => s.name === "inventory")!;
  const staff = stacks.find((s) => s.name === "inventory-staff")!;
  const HEALTH = new Set(["src/functions/healthz-get.handler", "src/functions/readyz-get.handler"]);

  it("both stacks come from the one directory", () => {
    expect(shop.dir).toBe("inventory");
    expect(staff.dir).toBe("inventory");
  });

  it("every handler in src/functions is declared by exactly one stack (health probes by both)", () => {
    const onDisk = readdirSync(resolve(EDGE_API_DIR, "inventory/src/functions"))
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => `src/functions/${f.replace(/\.ts$/, "")}.handler`);
    const inShop = functionsOf(shop).map((f) => f.handler);
    const inStaff = functionsOf(staff).map((f) => f.handler);
    for (const h of onDisk) {
      const n = Number(inShop.includes(h)) + Number(inStaff.includes(h));
      expect(n, `${h} is declared by ${n} of the two inventory stacks`).toBe(HEALTH.has(h) ? 2 : 1);
    }
    for (const h of [...inShop, ...inStaff]) expect(onDisk, `${h} is declared but no such file exists`).toContain(h);
  });

  it("the back-office paths are in the staff stack, and nothing else is", () => {
    for (const r of httpRoutes(shop)) expect(r.path, "a back-office stock route is in the shop stack").not.toContain("/inventory/v1/admin/");
    const staffPaths = httpRoutes(staff).map((r) => r.path).filter((p) => !p.startsWith("/inventory-staff/"));
    expect(staffPaths.length).toBe(5);
    for (const p of staffPaths) expect(p.startsWith("/inventory/v1/admin/"), `${p} is in the staff stack but is not a back-office path`).toBe(true);
  });

  it("no scheduled or queue-driven function was lost in the split - they belong to the shop stack", () => {
    expect(functionsOf(staff).filter((f) => f.routes.length === 0).map((f) => f.key)).toEqual([]);
  });
});

describe("the move is over - no environment carries the machinery for it (FR-025)", () => {
  const infraEnvs = resolve(INFRA_DEV_DIR, "..");

  it("no Terraform or tfvars file mentions the cutover variable or declares a forwarding route", () => {
    const hits: string[] = [];
    for (const env of readdirSync(infraEnvs)) {
      let files: string[];
      try {
        files = readdirSync(resolve(infraEnvs, env)).filter((f) => f.endsWith(".tf") || f.endsWith(".tfvars"));
      } catch {
        continue;
      }
      for (const f of files) {
        const text = readFileSync(resolve(infraEnvs, env, f), "utf8");
        if (/staff_gateway_cutover|staff_forward/.test(text)) hits.push(`${env}/${f}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("the shared gateway creates no back-office authorizer, and the back-office website calls the staff address", () => {
    const edge = readFileSync(resolve(INFRA_DEV_DIR, "edge-gateway.tf"), "utf8");
    expect(edge).toMatch(/shared_pools = \{ for k, v in local\.edge_pools : k => v if k != "back-office" \}/);
    expect([...edge.matchAll(/for_each = local\.shared_pools\n/g)].length).toBe(2);
    const consoles = readFileSync(resolve(INFRA_DEV_DIR, "amplify-consoles.tf"), "utf8");
    expect(consoles).toMatch(/back_office_api_base_url = local\.staff_api_url/);
  });
});
