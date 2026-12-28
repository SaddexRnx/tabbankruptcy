import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { copyFileSync, cpSync } from "node:fs";
import { resolve } from "node:path";

const target = process.env.BROWSER_TARGET || "chromium";

const copyExtensionFiles = () => ({
  name: "copy-extension-files",
  closeBundle() {
    const outDir = process.env.OUT_DIR || "dist";
    const manifestSrc = target === "firefox" ? "manifest.firefox.json" : "manifest.json";
    copyFileSync(resolve(__dirname, manifestSrc), resolve(__dirname, outDir, "manifest.json"));
    copyFileSync(resolve(__dirname, "background.js"), resolve(__dirname, outDir, "background.js"));
    cpSync(resolve(__dirname, "icons"), resolve(__dirname, outDir, "icons"), { recursive: true });
  },
});

export default defineConfig({
  plugins: [react(), copyExtensionFiles()],
  base: "./",
  build: {
    outDir: process.env.OUT_DIR || "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "index.html"),
        options: resolve(__dirname, "options.html"),
        sidepanel: resolve(__dirname, "sidepanel.html"),
      },
    },
  },
});
