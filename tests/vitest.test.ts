import path from "node:path";
import { createIndexing } from "../src/index.js";
import { describeIndexingLock } from "../src/vitest.js";
import { indexing, posts, SITE_INDEXABLE } from "./fixtures/site.js";

const appDir = path.join(import.meta.dirname, "fixtures", "hidden-app");
const importModule = (file: string) => import(/* @vite-ignore */ file);

// The suite a site adds to its own tests, run here against the hidden fixture app.
describeIndexingLock({
  indexing,
  expectIndexable: SITE_INDEXABLE,
  appDir,
  importModule,
  minRoutes: 5,
  expectUrls: ["/", "/about", "/blog/first-post"],
  sitemapIndex: () => indexing.sitemapIndex(posts),
  llmsTxt: () => indexing.llmsTxt({ name: "Example", description: "An example site.", pages: posts }),
});

// And against an open site: only the switch check and the open-site check run.
const open = createIndexing({ indexable: true, origin: "https://example.com" });
describeIndexingLock({ name: "indexing lock (open site)", indexing: open, expectIndexable: true, appDir, importModule });
