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

// A site that serves robots.txt as text, from a route handler or a static file.
describeIndexingLock({
  name: "indexing lock (robots.txt as text)",
  indexing,
  expectIndexable: SITE_INDEXABLE,
  appDir,
  importModule,
  robots: () => "User-agent: *\nAllow: /\nDisallow: /api/\n",
});
describeIndexingLock({
  name: "indexing lock (robots.txt as a Response)",
  indexing,
  expectIndexable: SITE_INDEXABLE,
  appDir,
  importModule,
  robots: () => new Response("User-agent: *\nAllow: /\n", { headers: { "Content-Type": "text/plain" } }),
});
describeIndexingLock({
  name: "indexing lock (open site, robots.txt as text)",
  indexing: open,
  expectIndexable: true,
  appDir,
  importModule,
  robots: () => "User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n",
});
