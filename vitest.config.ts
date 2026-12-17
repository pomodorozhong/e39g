import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Excalidraw's package imports JSON and CSS, which Node can't load directly.
    server: { deps: { inline: [/@excalidraw/, /open-color/] } },
  },
});
