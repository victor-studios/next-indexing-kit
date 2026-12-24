import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { SEARCH_CRAWLERS } from "./crawlers.js";
import { placeInHtml, type TextPlace } from "./first-html.js";

export { placeInHtml, type TextPlace } from "./first-html.js";

/**
 * Checks that fail when a site that should be hidden is not. They throw plain errors, so they work
 * in any test runner. `next-indexing-kit/vitest` wraps them in a ready-made vitest suite.
 */

const EXTENSIONS = ["tsx", "ts", "jsx", "js"];
const PAGE_FILES = new Set(EXTENSIONS.map((ext) => `page.${ext}`));

export type RouteParams = Record<string, string | string[]>;

/** True when a robots metadata value lets the page be indexed. No value at all means indexable: that is the web's default. */
export function isIndexable(robots: unknown): boolean {
  if (robots === undefined || robots === null) return true;
  if (typeof robots === "string") return !/\b(?:noindex|none)\b/i.test(robots);
  if (typeof robots === "object") {
    const value = robots as { index?: unknown; googleBot?: unknown };
    if (value.index === false) {
      // A googleBot override can re-open a page the general rule closed.
      return value.googleBot !== undefined && value.googleBot !== null && isIndexableOverride(value.googleBot);
    }
    return true;
  }
  return true;
}

function isIndexableOverride(robots: unknown): boolean {
  if (typeof robots === "string") return !/\b(?:noindex|none)\b/i.test(robots);
  if (robots && typeof robots === "object") return (robots as { index?: unknown }).index === true;
  return false;
}

/** Every page file under an App Router `app` directory. Private folders (`_name`) and intercepting routes are skipped. */
export function findPageFiles(appDir: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name === "node_modules" || name.startsWith("_") || name.startsWith("(.")) continue;
        walk(full);
      } else if (PAGE_FILES.has(name)) {
        found.push(full);
      }
    }
  };
  walk(appDir);
  return found;
}

/** The route pattern of a page file: `app/(shop)/blog/[slug]/page.tsx` gives `/blog/[slug]`. Route groups and slots add no segment. */
export function routeOf(file: string, appDir: string): string {
  const segments = path
    .relative(appDir, path.dirname(file))
    .split(path.sep)
    .filter((segment) => segment && !/^\(.*\)$/.test(segment) && !segment.startsWith("@"));
  return `/${segments.join("/")}`;
}

/** The URL of a route for one set of params: `/blog/[slug]` with `{ slug: "a" }` gives `/blog/a`. */
export function fillRoute(route: string, params: RouteParams): string {
  const filled = route.replace(/\[\[?(?:\.\.\.)?([^\]]+)\]\]?/g, (_whole, key: string) => {
    const value = params[key];
    if (value === undefined) return "";
    return Array.isArray(value) ? value.join("/") : value;
  });
  return filled.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1");
}

export interface RouteCheck {
  /** The route pattern: `/blog/[slug]`. */
  route: string;
  /** The URL checked: `/blog/first-post`. */
  url: string;
  file: string;
  /** The robots value that applies, from the page or the nearest layout that sets one. */
  robots: unknown;
  /** Where that value came from. `default` means nothing set it. */
  from: "page" | "layout" | "default";
  indexable: boolean;
}

export interface UncheckedRoute {
  route: string;
  file: string;
  reason: string;
}

export interface CheckRoutesOptions {
  /** Absolute path of the `app` directory. */
  appDir: string;
  /**
   * Imports a module by absolute path. It must be written in your test file so your test runner's
   * resolver handles TypeScript, JSX and path aliases: `(file) => import(file)`.
   */
  importModule: (file: string) => Promise<unknown>;
  /** Params for dynamic routes that have no `generateStaticParams`: `{ "/blog/[slug]": [{ slug: "a" }] }`. */
  params?: Readonly<Record<string, readonly RouteParams[]>>;
  /** Routes to leave out: exact route patterns such as `/admin/[id]`. */
  skip?: readonly string[];
  /** Next.js 14 passes `params` as a plain object, 15 and later as a promise. Default: a promise. */
  paramsAsPromise?: boolean;
}

interface RouteModule {
  metadata?: { robots?: unknown };
  generateMetadata?: (props: { params: unknown; searchParams: unknown }, parent: Promise<unknown>) => unknown;
  generateStaticParams?: (props: { params: RouteParams }) => unknown;
}

function layoutFiles(pageFile: string, appDir: string): string[] {
  const files: string[] = [];
  let dir = path.dirname(pageFile);
  const root = path.resolve(appDir);
  for (;;) {
    for (const ext of EXTENSIONS) {
      const candidate = path.join(dir, `layout.${ext}`);
      if (existsSync(candidate)) {
        files.push(candidate);
        break;
      }
    }
    if (path.resolve(dir) === root) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return files;
}

/** Names of the dynamic segments a URL needs a value for. `[[...x]]` is optional and is left out. */
function requiredKeys(route: string): string[] {
  return [...route.matchAll(/\[(?!\[)(?:\.\.\.)?([^\]]+)\](?!\])/g)].map((match) => match[1] as string);
}

/**
 * Param sets for a dynamic route, as Next.js builds them: the generateStaticParams of the outermost
 * dynamic segment runs first, then the next one is called once per parent params object with those
 * params, and each result is merged over its parent. A segment's function may sit in its layout or
 * in its page. Returns "none" when no segment has one.
 */
async function nestedParams(
  pageFile: string,
  appDir: string,
  pageModule: RouteModule,
  load: (file: string) => Promise<RouteModule>,
): Promise<RouteParams[] | "none"> {
  const root = path.resolve(appDir);
  const pageDir = path.dirname(pageFile);
  const dirs: string[] = [];
  for (let dir = pageDir; ; dir = path.dirname(dir)) {
    dirs.unshift(dir);
    if (path.resolve(dir) === root || path.dirname(dir) === dir) break;
  }
  let sets: RouteParams[] = [{}];
  let any = false;
  for (const dir of dirs) {
    if (!/^\[.+\]$/.test(path.basename(dir))) continue;
    let fn: RouteModule["generateStaticParams"];
    for (const ext of EXTENSIONS) {
      const layout = path.join(dir, `layout.${ext}`);
      if (existsSync(layout)) {
        fn ??= (await load(layout)).generateStaticParams;
        break;
      }
    }
    if (dir === pageDir) fn = pageModule.generateStaticParams ?? fn;
    else {
      for (const ext of EXTENSIONS) {
        const page = path.join(dir, `page.${ext}`);
        if (!fn && existsSync(page)) fn = (await load(page)).generateStaticParams;
      }
    }
    if (typeof fn !== "function") continue;
    any = true;
    const next: RouteParams[] = [];
    for (const parent of sets) {
      const results = ((await fn({ params: parent })) ?? []) as RouteParams[];
      for (const result of results) next.push({ ...parent, ...result });
    }
    sets = next;
  }
  return any ? sets : "none";
}

/**
 * Work out the robots value of every page: each static route once, each dynamic route once per
 * set of params. A page without its own robots value takes the nearest layout's, as Next.js does.
 */
export async function checkRoutes(options: CheckRoutesOptions): Promise<{ routes: RouteCheck[]; unchecked: UncheckedRoute[] }> {
  const appDir = path.resolve(options.appDir);
  if (!existsSync(appDir)) throw new Error(`next-indexing-kit: app directory not found: ${appDir}`);
  const asPromise = options.paramsAsPromise ?? true;
  const skip = new Set(options.skip ?? []);
  const cache = new Map<string, Promise<RouteModule>>();
  const load = (file: string): Promise<RouteModule> => {
    let loaded = cache.get(file);
    if (!loaded) {
      loaded = options.importModule(file) as Promise<RouteModule>;
      cache.set(file, loaded);
    }
    return loaded;
  };
  const metadataOf = async (mod: RouteModule, params: RouteParams): Promise<{ robots?: unknown } | undefined> => {
    if (typeof mod.generateMetadata === "function") {
      const props = { params: asPromise ? Promise.resolve(params) : params, searchParams: asPromise ? Promise.resolve({}) : {} };
      return (await mod.generateMetadata(props, Promise.resolve({}))) as { robots?: unknown } | undefined;
    }
    return mod.metadata;
  };

  const routes: RouteCheck[] = [];
  const unchecked: UncheckedRoute[] = [];
  for (const file of findPageFiles(appDir)) {
    const route = routeOf(file, appDir);
    if (skip.has(route)) continue;
    const mod = await load(file);
    let paramSets: readonly RouteParams[] = [{}];
    if (route.includes("[")) {
      const given = options.params?.[route];
      if (given) paramSets = given;
      else {
        const built = await nestedParams(file, appDir, mod, load);
        if (built === "none") {
          unchecked.push({ route, file, reason: "dynamic route without generateStaticParams: pass params for it, or list it in skip" });
          continue;
        }
        paramSets = built;
      }
      if (paramSets.length === 0) {
        unchecked.push({ route, file, reason: "no params to check: generateStaticParams returned nothing" });
        continue;
      }
      const missing = requiredKeys(route).filter((key) => paramSets.some((params) => params[key] === undefined));
      if (missing.length) {
        unchecked.push({
          route,
          file,
          reason: `no value for ${missing.map((key) => `[${key}]`).join(", ")}: add generateStaticParams for it, pass params, or list the route in skip`,
        });
        continue;
      }
    }
    const layouts = layoutFiles(file, appDir);
    for (const params of paramSets) {
      let robots = (await metadataOf(mod, params))?.robots;
      let from: RouteCheck["from"] = "page";
      if (robots === undefined || robots === null) {
        from = "default";
        for (const layout of layouts) {
          const value = (await metadataOf(await load(layout), params))?.robots;
          if (value !== undefined && value !== null) {
            robots = value;
            from = "layout";
            break;
          }
        }
      }
      routes.push({ route, url: fillRoute(route, params), file, robots, from, indexable: isIndexable(robots) });
    }
  }
  const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  routes.sort((a, b) => byText(a.url, b.url));
  unchecked.sort((a, b) => byText(a.route, b.route));
  return { routes, unchecked };
}

/** Thrown by the assert helpers. `problems` has one line per finding. */
export class IndexingLockError extends Error {
  readonly problems: string[];
  constructor(summary: string, problems: string[]) {
    super(`${summary}\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    this.name = "IndexingLockError";
    this.problems = problems;
  }
}

export interface AssertRoutesOptions extends CheckRoutesOptions {
  /** Fail unless at least this many URLs were checked, so an empty or misread app directory cannot pass. Default 1. */
  minRoutes?: number;
  /** URLs that must be among those checked: `["/", "/blog/first-post"]`. */
  expectUrls?: readonly string[];
}

/**
 * Fails if any page would be indexable, or if a route could not be checked. Returns what was checked.
 * Run it while the site is meant to be hidden.
 */
export async function assertNoIndexableRoutes(options: AssertRoutesOptions): Promise<RouteCheck[]> {
  const { routes, unchecked } = await checkRoutes(options);
  const problems = [
    ...routes
      .filter((route) => route.indexable)
      .map(
        (route) =>
          `${route.url} is indexable (${route.from === "default" ? "no robots value on the page or any layout" : `robots from its ${route.from}`})`,
      ),
    ...unchecked.map((route) => `${route.route} was not checked: ${route.reason}`),
  ];
  const min = options.minRoutes ?? 1;
  if (routes.length < min) problems.push(`only ${routes.length} URL(s) were checked, expected at least ${min}: is appDir right?`);
  const urls = new Set(routes.map((route) => route.url));
  for (const url of options.expectUrls ?? []) if (!urls.has(url)) problems.push(`${url} was expected but not checked`);
  if (problems.length) throw new IndexingLockError("The site is meant to be hidden from search, but:", problems);
  return routes;
}

export interface RobotsRule {
  userAgent?: string | string[];
  allow?: string | string[];
  disallow?: string | string[];
}

/** robots.txt as an object: the shape `app/robots.ts` returns, and what `parseRobotsTxt` gives. */
export interface RobotsObject {
  rules: RobotsRule | RobotsRule[];
  sitemap?: string | string[];
}

const list = (value: string | string[] | undefined): string[] => (value === undefined ? [] : [value].flat());

/**
 * Reads robots.txt text into the shape `app/robots.ts` returns, so a static `public/robots.txt` or a
 * route handler's output can be checked too. Follows RFC 9309 (https://www.rfc-editor.org/rfc/rfc9309.html):
 * a group is one or more `User-agent` lines and the rules after them, up to the next `User-agent`
 * line that follows a rule. `#` starts a comment, blank lines are skipped and field names are
 * case-insensitive. `Allow` and `Disallow` before any `User-agent` belong to no group and are
 * dropped. `Sitemap` lines are collected wherever they are and do not end a group. Other fields,
 * such as `Crawl-delay`, are ignored.
 */
export function parseRobotsTxt(text: string): { rules: RobotsRule[]; sitemap: string[] } {
  const rules: { userAgent: string[]; allow: string[]; disallow: string[] }[] = [];
  const sitemap: string[] = [];
  let current: (typeof rules)[number] | undefined;
  let hasRules = false;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const hash = raw.indexOf("#");
    const line = (hash === -1 ? raw : raw.slice(0, hash)).trim();
    const colon = line.indexOf(":");
    if (!line || colon === -1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      if (!current || hasRules) {
        current = { userAgent: [], allow: [], disallow: [] };
        rules.push(current);
        hasRules = false;
      }
      if (value) current.userAgent.push(value);
    } else if (field === "allow" || field === "disallow") {
      if (!current) continue;
      hasRules = true;
      // An empty Disallow allows everything, so it adds nothing to check.
      if (value) current[field].push(value);
    } else if (field === "sitemap") {
      if (value) sitemap.push(value);
    }
  }
  return {
    rules: rules.map((group) => ({
      userAgent: group.userAgent,
      ...(group.allow.length ? { allow: group.allow } : {}),
      ...(group.disallow.length ? { disallow: group.disallow } : {}),
    })),
    sitemap,
  };
}

/**
 * Fails if robots.txt names a sitemap, or stops the wildcard or a classic search crawler from
 * fetching the site. While a site is hidden, crawlers must be able to fetch pages to read `noindex`.
 * Takes the object from `app/robots.ts` or the text of a robots.txt file.
 */
export function assertRobotsWhileHidden(robots: RobotsObject | string): void {
  const parsed = typeof robots === "string" ? parseRobotsTxt(robots) : robots;
  const problems: string[] = [];
  if (list(parsed.sitemap).length) problems.push(`robots.txt names a sitemap (${list(parsed.sitemap).join(", ")})`);
  const search = new Set<string>(SEARCH_CRAWLERS.map((name) => name.toLowerCase()));
  for (const rule of [parsed.rules].flat()) {
    const agents = list(rule.userAgent ?? "*");
    const matters = agents.filter((agent) => agent === "*" || search.has(agent.toLowerCase()));
    if (matters.length && list(rule.disallow).some((value) => value === "/" || value === "/*")) {
      problems.push(`robots.txt disallows everything for ${matters.join(", ")}: a blocked crawler cannot read noindex`);
    }
  }
  if (problems.length) throw new IndexingLockError("robots.txt is wrong for a hidden site:", problems);
}

/** Fails if a sitemap or sitemap index lists any URL. */
export function assertSitemapEmpty(xml: string, label = "the sitemap"): void {
  const count = (xml.match(/<loc[\s>]/g) ?? []).length;
  if (count) throw new IndexingLockError("The site is meant to be hidden from search, but:", [`${label} lists ${count} URL(s)`]);
}

/** Fails if an llms.txt file links to anything. */
export function assertLlmsTxtEmpty(text: string, label = "llms.txt"): void {
  // Any inline link with a destination (absolute, root-relative or relative), or a bare http(s) URL.
  const count = (text.match(/\]\(\s*[^)\s][^)]*\)|https?:\/\/\S+/g) ?? []).length;
  if (count) throw new IndexingLockError("The site is meant to be hidden from search, but:", [`${label} has ${count} link(s)`]);
}

/** Fails unless the `headers()` result of next.config sends `X-Robots-Tag` with `noindex` on every path. */
export function assertNoindexHeader(
  rules:
    | readonly {
        source: string;
        headers: readonly { key: string; value: string }[];
        /** Next.js conditions. A rule that only applies when one holds does not cover every path. */
        has?: readonly unknown[];
        missing?: readonly unknown[];
      }[]
    | undefined,
): void {
  const ok = (rules ?? []).some(
    (rule) =>
      !rule.has?.length &&
      !rule.missing?.length &&
      (rule.source === "/:path*" || rule.source === "/(.*)") &&
      rule.headers.some((header) => header.key.toLowerCase() === "x-robots-tag" && /\b(?:noindex|none)\b/i.test(header.value)),
  );
  if (!ok) {
    throw new IndexingLockError("The site is meant to be hidden from search, but:", [
      'next.config headers() has no X-Robots-Tag: noindex rule for every path (source "/:path*")',
    ]);
  }
}

const WHY: Record<Exclude<TextPlace, "visible">, string> = {
  streamed: "is sent late, in a hidden block that a script moves into place: a Suspense boundary shows its fallback first",
  hidden: "is in an element with the hidden attribute",
  script: "is only in script data, so the page builds it in the browser",
  missing: "is not in the response",
};

/**
 * Fails when a text a page is about cannot be read without JavaScript. Pass the HTML a server sent, from
 * `await (await fetch(url)).text()` against `next start`, and a few texts from the page: its heading, its first
 * paragraph, a price. `next dev` sends different HTML, so check a production build.
 *
 * Some crawlers do not run JavaScript, and React holds back a large finished Suspense boundary even when nothing
 * in it waits for data: https://github.com/vercel/next.js/issues/91806
 */
export function assertInFirstHtml(html: string, texts: readonly string[], label = "the page"): void {
  if (!texts.length) throw new Error("next-indexing-kit: assertInFirstHtml needs at least one text to look for");
  const problems = placeInHtml(html, texts).flatMap(({ text, place }) =>
    place === "visible" ? [] : [`${JSON.stringify(text)} ${WHY[place]}`],
  );
  if (problems.length) throw new IndexingLockError(`${label} hides text from readers without JavaScript:`, problems);
}
