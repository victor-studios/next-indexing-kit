import type { MetadataRoute } from "next";
import { indexing } from "../lib/indexing";

/** Served by Next.js at /sitemap.xml. `listed` empties it while the site is hidden. */
export default function sitemap(): MetadataRoute.Sitemap {
  return indexing.listed([{ url: indexing.url("/") }, { url: indexing.url("/guide") }]);
}
