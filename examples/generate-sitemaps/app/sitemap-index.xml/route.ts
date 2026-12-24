import { indexing } from "../../lib/indexing";
import { generateSitemaps } from "../products/sitemap";

export const dynamic = "force-static";

/** The index that Next.js does not write: every sitemap of the site, in one file. */
export async function GET() {
  return indexing.nextSitemapIndex([
    { path: "/" }, // app/sitemap.ts
    { path: "/products", ids: await generateSitemaps() }, // app/products/sitemap.ts
  ]);
}
