import type { Metadata, MetadataRoute } from "next";
import { type LlmsInput, llmsTxt } from "./llms.js";
import { normalizeOrigin } from "./origin.js";
import { wwwRedirectUrl } from "./redirect.js";
import { type AiPolicy, buildRobots, type ContentSignals, robotsTxt } from "./robots.js";
import {
  buildShards,
  DEFAULT_SHARD_SIZE,
  DEFAULT_SHARD_TYPE,
  DEFAULT_SITEMAPS_PATH,
  type NextSitemapFile,
  nextSitemapIndexXml,
  type SitemapPage,
  shardXml,
  sitemapIndexXml,
} from "./sitemap.js";

export interface IndexingOptions {
  /**
   * THE switch. While false: every page is `noindex, nofollow`, every response carries
   * `X-Robots-Tag: noindex, nofollow`, the sitemap and llms.txt list nothing, and robots.txt names no
   * sitemap. Pass a constant from your code, not an environment variable, so opening the site is a
   * reviewed change and a stray setting on one deployment cannot do it.
   */
  indexable: boolean;
  /** The public origin: `https://example.com`. */
  origin: string;
  /** What AI crawlers may do. Default `allow`. */
  ai?: AiPolicy;
  /** Path prefixes no crawler should fetch: `["/api/"]`. */
  disallow?: readonly string[];
  /** More crawler names to welcome by name in robots.txt. */
  alsoAllow?: readonly string[];
  /** More crawler names to refuse in robots.txt. */
  alsoBlock?: readonly string[];
  /**
   * What crawlers may do with a page after fetching it, as `Content-Signal` lines in robots.txt:
   * `{ search: true, aiInput: true, aiTrain: false }`. On Next.js before 16.3, serve them with `robotsTxt()`.
   */
  contentSignals?: ContentSignals;
  /** Where the sitemap index is served, for the `Sitemap:` line of robots.txt. Default `/sitemap.xml`. */
  sitemapPath?: string;
  /** URLs per sitemap shard. Default 5000. */
  shardSize?: number;
  /** Where shard files are served. Default `/sitemaps`. */
  sitemapsPath?: string;
  /** A fixed clock, for tests. */
  now?: () => Date;
}

/** The robots value a page ends up with. */
export type PageRobots = { index: boolean; follow: boolean };

/** An entry for `headers()` in `next.config`. */
export interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

export interface PageMetadataInput {
  title: string;
  description: string;
  /** Path from the site root. Becomes the canonical URL. */
  path: string;
  /** False keeps this page out of search even when the site is open: a thin page, a draft. Default true. */
  pass?: boolean;
}

export const NOINDEX_HEADER = { key: "X-Robots-Tag", value: "noindex, nofollow" } as const;
const XML = { "Content-Type": "application/xml; charset=utf-8" };
const TEXT = { "Content-Type": "text/plain; charset=utf-8" };

export interface Indexing {
  /** The switch, as given. */
  readonly indexable: boolean;
  /** The public origin, without a trailing slash. */
  readonly origin: string;
  /** Absolute URL for a path. */
  url(path: string): string;
  /** Robots value for the root layout's metadata. */
  siteRobots(): PageRobots;
  /**
   * Robots value for one page. `pass` is the page's own verdict (a quality gate, a draft flag).
   * Hidden site: `noindex, nofollow` whatever `pass` says. Open site: `index, follow` when it passes,
   * `noindex, follow` when it does not.
   */
  pageRobots(pass?: boolean): PageRobots;
  /** Title, description, absolute canonical, robots and Open Graph basics for one page. */
  pageMetadata(input: PageMetadataInput): Metadata;
  /** Spread into `headers()` in next.config: the `X-Robots-Tag` lock while hidden, nothing once open. */
  headers(): HeaderRule[];
  /** The value for `app/robots.ts`. */
  robots(): MetadataRoute.Robots;
  /** Response for `app/robots.txt/route.ts`: the same rules as `robots()`, with content signals on every Next.js version. */
  robotsTxt(): Response;
  /** The pages that may be listed anywhere: all of them once open, none while hidden. */
  listed<T>(pages: readonly T[]): T[];
  /** Response for `app/sitemap.xml/route.ts`: the sitemap index. */
  sitemapIndex(pages: readonly SitemapPage[]): Response;
  /**
   * The sitemap index for `sitemap.ts` files that Next.js serves itself, with or without `generateSitemaps`.
   * Lists nothing while hidden. Wrap the entries those files return in `listed()`, so they are empty while hidden too.
   */
  nextSitemapIndex(files: readonly NextSitemapFile[]): Response;
  /** `generateStaticParams` for `app/sitemaps/[shard]/route.ts`. */
  sitemapParams(pages: readonly SitemapPage[]): { shard: string }[];
  /** Response for `app/sitemaps/[shard]/route.ts`. 404 for a shard that does not exist. */
  sitemapShard(pages: readonly SitemapPage[], shard: string): Response;
  /** Response for `app/llms.txt/route.ts`. Lists no pages while hidden. */
  llmsTxt(input: Omit<LlmsInput, "origin">): Response;
  /** Redirect target for a request on the site's `www.` host, or null. For `proxy.ts` / `middleware.ts`. */
  wwwRedirect(request: { headers: { get(name: string): string | null }; url: string }): URL | null;
}

/**
 * Bind the switch and the origin once, and get every indexing surface from the same object.
 *
 * ```ts
 * // lib/indexing.ts
 * export const SITE_INDEXABLE = false;
 * export const indexing = createIndexing({ indexable: SITE_INDEXABLE, origin: "https://example.com" });
 * ```
 */
export function createIndexing(options: IndexingOptions): Indexing {
  if (typeof options.indexable !== "boolean") {
    throw new Error(`next-indexing-kit: indexable must be true or false (got ${JSON.stringify(options.indexable)})`);
  }
  const indexable = options.indexable;
  const origin = normalizeOrigin(options.origin);
  const size = options.shardSize ?? DEFAULT_SHARD_SIZE;
  const sitemapsPath = options.sitemapsPath ?? DEFAULT_SITEMAPS_PATH;
  const sitemapPath = options.sitemapPath ?? "/sitemap.xml";
  const clock = options.now ?? (() => new Date());
  // A static export needs at least one file per dynamic route, so a site with nothing listed gets one empty shard.
  const emptyShard = `${DEFAULT_SHARD_TYPE}-1`;

  const url = (path: string): string => {
    if (!path.startsWith("/")) throw new Error(`next-indexing-kit: a path must start with a slash (got ${JSON.stringify(path)})`);
    return `${origin}${path}`;
  };
  const listed = <T>(pages: readonly T[]): T[] => (indexable ? [...pages] : []);
  const shards = (pages: readonly SitemapPage[]) => buildShards(listed(pages), size, clock());
  const pageRobots = (pass = true): PageRobots => (indexable && pass ? { index: true, follow: true } : { index: false, follow: indexable });

  // Validates the robots options now, so a bad one fails when the module loads.
  const robotsOptions = {
    indexable,
    origin,
    ai: options.ai,
    disallow: options.disallow,
    alsoAllow: options.alsoAllow,
    alsoBlock: options.alsoBlock,
    contentSignals: options.contentSignals,
    sitemapPath,
  };
  // Checked as an open site too, so a bad sitemapPath does not wait for launch day to fail.
  buildRobots({ ...robotsOptions, indexable: true });
  buildShards([], size);

  return {
    indexable,
    origin,
    url,
    siteRobots: () => pageRobots(true),
    pageRobots,
    pageMetadata(input) {
      const canonical = url(input.path);
      return {
        title: input.title,
        description: input.description,
        alternates: { canonical },
        robots: pageRobots(input.pass ?? true),
        openGraph: { title: input.title, description: input.description, url: canonical },
      };
    },
    headers: () => (indexable ? [] : [{ source: "/:path*", headers: [{ ...NOINDEX_HEADER }] }]),
    robots: () => buildRobots(robotsOptions),
    robotsTxt: () => new Response(robotsTxt(buildRobots(robotsOptions)), { headers: TEXT }),
    listed,
    sitemapIndex: (pages) => new Response(sitemapIndexXml(shards(pages), origin, { sitemapsPath, now: clock() }), { headers: XML }),
    nextSitemapIndex(files) {
      // Built from every file even while hidden, so a bad path or id fails before launch.
      const now = clock();
      const open = nextSitemapIndexXml(files, origin, { indexPath: sitemapPath, now });
      return new Response(indexable ? open : nextSitemapIndexXml([], origin, { now }), { headers: XML });
    },
    sitemapParams(pages) {
      const params = shards(pages).map((shard) => ({ shard: `${shard.id}.xml` }));
      return params.length ? params : [{ shard: `${emptyShard}.xml` }];
    },
    sitemapShard(pages, shard) {
      const id = shard.endsWith(".xml") ? shard.slice(0, -4) : shard;
      const all = shards(pages);
      const found = all.find((item) => item.id === id) ?? (all.length === 0 && id === emptyShard ? { id, pages: [] } : undefined);
      if (!found) return new Response("Not found", { status: 404, headers: TEXT });
      return new Response(shardXml(found.pages, origin, { now: clock() }), { headers: XML });
    },
    llmsTxt: (input) => new Response(llmsTxt({ ...input, origin, pages: listed(input.pages) }), { headers: TEXT }),
    wwwRedirect: (request) =>
      wwwRedirectUrl({
        origin,
        forwardedHost: request.headers.get("x-forwarded-host"),
        host: request.headers.get("host"),
        url: request.url,
      }),
  };
}
