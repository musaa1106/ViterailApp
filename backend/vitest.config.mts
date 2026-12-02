import "dotenv/config";
import { defineConfig } from "vitest/config";

const testDb = process.env.TEST_DATABASE_URL ?? "";

export default defineConfig({
  test: {
    globalSetup: ["tests/globalSetup.ts"],
    env: { NODE_ENV: "test", DATABASE_URL: testDb, DIRECT_URL: testDb, JWT_SECRET: "test-secret", UPLOAD_DIR: "uploads-test" },
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
