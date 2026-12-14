import path from "node:path";
import { describeIndexingLock } from "@victor-studios/next-indexing-kit/vitest";
import { GET as llmsTxt } from "../app/llms.txt/route";
import robots from "../app/robots";
import { GET as sitemapIndex } from "../app/sitemap.xml/route";
import { indexing } from "../lib/indexing";
import nextConfig from "../next.config";

/**
 * Fails the test run if any page of the site is indexable before launch.
 * On launch day, flip SITE_INDEXABLE in lib/indexing.ts and `expectIndexable` here in one pull request.
 */
describeIndexingLock({
  indexing,
  expectIndexable: false,
  appDir: path.join(import.meta.dirname, "..", "app"),
  // Written here, not in the kit, so vitest resolves your TypeScript, JSX and path aliases.
  importModule: (file) => import(/* @vite-ignore */ file),
  expectUrls: ["/", "/blog/first-post", "/blog/draft-post"],
  robots,
  sitemapIndex,
  llmsTxt,
  headers: () => nextConfig.headers?.(),
});
