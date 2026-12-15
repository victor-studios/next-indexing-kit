import path from "node:path";
// The function Next.js uses to turn the object from app/robots.ts into robots.txt text.
import { resolveRobots } from "next/dist/build/webpack/loaders/metadata/resolve-route-data.js";
import { describe, expect, it } from "vitest";
import { buildRobots, createIndexing } from "../src/index.js";
import {
  assertLlmsTxtEmpty,
  assertNoIndexableRoutes,
  assertNoindexHeader,
  assertRobotsWhileHidden,
  assertSitemapEmpty,
  checkRoutes,
  fillRoute,
  findPageFiles,
  IndexingLockError,
  isIndexable,
  parseRobotsTxt,
  routeOf,
} from "../src/testing.js";

const fixtures = path.join(import.meta.dirname, "fixtures");
const hiddenApp = path.join(fixtures, "hidden-app");
const leakyApp = path.join(fixtures, "leaky-app");
const importModule = (file: string) => import(/* @vite-ignore */ file);

describe("isIndexable", () => {
  it("reads every shape a robots value can take", () => {
    expect(isIndexable(undefined)).toBe(true);
    expect(isIndexable(null)).toBe(true);
    expect(isIndexable({})).toBe(true);
    expect(isIndexable({ index: true, follow: true })).toBe(true);
    expect(isIndexable({ follow: false })).toBe(true);
    expect(isIndexable("index, follow")).toBe(true);
    expect(isIndexable("all")).toBe(true);
    expect(isIndexable({ index: false })).toBe(false);
    expect(isIndexable({ index: false, follow: true })).toBe(false);
    expect(isIndexable("noindex")).toBe(false);
    expect(isIndexable("NOINDEX, nofollow")).toBe(false);
    expect(isIndexable("none")).toBe(false);
  });

  it("notices a googleBot override that re-opens a closed page", () => {
    expect(isIndexable({ index: false, googleBot: { index: true } })).toBe(true);
    expect(isIndexable({ index: false, googleBot: "index, follow" })).toBe(true);
    expect(isIndexable({ index: false, googleBot: { index: false } })).toBe(false);
    expect(isIndexable({ index: false, googleBot: "noindex" })).toBe(false);
    expect(isIndexable({ index: false, googleBot: { follow: true } })).toBe(false);
  });
});

describe("routes", () => {
  it("finds page files, and skips private folders, intercepting routes and route handlers", () => {
    const routes = findPageFiles(hiddenApp).map((file) => routeOf(file, hiddenApp));
    expect(routes.sort()).toEqual(["/", "/about", "/blog/[slug]", "/docs/[[...path]]", "/pricing"]);
  });

  it("fills params into a route", () => {
    expect(fillRoute("/", {})).toBe("/");
    expect(fillRoute("/blog/[slug]", { slug: "a" })).toBe("/blog/a");
    expect(fillRoute("/[lang]/blog/[slug]", { lang: "en", slug: "a" })).toBe("/en/blog/a");
    expect(fillRoute("/docs/[...path]", { path: ["a", "b"] })).toBe("/docs/a/b");
    expect(fillRoute("/docs/[[...path]]", { path: [] })).toBe("/docs");
    expect(fillRoute("/docs/[[...path]]", {})).toBe("/docs");
    expect(fillRoute("/[[...path]]", {})).toBe("/");
  });
});

describe("checkRoutes", () => {
  it("resolves each page's robots value, inheriting from the nearest layout", async () => {
    const { routes, unchecked } = await checkRoutes({ appDir: hiddenApp, importModule });
    expect(unchecked).toEqual([]);
    expect(routes.map((route) => [route.url, route.from, route.indexable]).sort()).toEqual([
      ["/", "layout", false],
      ["/about", "page", false],
      ["/blog/first-post", "page", false],
      ["/blog/second-post", "page", false],
      ["/docs", "layout", false],
      ["/docs/guides/start", "layout", false],
      ["/pricing", "layout", false],
    ]);
  });

  it("finds every kind of leak", async () => {
    const { routes, unchecked } = await checkRoutes({ appDir: leakyApp, importModule });
    expect(routes.map((route) => [route.url, route.from, route.indexable]).sort()).toEqual([
      ["/", "default", true],
      ["/closed", "page", false],
      ["/gbot", "page", true],
      ["/open", "page", true],
      ["/shop/item", "layout", false],
      ["/str", "page", true],
    ]);
    expect(unchecked.map((route) => [route.route, route.reason])).toEqual([
      ["/empty/[x]", "no params to check: generateStaticParams returned nothing"],
      ["/shop/[id]", "dynamic route without generateStaticParams: pass params for it, or list it in skip"],
    ]);
  });

  it("takes params for a dynamic route, and can skip routes", async () => {
    const { routes, unchecked } = await checkRoutes({
      appDir: leakyApp,
      importModule,
      params: { "/shop/[id]": [{ id: "1" }, { id: "2" }] },
      skip: ["/empty/[x]", "/open", "/str", "/gbot", "/"],
    });
    expect(unchecked).toEqual([]);
    expect(routes.map((route) => [route.url, route.indexable]).sort()).toEqual([
      ["/closed", false],
      ["/shop/1", false],
      ["/shop/2", false],
      ["/shop/item", false],
    ]);
  });

  it("passes params as a plain object when asked (Next.js 14)", async () => {
    const seen: unknown[] = [];
    const page = path.join(hiddenApp, "blog", "[slug]", "page.ts");
    await checkRoutes({
      appDir: hiddenApp,
      paramsAsPromise: false,
      importModule: async (file) =>
        file === page
          ? {
              generateStaticParams: () => [{ slug: "x" }],
              generateMetadata: (props: { params: unknown }) => {
                seen.push(props.params);
                return { robots: "noindex" };
              },
            }
          : importModule(file),
    });
    expect(seen).toEqual([{ slug: "x" }]);
  });

  it("fails clearly when the app directory is wrong", async () => {
    await expect(checkRoutes({ appDir: path.join(fixtures, "nope"), importModule })).rejects.toThrow(/app directory not found/);
  });
});

describe("assertNoIndexableRoutes", () => {
  it("passes on the hidden fixture and returns what it checked", async () => {
    const routes = await assertNoIndexableRoutes({
      appDir: hiddenApp,
      importModule,
      minRoutes: 7,
      expectUrls: ["/", "/blog/first-post", "/docs"],
    });
    expect(routes).toHaveLength(7);
  });

  it("fails with one line per leak and per unchecked route", async () => {
    const error = await assertNoIndexableRoutes({ appDir: leakyApp, importModule }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(IndexingLockError);
    expect((error as IndexingLockError).problems).toEqual([
      "/ is indexable (no robots value on the page or any layout)",
      "/gbot is indexable (robots from its page)",
      "/open is indexable (robots from its page)",
      "/str is indexable (robots from its page)",
      "/empty/[x] was not checked: no params to check: generateStaticParams returned nothing",
      "/shop/[id] was not checked: dynamic route without generateStaticParams: pass params for it, or list it in skip",
    ]);
    expect((error as Error).message).toMatch(/^The site is meant to be hidden from search, but:\n {2}- \/ is indexable/);
  });

  it("fails when too few routes were checked or an expected URL is missing", async () => {
    await expect(assertNoIndexableRoutes({ appDir: hiddenApp, importModule, minRoutes: 50 })).rejects.toThrow(
      /only 7 URL\(s\) were checked, expected at least 50/,
    );
    await expect(assertNoIndexableRoutes({ appDir: hiddenApp, importModule, expectUrls: ["/blog/third-post"] })).rejects.toThrow(
      /\/blog\/third-post was expected but not checked/,
    );
    await expect(assertNoIndexableRoutes({ appDir: path.join(hiddenApp, "feed"), importModule })).rejects.toThrow(/only 0 URL\(s\)/);
  });
});

describe("the other locks", () => {
  const origin = "https://example.com";

  it("robots.txt: passes the kit's own output while hidden, with any AI policy", () => {
    for (const ai of ["allow", "block-training", "block-all"] as const) {
      expect(() => assertRobotsWhileHidden(buildRobots({ indexable: false, origin, ai, disallow: ["/api/"] }))).not.toThrow();
    }
  });

  it("robots.txt: fails on a sitemap line or a blanket disallow", () => {
    expect(() => assertRobotsWhileHidden(buildRobots({ indexable: true, origin }))).toThrow(
      /names a sitemap \(https:\/\/example\.com\/sitemap\.xml\)/,
    );
    expect(() => assertRobotsWhileHidden({ rules: { userAgent: "*", disallow: "/" } })).toThrow(/disallows everything for \*/);
    expect(() => assertRobotsWhileHidden({ rules: [{ disallow: ["/api/", "/"] }] })).toThrow(/disallows everything for \*/);
    expect(() => assertRobotsWhileHidden({ rules: [{ userAgent: ["ExampleBot", "googlebot"], disallow: "/" }] })).toThrow(/for googlebot/);
    expect(() =>
      assertRobotsWhileHidden({
        rules: [
          { userAgent: "*", allow: "/" },
          { userAgent: "ExampleBot", disallow: "/" },
        ],
      }),
    ).not.toThrow();
  });

  it("robots.txt text: passes the kit's own output as Next.js renders it", () => {
    for (const ai of ["allow", "block-training", "block-all"] as const) {
      const robots = buildRobots({ indexable: false, origin, ai, disallow: ["/api/"] });
      const text = resolveRobots(robots);
      expect(() => assertRobotsWhileHidden(text)).not.toThrow();
      const parsed = parseRobotsTxt(text);
      expect(parsed.sitemap).toEqual([]);
      expect(parsed.rules).toEqual(
        [robots.rules].flat().map((rule) => ({
          userAgent: [rule.userAgent ?? "*"].flat(),
          ...(rule.allow ? { allow: [rule.allow].flat() } : {}),
          ...(rule.disallow ? { disallow: [rule.disallow].flat() } : {}),
        })),
      );
    }
    expect(() => assertRobotsWhileHidden(resolveRobots(buildRobots({ indexable: true, origin })))).toThrow(
      /names a sitemap \(https:\/\/example\.com\/sitemap\.xml\)/,
    );
  });

  it("robots.txt text: fails on Disallow: / for *", () => {
    const text = "# Keep everyone out\nUser-agent: *\nDisallow: /\n";
    expect(parseRobotsTxt(text)).toEqual({ rules: [{ userAgent: ["*"], disallow: ["/"] }], sitemap: [] });
    expect(() => assertRobotsWhileHidden(text)).toThrow(/disallows everything for \*/);
    expect(() => assertRobotsWhileHidden("user-AGENT: Googlebot\r\nDISALLOW: /*   # all\r\n")).toThrow(/for Googlebot/);
  });

  it("robots.txt text: fails on a Sitemap line", () => {
    const text = "User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n";
    expect(parseRobotsTxt(text)).toEqual({ rules: [{ userAgent: ["*"], allow: ["/"] }], sitemap: ["https://example.com/sitemap.xml"] });
    expect(() => assertRobotsWhileHidden(text)).toThrow(/names a sitemap \(https:\/\/example\.com\/sitemap\.xml\)/);
  });

  it("parseRobotsTxt: groups user agents, skips comments, blank lines, other fields and rules outside a group", () => {
    const text = [
      "\uFEFFDisallow: /orphan",
      "# comment",
      "User-agent: a",
      "User-agent: b",
      "",
      "Crawl-delay: 5",
      "Allow: /",
      "Sitemap: https://example.com/s.xml",
      "Disallow: /private # trailing comment",
      "Disallow:",
      "User-agent: c",
      "Disallow: /",
    ].join("\n");
    expect(parseRobotsTxt(text)).toEqual({
      rules: [
        { userAgent: ["a", "b"], allow: ["/"], disallow: ["/private"] },
        { userAgent: ["c"], disallow: ["/"] },
      ],
      sitemap: ["https://example.com/s.xml"],
    });
    expect(() => assertRobotsWhileHidden(text.replace("Sitemap: https://example.com/s.xml", ""))).not.toThrow();
    expect(parseRobotsTxt("")).toEqual({ rules: [], sitemap: [] });
  });

  it("sitemap and llms.txt: fail when anything is listed", async () => {
    const hidden = createIndexing({ indexable: false, origin });
    const open = createIndexing({ indexable: true, origin });
    const pages = [{ path: "/a", title: "A" }];
    expect(() => assertSitemapEmpty("")).not.toThrow();
    assertSitemapEmpty(await hidden.sitemapIndex(pages).text());
    assertSitemapEmpty(await hidden.sitemapShard(pages, "pages-1.xml").text());
    assertLlmsTxtEmpty(await hidden.llmsTxt({ name: "Example", description: "An example.", pages }).text());
    expect(() => assertSitemapEmpty("<urlset><url><loc>https://example.com/a</loc></url></urlset>", "the blog sitemap")).toThrow(
      /the blog sitemap lists 1 URL\(s\)/,
    );
    await expect(
      open
        .sitemapIndex(pages)
        .text()
        .then((xml) => assertSitemapEmpty(xml)),
    ).rejects.toThrow(/lists 1 URL/);
    await expect(
      open
        .llmsTxt({ name: "Example", description: "An example.", pages })
        .text()
        .then((text) => assertLlmsTxtEmpty(text)),
    ).rejects.toThrow(/llms\.txt has 1 link/);
    expect(() => assertLlmsTxtEmpty("# Example\n\nSee https://example.com/a for more.")).toThrow(/1 link/);
    expect(() => assertLlmsTxtEmpty("- [A](/a)")).toThrow(/1 link/);
  });

  it("X-Robots-Tag: needs a noindex rule on every path", () => {
    expect(() => assertNoindexHeader(createIndexing({ indexable: false, origin }).headers())).not.toThrow();
    expect(() => assertNoindexHeader([{ source: "/(.*)", headers: [{ key: "x-robots-tag", value: "none" }] }])).not.toThrow();
    for (const rules of [
      undefined,
      [],
      createIndexing({ indexable: true, origin }).headers(),
      [{ source: "/api/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex" }] }],
      [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "nofollow" }] }],
      [{ source: "/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }] }],
    ]) {
      expect(() => assertNoindexHeader(rules)).toThrow(IndexingLockError);
    }
  });
});

describe("review fixes: hidden-site checks", () => {
  it("assertLlmsTxtEmpty sees relative links too", () => {
    expect(() => assertLlmsTxtEmpty("- [A](about)")).toThrow(/1 link/);
    expect(() => assertLlmsTxtEmpty("- [A](./about)")).toThrow(/1 link/);
    expect(() => assertLlmsTxtEmpty("- [A](../about)")).toThrow(/1 link/);
    expect(() => assertLlmsTxtEmpty("# Name\n\n> Summary with (brackets) and [text] only.")).not.toThrow();
  });

  it("assertNoindexHeader ignores a rule that applies only when a condition holds", () => {
    const headers = [{ key: "X-Robots-Tag", value: "noindex" }];
    expect(() => assertNoindexHeader([{ source: "/:path*", has: [{ type: "header", key: "x-preview" }], headers }])).toThrow(
      IndexingLockError,
    );
    expect(() => assertNoindexHeader([{ source: "/:path*", missing: [{ type: "cookie", key: "a" }], headers }])).toThrow(IndexingLockError);
    expect(() => assertNoindexHeader([{ source: "/:path*", has: [], headers }])).not.toThrow();
  });
});

describe("nested dynamic routes", () => {
  const nestedApp = path.join(fixtures, "nested-app");

  it("calls the parent's generateStaticParams first, then the child's once per parent (two levels)", async () => {
    const { routes, unchecked } = await checkRoutes({ appDir: nestedApp, importModule });
    expect(unchecked.filter((item) => item.route.includes("blog"))).toEqual([]);
    expect(routes.filter((route) => route.route === "/[lang]/blog/[slug]").map((route) => route.url)).toEqual([
      "/de/blog/de-first",
      "/de/blog/de-second",
      "/en/blog/en-first",
      "/en/blog/en-second",
    ]);
  });

  it("combines three levels, each child seeing every parent param", async () => {
    const { routes, unchecked } = await checkRoutes({ appDir: nestedApp, importModule });
    expect(unchecked.filter((item) => item.route.includes("shop"))).toEqual([]);
    expect(routes.filter((route) => route.route === "/[lang]/shop/[cat]/[id]").map((route) => route.url)).toEqual([
      "/de/shop/de-shoes/de-shoes-1",
      "/de/shop/de-shoes/de-shoes-2",
      "/en/shop/en-shoes/en-shoes-1",
      "/en/shop/en-shoes/en-shoes-2",
    ]);
  });

  it("reports a dynamic segment nobody supplies, instead of listing a wrong URL", async () => {
    const { routes, unchecked } = await checkRoutes({
      appDir: nestedApp,
      importModule,
      params: { "/[lang]/blog/[slug]": [{ slug: "x" }] },
    });
    expect(routes.some((route) => route.url === "/blog/x")).toBe(false);
    expect(unchecked.map((item) => item.route)).toContain("/[lang]/blog/[slug]");
  });
});
