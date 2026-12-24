import { createIndexing } from "next-indexing-kit";

export const indexing = createIndexing({
  indexable: true,
  origin: "https://example.com",
  // app/sitemap.ts already owns /sitemap.xml, so the index has its own address. robots.txt names this one.
  sitemapPath: "/sitemap-index.xml",
  ai: "block-training",
  contentSignals: { search: true, aiInput: true, aiTrain: false },
});
