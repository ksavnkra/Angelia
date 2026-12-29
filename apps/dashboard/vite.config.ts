import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const { PORT = "3002" } = loadEnv("", "../..", "PORT");

export default defineConfig({
  plugins: [react()],
  server: { port: 5174, strictPort: true, proxy: { "/v1": `http://127.0.0.1:${PORT}` } },
});
