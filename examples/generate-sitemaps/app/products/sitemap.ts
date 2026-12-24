import type { MetadataRoute } from "next";
import { indexing } from "../../lib/indexing";
import { PER_SITEMAP, products } from "../../lib/products";

const slice = (id: number) => products.slice(id * PER_SITEMAP, (id + 1) * PER_SITEMAP);

/** Next.js serves one sitemap for each id, at /products/sitemap/<id>.xml. */
export async function generateSitemaps() {
  return Array.from({ length: Math.ceil(products.length / PER_SITEMAP) }, (_, id) => ({
    id,
    // Extra to what Next.js needs: the index uses it as this sitemap's <lastmod>.
    lastModified: slice(id)
      .map((product) => product.updated)
      .sort()
      .at(-1),
  }));
}

// Next.js 16 passes `id` as a promise of a string, earlier versions as the value itself.
export default async function sitemap({ id }: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  return indexing.listed(
    slice(Number(await id)).map((product) => ({ url: indexing.url(`/products/${product.slug}`), lastModified: product.updated })),
  );
}
