import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: loadEnv("", ".", ""),
    include: ["{apps,packages}/*/{src,test}/**/*.test.ts", "receiver/*.test.ts"],
  },
});
