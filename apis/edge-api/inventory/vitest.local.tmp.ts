import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { "@testcontainers/postgresql": "/private/tmp/claude-501/-Users-janith-Projects-effy/5a8a3791-1d04-4273-a4c5-25e7c1c50efc/scratchpad/pgstub.ts" } },
  test: { include: ["src/**/*.container.test.ts"], fileParallelism: false, testTimeout: 60000, hookTimeout: 180000 },
});
