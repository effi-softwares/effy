import { describe, expect, it } from "vitest";

import { baseUrlFor } from "./client";

// 124: back-office's catalogue and stock routes live on a third gateway; everything else stays where it was.
describe("baseUrlFor", () => {
  const config = {
    baseUrl: "https://staff-api.example",
    routes: [
      { prefix: "/catalog/", baseUrl: "https://catalogue-api.example" },
      { prefix: "/inventory/v1/admin/", baseUrl: "https://catalogue-api.example" },
    ],
  };

  it("sends a matching path to its route's address", () => {
    expect(baseUrlFor(config, "/catalog/v1/products?q=milk")).toBe("https://catalogue-api.example");
    expect(baseUrlFor(config, "/inventory/v1/admin/shops/s1/variants/v1/stock")).toBe("https://catalogue-api.example");
  });

  it("keeps every other path on the default address", () => {
    expect(baseUrlFor(config, "/fleet/v1/phones")).toBe("https://staff-api.example");
    expect(baseUrlFor(config, "/catalogue-ish/v1")).toBe("https://staff-api.example");
    expect(baseUrlFor(config, "/inventory/v1/shop")).toBe("https://staff-api.example");
  });

  it("has no routes → always the default", () => {
    expect(baseUrlFor({ baseUrl: "https://x" }, "/catalog/v1")).toBe("https://x");
  });
});
