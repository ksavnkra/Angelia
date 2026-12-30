import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

// The vendor folder holds components copied from other libraries, kept close to their originals.
export default defineConfig(globalIgnores(["**/dist", "**/vendor", "load/events.js"]), tseslint.configs.strict);
