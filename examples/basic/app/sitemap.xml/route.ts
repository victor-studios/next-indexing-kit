import { indexing, listablePages } from "../../lib/indexing";

export const dynamic = "force-static";

/** The sitemap index: one entry per shard. */
export function GET() {
  return indexing.sitemapIndex(listablePages());
}
