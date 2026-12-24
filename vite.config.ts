import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the local editor page that `e39g open` serves.
export default defineConfig({
  root: "src/editor/app",
  base: "./",
  plugins: [react()],
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
  build: {
    outDir: "../../../dist/editor-app",
    emptyOutDir: true,
    chunkSizeWarningLimit: 8000,
  },
});
