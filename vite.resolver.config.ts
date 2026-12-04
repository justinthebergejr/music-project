import { defineConfig } from "vite";

/**
 * Builds the fast stream resolver (`src/resolver/resolver.ts`) as one self-contained
 * script. Rust embeds `dist-resolver/resolver.js` at compile time and injects it into an
 * isolated hidden window. It is never loaded by the app UI.
 */
export default defineConfig({
  build: {
    outDir: "dist-resolver",
    emptyOutDir: true,
    target: "es2022",
    minify: true,
    lib: {
      entry: "src/resolver/resolver.ts",
      formats: ["iife"],
      name: "MaliceResolver",
      fileName: () => "resolver.js",
    },
  },
});
