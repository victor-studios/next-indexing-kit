import { indexing, listablePages } from "../../../lib/indexing";

export const dynamic = "force-static";
export const dynamicParams = false;

/** One file per shard: /sitemaps/blog-1.xml. */
export function generateStaticParams() {
  return indexing.sitemapParams(listablePages());
}

export async function GET(_request: Request, { params }: { params: Promise<{ shard: string }> }) {
  return indexing.sitemapShard(listablePages(), (await params).shard);
}
