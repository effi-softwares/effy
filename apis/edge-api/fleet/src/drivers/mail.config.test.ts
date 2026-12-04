// The driver welcome email: fleet's serverless.yml must declare every variable @effy/emails reads, from the SES contract.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { MAIL_ENV_KEYS } from "@effy/emails";
import { describe, expect, it } from "vitest";

const yaml = readFileSync(resolve(__dirname, "../../serverless.yml"), "utf8");

describe("fleet mail configuration", () => {
  it("declares every MAIL_* key @effy/emails reads, from /effy/<env>/ses/*", () => {
    for (const key of MAIL_ENV_KEYS) {
      const line = yaml.split("\n").find((l) => new RegExp(`^\\s*${key}:`).test(l));
      expect(line, `${key} is not declared`).toBeDefined();
      expect(line).toMatch(/\$\{ssm:\/effy\/\$\{sls:stage\}\/ses\/[a-z_]+/);
    }
  });

  it("may send only from the SES identity and configuration set", () => {
    expect(yaml).toMatch(/Action: ses:SendEmail\n\s+Resource:\n\s+- \$\{ssm:\/effy\/\$\{sls:stage\}\/ses\/identity_arn\}\n\s+- \$\{ssm:\/effy\/\$\{sls:stage\}\/ses\/configuration_set_arn\}/);
  });
});
