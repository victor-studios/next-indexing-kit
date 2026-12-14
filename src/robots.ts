import type { MetadataRoute } from "next";
import { AI_SEARCH_CRAWLERS, AI_TRAINING_CRAWLERS, AI_USER_AGENTS, SEARCH_CRAWLERS } from "./crawlers.js";
import { normalizeOrigin } from "./origin.js";

/**
 * What AI crawlers may do.
 * - `allow`: every named AI crawler is welcome.
 * - `block-training`: training crawlers are refused; AI search crawlers and user-triggered fetchers are welcome.
 * - `block-all`: every named AI crawler is refused. Classic search engines are not affected.
 */
export type AiPolicy = "allow" | "block-training" | "block-all";

export interface RobotsOptions {
  /** The site-wide switch. While false, the sitemap is not named. */
  indexable: boolean;
  /** The public origin: `https://example.com`. */
  origin: string;
  /** Default `allow`. */
  ai?: AiPolicy;
  /** Path prefixes no crawler should fetch: `["/api/", "/admin"]`. Never `/`. */
  disallow?: readonly string[];
  /** Path of the sitemap index. Default `/sitemap.xml`. */
  sitemapPath?: string;
  /** More crawler names to welcome by name. */
  alsoAllow?: readonly string[];
  /** More crawler names to refuse. */
  alsoBlock?: readonly string[];
}

type Rule = Extract<MetadataRoute.Robots["rules"], unknown[]>[number];

const unique = (names: readonly string[]): string[] => [...new Set(names)];

/**
 * The value for `app/robots.ts`.
 *
 * Crawling stays allowed while the site is hidden. A crawler that is blocked in robots.txt never
 * sees a page's `noindex`, and search engines can still list a blocked URL they found through a
 * link. Pages are kept out of search with `noindex` (meta tag and `X-Robots-Tag`), which only works
 * if the page can be fetched. For the same reason `disallow: ["/"]` is refused.
 *
 * Welcome crawlers are named, so none is left to guess from the wildcard rule.
 */
export function buildRobots(options: RobotsOptions): MetadataRoute.Robots {
  const origin = normalizeOrigin(options.origin);
  const disallow = unique(options.disallow ?? []);
  for (const path of disallow) {
    if (!path.startsWith("/")) throw new Error(`next-indexing-kit: disallow paths must start with a slash (got ${JSON.stringify(path)})`);
    if (path === "/" || path === "/*") {
      throw new Error(
        'next-indexing-kit: do not disallow "/". A blocked crawler cannot read noindex, so blocked pages can still be listed. Set indexable: false to hide the site.',
      );
    }
  }
  const policy = options.ai ?? "allow";
  if (policy !== "allow" && policy !== "block-training" && policy !== "block-all") {
    throw new Error(`next-indexing-kit: ai must be "allow", "block-training" or "block-all" (got ${JSON.stringify(policy)})`);
  }

  const blocked = unique([
    ...(policy === "allow" ? [] : AI_TRAINING_CRAWLERS),
    ...(policy === "block-all" ? [...AI_SEARCH_CRAWLERS, ...AI_USER_AGENTS] : []),
    ...(options.alsoBlock ?? []),
  ]);
  const refused = new Set(blocked.map((name) => name.toLowerCase()));
  const welcome = unique([
    ...SEARCH_CRAWLERS,
    ...AI_SEARCH_CRAWLERS,
    ...AI_USER_AGENTS,
    ...AI_TRAINING_CRAWLERS,
    ...(options.alsoAllow ?? []),
  ]).filter((name) => !refused.has(name.toLowerCase()));

  const open = disallow.length ? { allow: "/", disallow } : { allow: "/" };
  const rules: Rule[] = [
    { userAgent: "*", ...open },
    { userAgent: welcome, ...open },
  ];
  if (blocked.length) rules.push({ userAgent: blocked, disallow: "/" });

  if (!options.indexable) return { rules };
  const sitemapPath = options.sitemapPath ?? "/sitemap.xml";
  if (!sitemapPath.startsWith("/"))
    throw new Error(`next-indexing-kit: sitemapPath must start with a slash (got ${JSON.stringify(sitemapPath)})`);
  return { rules, sitemap: `${origin}${sitemapPath}` };
}
