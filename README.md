# next-indexing-kit

[![CI](https://github.com/victor-studios/next-indexing-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/victor-studios/next-indexing-kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/next-indexing-kit)](https://www.npmjs.com/package/next-indexing-kit)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/victor-studios/next-indexing-kit/badge)](https://scorecard.dev/viewer/?uri=github.com/victor-studios/next-indexing-kit)

**One switch for whether a Next.js App Router site may be indexed, and a test that fails if anything disagrees with it.**

A site tells search engines what to index in at least five places: the robots meta tag on every page, the `X-Robots-Tag` header, `robots.txt`, the sitemap, and now `llms.txt`. Before launch they must all say "no". After launch they must all say "yes", except for the pages that are not ready. Keeping five places in step by hand is how a staging site ends up in Google, or a launched site stays `noindex` for a month.

next-indexing-kit puts all five behind one boolean:

```ts
// lib/indexing.ts
import { createIndexing } from "next-indexing-kit";

export const SITE_INDEXABLE = false; // flip on launch day

export const indexing = createIndexing({ indexable: SITE_INDEXABLE, origin: "https://example.com" });
```

| | `indexable: false` | `indexable: true` |
| --- | --- | --- |
| Page robots meta | `noindex, nofollow` on every page | `index, follow`; `noindex, follow` for pages you mark as not ready |
| `X-Robots-Tag` header | `noindex, nofollow` on every response | not sent |
| `robots.txt` | crawling allowed, no sitemap line | crawling allowed, sitemap named |
| Sitemap | index and shard are valid and empty | sharded by page type, `<lastmod>` only where real |
| `llms.txt` | name and summary, no links | key pages and sections |

And one test keeps it that way:

```ts
describeIndexingLock({ indexing, expectIndexable: false, appDir, importModule: (file) => import(file) });
```

It walks every `page.tsx`, resolves each page's robots value the way Next.js does (page first, then the nearest layout), expands dynamic routes with `generateStaticParams`, and fails the run with a list of any page that would be indexable.

No runtime dependencies. `next` is a peer dependency, used for its types.

## Install

```sh
npm install next-indexing-kit
```

Needs Node 20.12 or newer and Next.js 14 or later with the App Router. The package's own test suite runs on Next.js 16. CI also builds the example app and runs its indexing lock and HTTP checks on Next.js 14.0.0, the newest 14.x, the newest 15.x and 16, all on Node 24. What the older versions need:

- **Next.js 15 and earlier:** the www redirect lives in `middleware.ts` with `export function middleware`, not `proxy.ts`.
- **Next.js 14:** `next.config.ts` is not supported; use `next.config.mjs` (or `.js`). Pass `paramsAsPromise: false` to `describeIndexingLock`, because 14 passes `params` as a plain object. Pages that `await params` still work there.
- **Next.js 15:** run `next build` from the app's own directory. With `next build some/dir` from elsewhere, 15 resolved the relative imports of `next.config.ts` against the working directory in our CI.

## Quick start

A complete app with every file below is in [`examples/basic`](examples/basic). CI builds it with `next build`, starts it, and checks the real responses.

Already using `sitemap.ts` with `generateSitemaps`? See [an index for `generateSitemaps`](#an-index-for-generatesitemaps). Coming from next-sitemap? Follow [Moving from next-sitemap](docs/moving-from-next-sitemap.md).

### 1. The switch

```ts
// lib/indexing.ts
import { createIndexing } from "next-indexing-kit";

export const SITE_INDEXABLE = false;

export const indexing = createIndexing({
  indexable: SITE_INDEXABLE,
  origin: "https://example.com",
  ai: "block-training",   // "allow" (default), "block-training" or "block-all"
  disallow: ["/api/"],
});
```

Make the switch a constant in your code, not an environment variable. Then opening the site is a reviewed pull request, and a stray setting on one deployment cannot do it.

### 2. Pages

```tsx
// app/layout.tsx
export const metadata: Metadata = {
  title: "Example Guides",
  robots: indexing.siteRobots(), // pages without their own robots value inherit this
};
```

```tsx
// app/blog/[slug]/page.tsx
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await getPost((await params).slug);
  return indexing.pageMetadata({
    title: post.title,
    description: post.description,
    path: `/blog/${post.slug}`,   // becomes an absolute canonical URL
    pass: post.ready,             // false keeps this page noindex after launch too
  });
}
```

`indexing.pageRobots(pass)` gives just the robots value if you build the rest of the metadata yourself.

### 3. The header

```ts
// next.config.ts
const config: NextConfig = {
  headers: async () => [...indexing.headers()],
};
```

A second lock behind the meta tag. It also covers responses that have no HTML head: images, PDFs, route handlers.

### 4. robots.txt

```ts
// app/robots.ts
export default function robots(): MetadataRoute.Robots {
  return indexing.robots();
}
```

### 5. Sitemap

```ts
// app/sitemap.xml/route.ts
export const dynamic = "force-static";

export function GET() {
  return indexing.sitemapIndex(listablePages());
}
```

```ts
// app/sitemaps/[shard]/route.ts
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return indexing.sitemapParams(listablePages());
}

export async function GET(_request: Request, { params }: { params: Promise<{ shard: string }> }) {
  return indexing.sitemapShard(listablePages(), (await params).shard);
}
```

`listablePages()` is yours. It returns the pages that may be listed once the site is open:

```ts
[
  { path: "/", type: "pages" },
  { path: "/blog/first-post", type: "blog", lastModified: "2026-03-09" },
]
```

### 6. llms.txt

```ts
// app/llms.txt/route.ts
export const dynamic = "force-static";

export function GET() {
  return indexing.llmsTxt({
    name: "Example Guides",
    description: "Short guides, each written from named sources.",
    details: "Every figure on this site is taken from a named source.",
    hubs: [{ path: "/", title: "Home", note: "Where to start" }],
    headings: { blog: "Guides" },
    pages: listablePages(), // each with a title, and a description if you have one
  });
}
```

### 7. The test

```ts
// tests/indexing.test.ts
import path from "node:path";
import { describeIndexingLock } from "next-indexing-kit/vitest";
import { GET as llmsTxt } from "../app/llms.txt/route";
import robots from "../app/robots";
import { GET as sitemapIndex } from "../app/sitemap.xml/route";
import { indexing } from "../lib/indexing";
import nextConfig from "../next.config";

describeIndexingLock({
  indexing,
  expectIndexable: false,
  appDir: path.join(import.meta.dirname, "..", "app"),
  importModule: (file) => import(/* @vite-ignore */ file),
  expectUrls: ["/", "/blog/first-post"],
  robots,
  sitemapIndex,
  llmsTxt,
  headers: () => nextConfig.headers?.(),
});
```

`importModule` has to be written in your test file. That way vitest, not Node, imports your pages, so TypeScript, JSX and your path aliases work.

### Launch day

One pull request, two lines:

```diff
- export const SITE_INDEXABLE = false;
+ export const SITE_INDEXABLE = true;
```

```diff
-   expectIndexable: false,
+   expectIndexable: true,
```

If only one of them changes, the test fails. That is the point: the site cannot open by accident, and it cannot open without the change showing up in review.

## What you get, in detail

### Hidden does not mean blocked

While the site is hidden, `robots.txt` still **allows** crawling. This looks backwards and is deliberate. A crawler that is blocked in robots.txt never fetches the page, so it never sees `noindex`, and a search engine can still list a blocked URL it found through a link. `noindex` only works on pages that can be fetched.

For the same reason `disallow: ["/"]` throws. To hide the site, set `indexable: false`.

### Sitemaps that only say true things

- **`<lastmod>` is written only for a real date.** `"2026-03-09"`, an ISO date-time with a time zone, a `Date`, or milliseconds. An empty value, a day that does not exist (`2026-02-30`), zero, a number that looks like Unix seconds (before 1973 when read as milliseconds), or a moment more than a day in the future is left out. There is no fallback to the build time: a sitemap that stamps every URL with "now" on each deploy teaches search engines to ignore its dates.
- **Sharded by page type**, 5,000 URLs per file by default (the protocol's limit is 50,000). `/sitemap.xml` is an index; shards are `/sitemaps/blog-1.xml`, `/sitemaps/blog-2.xml`. One slow or broken page type does not take the others down with it, and Search Console reports coverage per shard.
- **A shard's `<lastmod>` in the index** is the newest real date among its pages.
- **Stable.** Pages are sorted by path inside a type, so a shard's contents do not shuffle between builds.
- **Clean.** Paginated URLs (`/blog/page/2`, `?page=2`), paths with `//`, and duplicates are dropped. Trailing slashes are trimmed. Only `<loc>`, `<lastmod>` and hreflang alternates are written, no `priority` or `changefreq`.

### hreflang alternates

A page with translated versions can list them with `alternates`, a language code to path:

```ts
const about = { en: "/en/about", de: "/de/about", "x-default": "/about" };
const pages = [
  { path: "/en/about", alternates: about },
  { path: "/de/about", alternates: about },
];
```

Each of those `<url>` entries then gets one `<xhtml:link rel="alternate" hreflang="..." href="..."/>` per language, with absolute URLs on your origin, and the shard's `<urlset>` declares `xmlns:xhtml="http://www.w3.org/1999/xhtml"`. This is the sitemap format in Google's [localized versions guide](https://developers.google.com/search/docs/specialty/international/localized-versions), which builds on the [sitemaps.org protocol](https://www.sitemaps.org/protocol.html)'s namespace extensions.

- List every version under each version, the page itself included, as Google asks. The kit does not add the page's own language for you; it cannot know it.
- Language codes are `en`, `en-GB`, `zh-Hant`, `zh-Hans-US` or `x-default`. Anything else throws.
- Alternate paths go through the same cleaning as `path`: one that would be dropped from the sitemap (pagination, `//`, a full URL) is skipped.
- A shard with no alternates is written exactly as before, without the `xhtml` namespace.

### Large sites: shards from a database

When there are too many pages to load at once, plan the shards from counts and read one slice per request:

```ts
import { parseShardId, planShards, shardXml, sitemapIndexXml } from "next-indexing-kit";

// app/sitemap.xml/route.ts
export async function GET() {
  const plan = indexing.indexable ? planShards({ stores: await countStores(), posts: await countPosts() }) : [];
  return new Response(sitemapIndexXml(plan, indexing.origin), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}

// app/sitemaps/[shard]/route.ts
export async function GET(_request: Request, { params }: { params: Promise<{ shard: string }> }) {
  const slice = parseShardId((await params).shard); // "stores-2.xml" -> { type: "stores", part: 2, offset: 5000, limit: 5000 }
  if (!slice || !indexing.indexable) return new Response("Not found", { status: 404 });
  const rows = await listStores({ offset: slice.offset, limit: slice.limit });
  if (rows.length === 0) return new Response("Not found", { status: 404 });
  const pages = rows.map((row) => ({ path: `/stores/${row.slug}`, lastModified: row.updatedAt }));
  return new Response(shardXml(pages, indexing.origin), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
```

Order the query by something stable (an id or a slug), or URLs will move between shards.

### An index for `generateSitemaps`

`generateSitemaps` splits a large sitemap into `/products/sitemap/0.xml`, `/products/sitemap/1.xml` and so on, but Next.js writes no index that lists them ([discussion](https://github.com/vercel/next.js/discussions/61025)). Keep your `sitemap.ts` files and add one route:

```ts
// app/sitemap-index.xml/route.ts
import { generateSitemaps } from "../products/sitemap";

export const dynamic = "force-static";

export async function GET() {
  return indexing.nextSitemapIndex([
    { path: "/" }, // app/sitemap.ts, served at /sitemap.xml
    { path: "/products", ids: await generateSitemaps() }, // app/products/sitemap.ts
  ]);
}
```

- Set `sitemapPath: "/sitemap-index.xml"` in `createIndexing`, so robots.txt names the index. If you have no `app/sitemap.ts`, the index can be at `/sitemap.xml` instead and you need no `sitemapPath`. With `app/sitemap.ts` it cannot: both would own that URL ([vercel/next.js#87314](https://github.com/vercel/next.js/issues/87314)).
- For a `<lastmod>` in the index, return `lastModified` next to each `id` from `generateSitemaps`. Next.js ignores it; the index writes it when it is a real date.
- While the site is hidden the index is empty. Wrap what each `sitemap.ts` returns in `indexing.listed([...])`, so those are empty too.
- Ids may use letters, digits, `.`, `_`, `~` and `-`. Anything else throws, and so does an index that would list itself.
- Include `basePath` in `path` and `sitemapPath` if your app has one.

A complete app is in [`examples/generate-sitemaps`](examples/generate-sitemaps). CI builds it on every Next.js version listed under [Install](#install) and fetches each sitemap that the index names.

### robots.txt and AI crawlers

`indexing.robots()` names the crawlers it welcomes, so none is left to guess from the `*` rule, and applies one of three AI policies:

| `ai` | Training crawlers | AI search crawlers | User-triggered fetchers |
| --- | --- | --- | --- |
| `"allow"` (default) | welcome | welcome | welcome |
| `"block-training"` | refused | welcome | welcome |
| `"block-all"` | refused | refused | refused |

Classic search engines (`Googlebot`, `Bingbot`, `DuckDuckBot`, `Applebot`) are never affected by the AI policy.

| Group | Names |
| --- | --- |
| Training | `GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `CCBot`, `meta-externalagent`, `Amazonbot` |
| AI search | `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `DuckAssistBot` |
| User-triggered | `ChatGPT-User`, `Claude-User`, `Perplexity-User`, `MistralAI-User` |

Add your own with `alsoAllow: ["ExampleBot"]` and `alsoBlock: ["BadBot"]`.

Three honest caveats:

- **This grouping is our reading of what each operator has published, and it will go out of date.** Operators add, rename and repurpose crawlers. Check a name against the operator's own documentation before you rely on it.
- **The list is short on purpose.** For a comprehensive, maintained list of AI crawlers, use [ai.robots.txt](https://github.com/ai-robots-txt/ai.robots.txt) (MIT) and pass the names you want through `alsoBlock`. This package does not copy that project's data.
- **robots.txt is a request.** Well-behaved crawlers honour it. It does not stop a crawler that ignores it; that takes a firewall or your CDN's bot controls.

### Content signals

The `ai` policy says which crawlers may fetch pages. [Content signals](https://contentsignals.org/) say what a crawler may do with a page it has fetched:

```ts
createIndexing({
  indexable: true,
  origin: "https://example.com",
  contentSignals: { search: true, aiInput: true, aiTrain: false },
});
```

```text
User-Agent: *
Allow: /
Content-Signal: search=yes, ai-input=yes, ai-train=no
```

| Signal | Use of the page |
| --- | --- |
| `search` | a search index, with links and short excerpts |
| `aiInput` | input to a model that answers a question: grounding, retrieval, AI search answers |
| `aiTrain` | training or fine-tuning a model |

A signal you leave out states no preference. The line is repeated for every group of welcome crawlers, because a crawler reads only the group that names it.

- **On Next.js before 16.3, `app/robots.ts` drops this line without a warning.** Delete `app/robots.ts` and serve the text yourself; this works on every version:

  ```ts
  // app/robots.txt/route.ts
  export const dynamic = "force-static";

  export function GET() {
    return indexing.robotsTxt();
  }
  ```

- **It has to agree with the rest.** `aiTrain: true` with `ai: "block-training"` throws, and so does `search: false`: to stay out of search, use `indexable: false`. While the site is hidden, only the `no` signals are sent.
- **It is a stated preference, not a block**, and it is young: Cloudflare's scheme, submitted to the IETF as a [draft](https://datatracker.ietf.org/doc/draft-romm-aipref-contentsignals/) that is not a standard. We know of no public list of crawlers that honour it.
- **Search Console may report "Syntax not understood"** for the line. [Cloudflare says](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/) it has seen no effect on crawling from that.
- If Cloudflare manages your robots.txt, it adds its own line. Set the signals in one place only.

### llms.txt

`llmsTxt` writes the layout proposed at [llmstxt.org](https://llmstxt.org): an H1, a summary in a blockquote, optional paragraphs, then H2 sections of links, with an `Optional` section for page types you name in `optional`. A hub is listed under "Key pages" only when its path is among the pages being published, so the file never links to a page that is not there.

llms.txt is a proposal, not a standard, and we have no evidence that any particular assistant reads it. It is cheap to serve and harmless; do not expect it to change anything measurable.

### www redirect

Two hosts serving the same pages is the other common way to confuse an index. In `proxy.ts` (`middleware.ts` before Next.js 16):

```ts
export function proxy(request: NextRequest) {
  const target = indexing.wwwRedirect(request);
  return target ? NextResponse.redirect(target, 308) : NextResponse.next();
}
```

It redirects only the site's own `www.` host, and always builds the target from your configured origin. Host headers come from the client, so `www.evil.example` gets no redirect and can never appear in a `Location` header.

## The test helpers

`next-indexing-kit/vitest` exports `describeIndexingLock(options)`:

| Option | |
| --- | --- |
| `indexing` | The object from `createIndexing` |
| `expectIndexable` | What the switch should be. The suite fails if the two differ |
| `appDir` | Absolute path of your `app` directory |
| `importModule` | `(file) => import(file)`, written in your test file |
| `expectUrls` | URLs that must be among those checked, so a loader that returns nothing cannot pass silently |
| `minRoutes` | Fail unless at least this many URLs were checked |
| `params` | Params for dynamic routes without `generateStaticParams`: `{ "/shop/[id]": [{ id: "1" }] }` |
| `skip` | Route patterns to leave out |
| `robots`, `sitemapIndex`, `llmsTxt`, `headers` | Your real handlers, so the test checks what you serve and not only what the kit would produce. `robots` may return the `app/robots.ts` object, the robots.txt text, or a `Response` |
| `paramsAsPromise` | `false` for Next.js 14, where `params` is a plain object |

While hidden it checks: no route is indexable; robots.txt allows crawling and names no sitemap; `X-Robots-Tag: noindex` is sent on every path; the sitemap index lists nothing; llms.txt links to nothing. Once open it checks that robots.txt names the sitemap and the site-wide noindex header is gone.

A failure reads like this:

```text
IndexingLockError: The site is meant to be hidden from search, but:
  - /pricing is indexable (no robots value on the page or any layout)
  - /blog/first-post is indexable (robots from its page)
  - /shop/[id] was not checked: dynamic route without generateStaticParams: pass params for it, or list it in skip
```

A route that cannot be checked is a failure, not a pass.

Not using vitest? `next-indexing-kit/testing` has the same checks as plain functions that throw: `assertNoIndexableRoutes`, `assertRobotsWhileHidden`, `assertSitemapEmpty`, `assertLlmsTxtEmpty`, `assertNoindexHeader`, `assertInFirstHtml`, plus `checkRoutes` and `isIndexable` if you want the raw results.

### Is the text in the first HTML?

A page can be indexable and still arrive empty: the text is built in the browser, or waits in a hidden block that a script moves into place. React does the second on purpose for `<Suspense>`, and since 19.2 also for a large boundary that waits for nothing ([vercel/next.js#91806](https://github.com/vercel/next.js/issues/91806)). A reader without JavaScript sees the fallback.

`assertInFirstHtml` takes the HTML your server sent and a few texts the page is about:

```ts
import { assertInFirstHtml } from "next-indexing-kit/testing";

const html = await (await fetch("http://127.0.0.1:3000/guide")).text();
assertInFirstHtml(html, ["How to choose a lamp", "Start with the size of the room."], "/guide");
```

```text
IndexingLockError: /guide hides text from readers without JavaScript:
  - "Start with the size of the room." is sent late, in a hidden block that a script moves into place: a Suspense boundary shows its fallback first
```

Run it against `next build` and `next start`; `next dev` sends different HTML. `placeInHtml(html, texts)` returns the place of each text (`visible`, `streamed`, `hidden`, `script` or `missing`) without throwing.

It reads HTML, not CSS: text hidden by a class counts as visible. Spaces are ignored in the comparison. Next.js may send some crawlers a different response from the one your test gets, so set the `User-Agent` header in `fetch` if you want to check for a particular crawler.

### A robots.txt file instead of `app/robots.ts`

If robots.txt is a static file in `public/` or comes from a route handler, pass its text. `assertRobotsWhileHidden` accepts a string, and `parseRobotsTxt(text)` gives the same shape `app/robots.ts` returns:

```ts
import { readFileSync } from "node:fs";

describeIndexingLock({
  // ...
  robots: () => readFileSync(path.join(import.meta.dirname, "..", "public", "robots.txt"), "utf8"),
});
```

Groups are read as [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html) defines them: one or more `User-agent` lines and the rules after them. Comments, blank lines and fields other than `User-agent`, `Allow`, `Disallow` and `Sitemap` are ignored, and field names are case-insensitive.

### What the route check does and does not see

It reads metadata by importing your page and layout modules and calling `generateMetadata`. It does not render pages or run a server. So it sees:

- `metadata` and `generateMetadata` on pages and layouts, including nested layouts and route groups;
- every param set from `generateStaticParams`;
- a `googleBot` override that re-opens a page the general rule closed.

It does not see:

- a `<meta name="robots">` tag written by hand in JSX;
- robots values that depend on the request (cookies, headers, search params);
- pages under the Pages Router.

The `X-Robots-Tag` header is the backstop for the first two: it is applied to every response whatever the page renders.

## Without `createIndexing`

Every piece is exported on its own: `buildShards`, `planShards`, `parseShardId`, `sitemapIndexXml`, `nextSitemapIndexXml`, `shardXml`, `sitemapPath`, `realLastmod`, `buildRobots`, `robotsTxt`, `llmsTxt`, `wwwRedirectUrl`, and the crawler lists `SEARCH_CRAWLERS`, `AI_SEARCH_CRAWLERS`, `AI_USER_AGENTS`, `AI_TRAINING_CRAWLERS`. All typed. The XML and text builders do not import `next`, so they work in any framework.

## How it compares

| | next-indexing-kit | [next-sitemap](https://github.com/iamvishnusankar/next-sitemap) | Next.js built-ins (`app/sitemap.ts`, `app/robots.ts`) |
| --- | --- | --- | --- |
| Sitemap from your routes automatically | No, you pass the pages | Yes, from the build output | No, you return the entries |
| Split large sitemaps | Yes, by page type | Yes (`sitemapSize`) | Yes (`generateSitemaps`) |
| Index of the split sitemaps | Yes, also for `generateSitemaps` | Yes | No |
| `<lastmod>` | Only real dates you supply | `autoLastmod`, on by default | What you return |
| robots.txt | Yes, with an AI-crawler policy and content signals | Yes (`generateRobotsTxt`, custom policies) | Yes, you write the rules |
| Site-wide indexable switch | Yes | No | No |
| Robots meta and `X-Robots-Tag` tied to the same switch | Yes | No | No |
| llms.txt | Yes | No | No |
| Test that fails when a page is indexable too early | Yes | No | No |
| Image, video and news sitemaps, alternate languages | No | Yes | Partly |
| Pages Router | No | Yes | No |

What the others do better:

- **next-sitemap** needs far less wiring. It reads your build output and writes the sitemap and robots.txt for you, supports the Pages Router, and handles Google News, image and video sitemaps and alternate-language links. If your site is already public and you only need a sitemap, it is the simpler choice.
- **The Next.js built-ins** need no package at all, are documented by the framework, and are enough for a small site that was never meant to be hidden.

What this kit adds is the part neither covers: a single place that decides whether the site is indexable, every surface reading from it, and a test that proves they agree.

next-sitemap facts are from its README as of December 2026. The Next.js column is from memory of the framework's documentation and was not re-checked for this release; confirm against the current docs.

## Limits

- **App Router only.**
- **Tested on Next.js 14, 15 and 16.** CI covers 14.0.0, the newest 14.x and 15.x, and 16; minor versions in between are not tested one by one. See [Install](#install) for what 14 and 15 need.
- **You supply the page list.** The kit does not discover routes for the sitemap.
- **No image, video or news sitemap extensions.** hreflang alternates are supported.
- **The route check reads metadata, it does not render.** See [what it does and does not see](#what-the-route-check-does-and-does-not-see).
- **`noindex` is not access control.** A hidden site is still public to anyone with the URL. Put a staging site behind authentication if its content is private.

## Related

[ai-crawlers](https://github.com/victor-studios/ai-crawlers) (verified AI crawler data for robots.txt rules); [indexnow-action](https://github.com/victor-studios/indexnow-action) (submit the sitemap to IndexNow after each deploy).

## Contributing

Bug reports and focused pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE) © Victor Studios

---

Built by [Victor Studios](https://github.com/victor-studios). Documentation: [victor-studios.github.io/open-source](https://victor-studios.github.io/open-source/packages/next-indexing-kit). Extracted from the indexing layer of our own content sites.
