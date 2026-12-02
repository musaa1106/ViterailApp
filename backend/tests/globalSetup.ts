import { execSync } from "node:child_process";
import "dotenv/config";

/**
 * The suite wipes and reseeds its database, so it must run against a SEPARATE database
 * (TEST_DATABASE_URL) — never the app's DATABASE_URL.
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "Set TEST_DATABASE_URL to a throwaway Postgres database (e.g. a local Docker Postgres). Tests erase all data in it.",
    );
  }
  const strip = (u?: string) => u?.split("?")[0];
  if (strip(url) === strip(process.env.DATABASE_URL) || strip(url) === strip(process.env.DIRECT_URL)) {
    throw new Error("TEST_DATABASE_URL must not be your app database — the tests would erase it.");
  }
  const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url, NODE_ENV: "test" };
  execSync("npx prisma db push --skip-generate", { env, stdio: "inherit" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "ignore" }); // seed clears every table first
}
