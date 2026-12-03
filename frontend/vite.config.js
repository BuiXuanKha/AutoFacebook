import path from "path";
import { fileURLToPath } from "url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const frontendDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(frontendDir, "..");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: rootDir,
  resolve: {
    alias: {
      "@": path.resolve(frontendDir, "src"),
    },
  },
  server: { port: 5174 },
});