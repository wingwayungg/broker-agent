import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["app/_lib/**/*.test.ts"] } });
