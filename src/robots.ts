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

/**
 * What a crawler may do with a page after fetching it, sent as a `Content-Signal` line in robots.txt.
 * `true` is `yes`, `false` is `no`, and a signal you leave out states no preference.
 * https://contentsignals.org/
 */
export interface ContentSignals {
  /** Build a search index and show links and short excerpts. To keep a site out of search, set `indexable: false` instead. */
  search?: true;
  /** Feed the page into a model to answer a question: grounding, retrieval, AI search answers. */
  aiInput?: boolean;
  /** Train or fine-tune a model. */
  aiTrain?: boolean;
}

export interface RobotsOptions {
  /** The site-wide switch. While false, the sitemap is not named. */
  indexable: boolean;
  /** The public origin: `https://example.com`. */
  origin: string;
  /** Default `allow`. */
  ai?: AiPolicy;
  /** Path prefixes no crawler should fetch: `["/api/", "/admin"]`. Never `/`. */
  disallow?: readonly string[];
  /**
   * Content signals for the crawlers that are welcome. While the site is hidden only the `no` signals are sent.
   * Next.js 16.3 and later write them from `app/robots.ts`. Earlier versions drop them without a warning, so serve
   * `robotsTxt()` from a route handler there.
   */
  contentSignals?: ContentSignals;
  /** Path of the sitemap index. Default `/sitemap.xml`. */
  sitemapPath?: string;
  /** More crawler names to welcome by name. */
  alsoAllow?: readonly string[];
  /** More crawler names to refuse. */
  alsoBlock?: readonly string[];
}

type Rule = Extract<MetadataRoute.Robots["rules"], unknown[]>[number];

const unique = (names: readonly string[]): string[] => [...new Set(names)];

/** The value of the `Content-Signal` line, or undefined when there is nothing to say. */
function contentSignal(options: RobotsOptions, policy: AiPolicy): string | undefined {
  const signals = options.contentSignals;
  if (!signals) return undefined;
  const { search, aiInput, aiTrain } = signals;
  for (const [name, value] of Object.entries(signals)) {
    if (name !== "search" && name !== "aiInput" && name !== "aiTrain") {
      throw new Error(`next-indexing-kit: unknown content signal ${JSON.stringify(name)}: use search, aiInput or aiTrain`);
    }
    if (value !== undefined && typeof value !== "boolean") {
      throw new Error(`next-indexing-kit: contentSignals.${name} must be true or false (got ${JSON.stringify(value)})`);
    }
  }
  if ((search as boolean | undefined) === false) {
    throw new Error("next-indexing-kit: contentSignals.search cannot be false. Set indexable: false to keep the site out of search.");
  }
  if (aiTrain === true && policy !== "allow") {
    throw new Error(`next-indexing-kit: contentSignals.aiTrain is true, but ai: "${policy}" refuses the training crawlers`);
  }
  if (aiInput === true && policy === "block-all") {
    throw new Error('next-indexing-kit: contentSignals.aiInput is true, but ai: "block-all" refuses the AI search crawlers');
  }
  const parts: string[] = [];
  const add = (label: string, value: boolean | undefined): void => {
    if (value === false) parts.push(`${label}=no`);
    else if (value && options.indexable) parts.push(`${label}=yes`);
  };
  add("search", search);
  add("ai-input", aiInput);
  add("ai-train", aiTrain);
  return parts.length ? parts.join(", ") : undefined;
}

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

  const signal = contentSignal(options, policy);
  const open: Omit<Rule, "userAgent"> = {
    allow: "/",
    ...(disallow.length ? { disallow } : {}),
    // A crawler reads only the group that names it, so the signal goes in every open group, not just "*".
    ...(signal ? { other: { "Content-Signal": signal } } : {}),
  };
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

const values = <T>(value: T | readonly T[] | null | undefined): T[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? [...value] : [value as T];

/**
 * robots.txt as text, from the value `app/robots.ts` returns, in the format Next.js 16.3 and later write.
 * For Next.js versions that drop the `other` lines of a rule, and for other frameworks.
 */
export function robotsTxt(robots: MetadataRoute.Robots): string {
  const groups = [robots.rules].flat().map((rule) => {
    const agents = values(rule.userAgent);
    const lines = [
      ...(agents.length ? agents : ["*"]).map((agent) => `User-Agent: ${agent}`),
      ...values(rule.allow).map((path) => `Allow: ${path}`),
      ...values(rule.disallow).map((path) => `Disallow: ${path}`),
    ];
    if (rule.crawlDelay) lines.push(`Crawl-delay: ${rule.crawlDelay}`);
    // The types of Next.js before 16.3 have no `other`.
    const other = (rule as { other?: Record<string, string | number | (string | number)[]> }).other ?? {};
    for (const [name, value] of Object.entries(other)) lines.push(...values(value).map((item) => `${name}: ${item}`));
    return `${lines.join("\n")}\n\n`;
  });
  const host = robots.host ? `Host: ${robots.host}\n` : "";
  return `${groups.join("")}${host}${values(robots.sitemap)
    .map((url) => `Sitemap: ${url}\n`)
    .join("")}`;
}
