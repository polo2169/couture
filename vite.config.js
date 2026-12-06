import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";

const previews = new URL("./public/model-previews/", import.meta.url);
const previewVersions = Object.fromEntries(readdirSync(previews)
  .filter(file => file.endsWith(".webp"))
  .map(file => [file.slice(0, -5), createHash("sha256").update(readFileSync(new URL(file, previews))).digest("hex").slice(0, 12)]));

export default defineConfig({
  define: { __MODEL_PREVIEW_VERSIONS__: JSON.stringify(previewVersions) },
  server: { proxy: { "/api": "http://127.0.0.1:8765" } },
  build: {
    chunkSizeWarningLimit: 850,
    rollupOptions: { output: { manualChunks: {
      three: ["three", "three/addons/controls/OrbitControls.js"],
      "mannequin-bases": ["./web/assets/mannequin-female.json", "./web/assets/mannequin-male.json"],
    } } },
  },
});
