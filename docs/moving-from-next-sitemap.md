# Moving from next-sitemap

[next-sitemap](https://github.com/iamvishnusankar/next-sitemap) runs after `next build`, reads the build output and writes `sitemap.xml` and `robots.txt` into `public/`. This guide replaces both with route handlers in an App Router project.

## Should you move?

Stay with next-sitemap if any of these is true:

- your site uses the Pages Router;
- you need Google News, image or video sitemaps;
- you rely on it finding your routes by itself. next-indexing-kit never discovers pages for the sitemap: you pass the list.

Moving makes sense if you want the sitemap, robots.txt, robots meta and `X-Robots-Tag` to follow one switch, dates that are only written when they are real, or no step after the build.

## 1. Write down what you serve now

Do this before you change anything, against your live site or a local `next start`:

```sh
curl -s https://example.com/sitemap.xml > before-index.xml
curl -s https://example.com/robots.txt > before-robots.txt
```

Save the sitemaps that the index names as well. You compare against them in step 5.

## 2. Pick one of two ways

**A. Let the kit write the sitemaps.** Follow [Quick start](../README.md#quick-start), sections 4 and 5. The index stays at `/sitemap.xml`; its children move from `/sitemap-0.xml` to `/sitemaps/<type>-1.xml`.

**B. Keep Next.js `sitemap.ts` files and add the index they lack.** Use this if you already have `generateSitemaps`, or prefer the framework's own convention. A complete app is in [`examples/generate-sitemaps`](../examples/generate-sitemaps).

```ts
// app/sitemap-index.xml/route.ts
import { indexing } from "@/lib/indexing";
import { generateSitemaps } from "../products/sitemap";

export const dynamic = "force-static";

export async function GET() {
  return indexing.nextSitemapIndex([
    { path: "/" }, // app/sitemap.ts
    { path: "/products", ids: await generateSitemaps() }, // app/products/sitemap.ts
  ]);
}
```

If `app/sitemap.ts` exists, the index cannot be at `/sitemap.xml`: Next.js reports two routes for one URL ([vercel/next.js#87314](https://github.com/vercel/next.js/issues/87314)), even when that file has `generateSitemaps`. Put the index at `/sitemap-index.xml` and set `sitemapPath: "/sitemap-index.xml"` in `createIndexing`, so robots.txt names the right file. If your `sitemap.ts` files are all in subfolders, the index can stay at `/sitemap.xml`.

## 3. Translate the config

| next-sitemap | Here |
| --- | --- |
| `siteUrl` | `origin` in `createIndexing` |
| `sitemapSize` | `shardSize` (way A), or your own slices in `generateSitemaps` (way B) |
| `generateIndexSitemap` | way A always writes an index; way B has the route above |
| `exclude` | leave the page out of the list you pass. If it should also stay out of search, give it `noindex` with `pageMetadata` |
| `additionalPaths` | add the page to the list |
| `transform` | build each entry yourself |
| `autoLastmod` | no equivalent, on purpose. Pass the date the page really changed, or none |
| `changefreq`, `priority` | way A does not write them; Google [ignores both](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap). Way B writes what you return |
| `alternateRefs` | `alternates` on a page (way A), `alternates.languages` (way B) |
| `generateRobotsTxt` | `app/robots.ts` with `indexing.robots()` |
| `robotsTxtOptions.policies` | `ai`, `disallow`, `alsoAllow` and `alsoBlock`. For rules these cannot express, return your own object from `app/robots.ts` |
| `robotsTxtOptions.additionalSitemaps` | list the file in the index (way B), or add a `Sitemap:` line in your own `app/robots.ts` |

`exclude` in next-sitemap only removes a URL from the sitemap. The page can still be indexed. Check that this is what you meant for each pattern.

## 4. Remove next-sitemap

1. Delete the files it generated: `public/sitemap.xml`, `public/sitemap-0.xml` and the rest, and `public/robots.txt`. A file in `public/` and a route with the same URL conflict.
2. Remove `next-sitemap` from `postbuild`, delete `next-sitemap.config.js`, and uninstall the package.
3. If the generated files were in `.gitignore`, remove those lines.

## 5. Compare before you deploy

Run `next build` and `next start`, fetch the index and every sitemap it names, and compare the page URLs with the ones you saved. Expect these differences and no others:

- the child sitemaps have new URLs;
- `<lastmod>` is gone where you have no real date;
- paginated URLs (`/blog/page/2`) are gone (way A).

A page missing from the new list is a page you forgot to pass.

## 6. After the deploy

If the index has a new URL, submit it in Search Console and Bing Webmaster Tools, and remove the old one there. Redirect the old index URL to the new one if other tools fetch it.
