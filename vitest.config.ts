import path from "node:path";
import { defineConfig } from "vitest/config";

const src = (file: string) => path.join(import.meta.dirname, "src", file);

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "examples/*/tests/**/*.test.ts"],
  },
  resolve: {
    // The example imports the package by name. In this repo that name points at the source.
    alias: [
      { find: /^@victor-studios\/next-indexing-kit\/vitest$/, replacement: src("vitest.ts") },
      { find: /^@victor-studios\/next-indexing-kit\/testing$/, replacement: src("testing.ts") },
      { find: /^@victor-studios\/next-indexing-kit$/, replacement: src("index.ts") },
    ],
  },
});
