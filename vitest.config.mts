import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(process.cwd(), "src") } },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30000, fileParallelism: false, setupFiles: ["tests/setup-env.ts"], globalSetup: ["tests/global-setup.ts"] },
});

