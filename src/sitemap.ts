import { type LastModified, latestLastmod, realLastmod } from "./dates.js";
import { encodeUrl, escapeXml, normalizeOrigin } from "./origin.js";

/** One URL for the sitemap. */
export interface SitemapPage {
  /** Path from the site root, starting with a slash: `/blog/my-post`. */
  path: string;
  /** Groups pages into shards: `blog`, `stores`. Lower-case letters, digits and hyphens. Default `pages`. */
  type?: string;
  /** When the page's content last changed. Left out of the sitemap unless it is a real date. */
  lastModified?: LastModified;
  /**
   * Language versions of this page, for hreflang: language code to path, such as
   * `{ en: "/en/about", de: "/de/about", "x-default": "/about" }`. Include the page's own language:
   * Google asks for every version, the page itself too, under each `<url>`.
   * https://developers.google.com/search/docs/specialty/international/localized-versions
   */
  alternates?: Readonly<Record<string, string>>;
}

export interface Shard {
  /** `<type>-<n>`, for example `blog-1`. The file is served as `<id>.xml`. */
  id: string;
  pages: SitemapPage[];
}

/** URLs per shard. Small enough that one shard stays quick to build and well under the protocol limit. */
export const DEFAULT_SHARD_SIZE = 5000;
/** The sitemap protocol allows at most this many URLs in one file. */
export const MAX_SHARD_SIZE = 50_000;
export const DEFAULT_SHARD_TYPE = "pages";
export const DEFAULT_SITEMAPS_PATH = "/sitemaps";

const TYPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PAGE_QUERY = /(?:^|&)page=\d+(?:&|$)/;
const PAGE_PATH = /\/page\/\d+\/?$/;

function checkSize(size: number): number {
  if (!Number.isInteger(size) || size < 1 || size > MAX_SHARD_SIZE) {
    throw new Error(`next-indexing-kit: shard size must be a whole number from 1 to ${MAX_SHARD_SIZE} (got ${size})`);
  }
  return size;
}

function checkType(type: string): string {
  if (!TYPE.test(type)) {
    throw new Error(`next-indexing-kit: page type ${JSON.stringify(type)} must be lower-case letters, digits and hyphens, such as "blog"`);
  }
  return type;
}

/**
 * The path to list, or null when the URL must not be in a sitemap.
 *
 * Dropped: paths that do not start with a slash, paths with `//`, and paginated URLs
 * (`/blog/page/2`, `?page=2`), which are list views, not pages of their own.
 * A fragment is removed, and so is a trailing slash except on the root.
 */
export function sitemapPath(path: string): string | null {
  const hash = path.indexOf("#");
  const bare = hash === -1 ? path : path.slice(0, hash);
  const queryAt = bare.indexOf("?");
  const pathname = queryAt === -1 ? bare : bare.slice(0, queryAt);
  const search = queryAt === -1 ? "" : bare.slice(queryAt + 1);
  if (!pathname.startsWith("/") || pathname.includes("//") || /\s/.test(pathname)) return null;
  if (PAGE_QUERY.test(search) || PAGE_PATH.test(pathname)) return null;
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return search ? `${normalized}?${search}` : normalized;
}

/** Pages with sitemap-safe paths, real lastmod values only, and each path once. */
export function pagesForSitemap(pages: readonly SitemapPage[], now: Date = new Date()): SitemapPage[] {
  const seen = new Set<string>();
  const kept: SitemapPage[] = [];
  for (const page of pages) {
    const path = sitemapPath(page.path);
    if (!path) continue;
    // "/café", "/caf%C3%A9" and "/caf%c3%a9" are one URL.
    const url = encodeUrl(path).replace(/%[\da-f]{2}/gi, (escape) => escape.toUpperCase());
    if (seen.has(url)) continue;
    seen.add(url);
    const item: SitemapPage = { path, type: checkType(page.type ?? DEFAULT_SHARD_TYPE), lastModified: realLastmod(page.lastModified, now) };
    if (page.alternates) item.alternates = page.alternates;
    kept.push(item);
  }
  return kept;
}

/**
 * Group pages into shards by type, at most `size` URLs each, sorted by path so a shard's contents
 * do not shuffle between builds. Filter out pages that must not be indexed before calling this.
 */
export function buildShards(pages: readonly SitemapPage[], size: number = DEFAULT_SHARD_SIZE, now: Date = new Date()): Shard[] {
  checkSize(size);
  const byType = new Map<string, SitemapPage[]>();
  for (const page of pagesForSitemap(pages, now)) {
    const type = page.type ?? DEFAULT_SHARD_TYPE;
    const list = byType.get(type);
    if (list) list.push(page);
    else byType.set(type, [page]);
  }
  const shards: Shard[] = [];
  for (const [type, list] of byType) {
    const sorted = [...list].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    for (let i = 0; i < sorted.length; i += size) shards.push({ id: `${type}-${i / size + 1}`, pages: sorted.slice(i, i + size) });
  }
  return shards;
}

/** One planned shard of a large page type that is read from a database a slice at a time. */
export interface ShardSlice {
  id: string;
  type: string;
  /** 1-based part number. */
  part: number;
  /** Rows to skip. */
  offset: number;
  /** Rows to read. */
  limit: number;
}

/**
 * Shard ids from row counts, for sites too large to load every page to build the index.
 * `planShards({ stores: 12000, posts: 40 })` gives `stores-1`, `stores-2`, `stores-3`, `posts-1`.
 * A type with a count of zero gets no shard.
 */
export function planShards(counts: Readonly<Record<string, number>>, size: number = DEFAULT_SHARD_SIZE): ShardSlice[] {
  checkSize(size);
  const slices: ShardSlice[] = [];
  for (const [type, count] of Object.entries(counts)) {
    checkType(type);
    if (!Number.isFinite(count) || count < 0) throw new Error(`next-indexing-kit: count for "${type}" must be zero or more (got ${count})`);
    const parts = Math.ceil(count / size);
    for (let part = 1; part <= parts; part += 1) slices.push({ id: `${type}-${part}`, type, part, offset: (part - 1) * size, limit: size });
  }
  return slices;
}

/**
 * Read a shard id from a route parameter: `"stores-2.xml"` or `"stores-2"` gives type `stores`, part 2,
 * and the offset and limit to query. Null for anything that is not a shard id.
 */
export function parseShardId(param: string, size: number = DEFAULT_SHARD_SIZE): ShardSlice | null {
  checkSize(size);
  const match = /^([a-z0-9]+(?:-[a-z0-9]+)*)-([1-9]\d{0,8})(?:\.xml)?$/.exec(param);
  if (!match) return null;
  const type = match[1] as string;
  const part = Number(match[2]);
  return { id: `${type}-${part}`, type, part, offset: (part - 1) * size, limit: size };
}

/** An entry of the sitemap index: a built shard, or just an id with the date its newest page changed. */
export type IndexEntry = Shard | { id: string; lastModified?: LastModified };

export interface SitemapXmlOptions {
  /** Where the shard files are served. Default `/sitemaps`. */
  sitemapsPath?: string;
  /** The clock used to reject dates in the future. */
  now?: Date;
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9";
const XHTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
/**
 * An hreflang value as Google reads it: a language (ISO 639-1), optionally a script (ISO 15924)
 * and a region (ISO 3166-1 alpha-2), or `x-default`.
 * https://developers.google.com/search/docs/specialty/international/localized-versions
 */
const HREFLANG = /^(?:x-default|[a-z]{2}(?:-[a-z]{4})?(?:-[a-z]{2})?)$/i;

/** `<xhtml:link>` lines for a page's language versions. Paths that `sitemapPath` rejects are skipped. */
function alternateLinks(page: SitemapPage, root: string): string[] {
  if (!page.alternates) return [];
  const links: string[] = [];
  for (const [lang, path] of Object.entries(page.alternates)) {
    if (!HREFLANG.test(lang)) {
      throw new Error(
        `next-indexing-kit: hreflang ${JSON.stringify(lang)} must be a language code such as "en", "en-GB", "zh-Hant" or "x-default"`,
      );
    }
    const safe = sitemapPath(path);
    if (!safe) continue;
    links.push(`<xhtml:link rel="alternate" hreflang="${escapeXml(lang)}" href="${escapeXml(encodeUrl(`${root}${safe}`))}"/>`);
  }
  return links;
}

function basePath(path: string | undefined): string {
  const value = (path ?? DEFAULT_SITEMAPS_PATH).replace(/\/+$/, "");
  if (!value.startsWith("/") || value.includes("//"))
    throw new Error(`next-indexing-kit: sitemapsPath must start with one slash (got ${JSON.stringify(path)})`);
  return value;
}

/** The sitemap index: one `<sitemap>` per shard. A shard's lastmod is the newest real lastmod among its pages. */
export function sitemapIndexXml(entries: readonly IndexEntry[], origin: string, options: SitemapXmlOptions = {}): string {
  const root = normalizeOrigin(origin);
  const base = basePath(options.sitemapsPath);
  const now = options.now ?? new Date();
  const items = entries.map((entry) => {
    const lastmod =
      "pages" in entry
        ? latestLastmod(
            entry.pages.map((page) => page.lastModified),
            now,
          )
        : realLastmod(entry.lastModified, now);
    return `  <sitemap><loc>${escapeXml(`${root}${base}/${entry.id}.xml`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</sitemap>`;
  });
  return `${XML_HEAD}\n<sitemapindex xmlns="${NAMESPACE}">\n${items.join("\n")}${items.length ? "\n" : ""}</sitemapindex>\n`;
}

/**
 * One sitemap file. Only `<loc>`, `<lastmod>` when it is real, and `<xhtml:link>` hreflang
 * alternates when a page has them: no priority or changefreq.
 */
export function shardXml(pages: readonly SitemapPage[], origin: string, options: Pick<SitemapXmlOptions, "now"> = {}): string {
  const root = normalizeOrigin(origin);
  const now = options.now ?? new Date();
  if (pages.length > MAX_SHARD_SIZE)
    throw new Error(`next-indexing-kit: a sitemap file holds at most ${MAX_SHARD_SIZE} URLs (got ${pages.length})`);
  let hasAlternates = false;
  const items = pages.flatMap((page) => {
    const path = sitemapPath(page.path);
    if (!path) return [];
    const lastmod = realLastmod(page.lastModified, now);
    const links = alternateLinks(page, root);
    if (links.length) hasAlternates = true;
    return [
      `  <url><loc>${escapeXml(encodeUrl(`${root}${path}`))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}${links.join("")}</url>`,
    ];
  });
  const namespaces = hasAlternates ? `xmlns="${NAMESPACE}" xmlns:xhtml="${XHTML_NAMESPACE}"` : `xmlns="${NAMESPACE}"`;
  return `${XML_HEAD}\n<urlset ${namespaces}>\n${items.join("\n")}${items.length ? "\n" : ""}</urlset>\n`;
}

/** One `sitemap.ts` (or `sitemap.js`) file of a Next.js app, for `nextSitemapIndexXml`. */
export interface NextSitemapFile {
  /** URL path of the folder that holds the file: `/products` for `app/products/sitemap.ts`. Default `/`. Include `basePath` if you set one. */
  path?: string;
  /**
   * What the file's `generateSitemaps` returned. Leave it out for a file without `generateSitemaps`.
   * An entry may also carry the date its newest page changed.
   */
  ids?: readonly { id: string | number; lastModified?: LastModified }[];
  /** For a file without `generateSitemaps`: the date its newest page changed. */
  lastModified?: LastModified;
}

export interface NextSitemapIndexOptions {
  /** Where the index itself is served. A file at the same URL throws, because an index must not list itself. */
  indexPath?: string;
  /** The clock used to reject dates in the future. */
  now?: Date;
}

/** Ids that need no encoding, so the URL in the index is exactly the one Next.js serves. */
const SITEMAP_ID = /^[A-Za-z0-9_~-][A-Za-z0-9._~-]*$/;

/**
 * A sitemap index for sitemaps that Next.js builds from `sitemap.ts` files. Next.js serves
 * `<path>/sitemap/<id>.xml` for each id of `generateSitemaps`, and `<path>/sitemap.xml` for a file
 * without it, but it does not write an index that lists them.
 * https://nextjs.org/docs/app/api-reference/functions/generate-sitemaps
 */
export function nextSitemapIndexXml(files: readonly NextSitemapFile[], origin: string, options: NextSitemapIndexOptions = {}): string {
  const root = normalizeOrigin(origin);
  const now = options.now ?? new Date();
  const items = new Map<string, string | undefined>();
  for (const file of files) {
    const folder = encodeUrl((file.path ?? "/").replace(/\/+$/, ""));
    if ((folder !== "" && !folder.startsWith("/")) || folder.includes("//") || /[\s?#[\]]/.test(file.path ?? "")) {
      throw new Error(
        `next-indexing-kit: the path of a sitemap file must be a plain URL path such as "/products" (got ${JSON.stringify(file.path)})`,
      );
    }
    if (!file.ids) {
      const path = `${folder}/sitemap.xml`;
      if (path === encodeUrl(options.indexPath ?? "")) {
        throw new Error(
          `next-indexing-kit: the sitemap index cannot list itself. ${path} is both the index and a sitemap: serve the index elsewhere, such as /sitemap-index.xml, and set sitemapPath to it`,
        );
      }
      items.set(path, realLastmod(file.lastModified, now));
      continue;
    }
    for (const { id, lastModified } of file.ids) {
      if (!SITEMAP_ID.test(String(id))) {
        throw new Error(
          `next-indexing-kit: sitemap id ${JSON.stringify(id)} may only use letters, digits, ".", "_", "~" and "-", so that its URL needs no encoding`,
        );
      }
      items.set(`${folder}/sitemap/${id}.xml`, realLastmod(lastModified, now));
    }
  }
  if (items.size > MAX_SHARD_SIZE) {
    throw new Error(`next-indexing-kit: a sitemap index holds at most ${MAX_SHARD_SIZE} sitemaps (got ${items.size})`);
  }
  const lines = [...items].map(
    ([path, lastmod]) =>
      `  <sitemap><loc>${escapeXml(`${root}${path}`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</sitemap>`,
  );
  return `${XML_HEAD}\n<sitemapindex xmlns="${NAMESPACE}">\n${lines.join("\n")}${lines.length ? "\n" : ""}</sitemapindex>\n`;
}
