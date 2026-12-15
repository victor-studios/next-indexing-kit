import { describe, expect, it } from "vitest";
import type { Indexing } from "./indexing.js";
import {
  type AssertRoutesOptions,
  assertLlmsTxtEmpty,
  assertNoIndexableRoutes,
  assertNoindexHeader,
  assertRobotsWhileHidden,
  assertSitemapEmpty,
  parseRobotsTxt,
  type RobotsObject,
} from "./testing.js";

type MaybePromise<T> = T | Promise<T>;
type TextSource = () => MaybePromise<Response | string>;

export interface IndexingLockOptions extends AssertRoutesOptions {
  /** The object from `createIndexing`. */
  indexing: Indexing;
  /**
   * What the switch is expected to be. Keep it `false` until launch and change it in the same pull
   * request that flips the switch, so opening the site always shows up as a test change in review.
   */
  expectIndexable: boolean;
  /**
   * Your `app/robots.ts` default export, or a function that returns the robots.txt text or a
   * `Response` with it (a route handler's `GET`, or a static `public/robots.txt` read from disk).
   * Default: `indexing.robots`.
   */
  robots?: () => MaybePromise<RobotsObject | Response | string>;
  /** Your sitemap index handler: `() => GET()` from `app/sitemap.xml/route.ts`. */
  sitemapIndex?: TextSource;
  /** Your llms.txt handler: `() => GET()` from `app/llms.txt/route.ts`. */
  llmsTxt?: TextSource;
  /** The `headers` function of your next.config. Default: `indexing.headers`. */
  headers?: () => MaybePromise<Parameters<typeof assertNoindexHeader>[0]>;
  /** Suite name. */
  name?: string;
}

async function textOf(source: TextSource): Promise<string> {
  const value = await source();
  return typeof value === "string" ? value : value.text();
}

async function robotsOf(options: IndexingLockOptions): Promise<RobotsObject> {
  const value = await (options.robots ?? options.indexing.robots)();
  if (typeof value === "string") return parseRobotsTxt(value);
  if (value instanceof Response) return parseRobotsTxt(await value.text());
  return value;
}

/**
 * Registers a vitest suite that fails the run if the site is indexable before launch.
 *
 * While `indexing.indexable` is false it checks every route's robots value, robots.txt, the
 * `X-Robots-Tag` header and, when given, the sitemap index and llms.txt. Whatever the switch says,
 * it checks that the switch matches `expectIndexable`.
 */
export function describeIndexingLock(options: IndexingLockOptions): void {
  const { indexing } = options;
  describe(options.name ?? "indexing lock", () => {
    it(`the switch is ${options.expectIndexable ? "on" : "off"}`, () => {
      expect(indexing.indexable, "indexable differs from expectIndexable: change both in the launch pull request").toBe(
        options.expectIndexable,
      );
    });

    describe.runIf(!indexing.indexable)("while the site is hidden", () => {
      it("no route is indexable", async () => {
        const routes = await assertNoIndexableRoutes(options);
        expect(routes.length).toBeGreaterThan(0);
      });

      it("the kit gives noindex, nofollow even to a page that passes", () => {
        expect(indexing.siteRobots()).toEqual({ index: false, follow: false });
        expect(indexing.pageRobots(true)).toEqual({ index: false, follow: false });
        expect(indexing.listed([1, 2, 3])).toEqual([]);
      });

      it("robots.txt allows crawling, so noindex can be read, and names no sitemap", async () => {
        assertRobotsWhileHidden(await robotsOf(options));
      });

      it("every response carries X-Robots-Tag: noindex", async () => {
        assertNoindexHeader(await (options.headers ?? indexing.headers)());
      });

      it.runIf(options.sitemapIndex)("the sitemap index lists nothing", async () => {
        assertSitemapEmpty(await textOf(options.sitemapIndex as TextSource), "the sitemap index");
      });

      it.runIf(options.llmsTxt)("llms.txt links to nothing", async () => {
        assertLlmsTxtEmpty(await textOf(options.llmsTxt as TextSource));
      });
    });

    describe.runIf(indexing.indexable)("now the site is open", () => {
      it("robots.txt names the sitemap and the noindex header is gone", async () => {
        const robots = await robotsOf(options);
        expect([robots.sitemap].flat().filter(Boolean).length, "robots.txt should name the sitemap").toBeGreaterThan(0);
        const rules = (await (options.headers ?? indexing.headers)()) ?? [];
        // A noindex header on part of the site (an API, an admin area) is fine. One on every path is the lock left on.
        const locked = rules.some(
          (rule) =>
            (rule.source === "/:path*" || rule.source === "/(.*)") &&
            rule.headers.some((header) => header.key.toLowerCase() === "x-robots-tag" && /noindex|none/i.test(header.value)),
        );
        expect(locked, "X-Robots-Tag: noindex is still sent on an open site").toBe(false);
      });
    });
  });
}
