import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the local editor page that `e39g open` serves, and the page `e39g render` draws pictures with.
export default defineConfig({
  root: "src/editor/app",
  base: "./",
  plugins: [react()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: {
    outDir: "../../../dist/editor-app",
    emptyOutDir: true,
    chunkSizeWarningLimit: 8000,
    rollupOptions: { input: { index: "src/editor/app/index.html", render: "src/editor/app/render.html" } },
  },
});
