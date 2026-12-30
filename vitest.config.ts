import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const env = loadEnv("", ".", "");

export default defineConfig({
  test: {
    // A database next to the one in .env, and another of the 16 that Redis has. vitest.setup.ts creates the first.
    env: { ...env, DATABASE_URL: `${env.DATABASE_URL}_test`, REDIS_URL: `${env.REDIS_URL}/1`, LOG_LEVEL: "silent" },
    globalSetup: "vitest.setup.ts",
    // The files share that database, and a relay takes every delivery it finds.
    fileParallelism: false,
    include: ["{apps,packages}/*/{src,test}/**/*.test.ts", "receiver/*.test.ts"],
  },
});
