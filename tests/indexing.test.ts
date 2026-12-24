import type { Metadata, MetadataRoute } from "next";
import { describe, expect, it } from "vitest";
import { createIndexing } from "../src/index.js";

const now = () => new Date("2026-06-15T12:00:00Z");
const pages = [
  { path: "/", title: "Home", lastModified: "2026-05-01" },
  { path: "/blog/b", type: "blog", title: "B", description: "Post B.", lastModified: "2026-04-01" },
  { path: "/blog/a", type: "blog", title: "A", description: "Post A.", lastModified: "2026-03-09" },
  { path: "/blog/c", type: "blog", title: "C", lastModified: "never" },
];
const hidden = createIndexing({ indexable: false, origin: "https://example.com/", disallow: ["/api/"], shardSize: 2, now });
const open = createIndexing({ indexable: true, origin: "https://example.com", disallow: ["/api/"], shardSize: 2, now });
const llms = { name: "Example", description: "An example site.", pages };

describe("hidden site (indexable: false)", () => {
  it("marks every page noindex, nofollow, whatever the page's own verdict", () => {
    expect(hidden.indexable).toBe(false);
    expect(hidden.siteRobots()).toEqual({ index: false, follow: false });
    expect(hidden.pageRobots()).toEqual({ index: false, follow: false });
    expect(hidden.pageRobots(true)).toEqual({ index: false, follow: false });
    expect(hidden.pageRobots(false)).toEqual({ index: false, follow: false });
    expect(hidden.pageMetadata({ title: "T", description: "D", path: "/x" }).robots).toEqual({ index: false, follow: false });
  });

  it("sends X-Robots-Tag on every path", () => {
    expect(hidden.headers()).toEqual([{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }]);
  });

  it("lists nothing: sitemap index, shard and llms.txt are empty", async () => {
    expect(hidden.listed(pages)).toEqual([]);
    const index = hidden.sitemapIndex(pages);
    expect(index.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(await index.text()).not.toMatch(/<loc>|<sitemap>/);
    // A static export needs one file for the dynamic route, so there is one empty shard.
    expect(hidden.sitemapParams(pages)).toEqual([{ shard: "pages-1.xml" }]);
    const shard = hidden.sitemapShard(pages, "pages-1.xml");
    expect(shard.status).toBe(200);
    expect(await shard.text()).not.toMatch(/<loc>|<url>/);
    expect(hidden.sitemapShard(pages, "blog-1.xml").status).toBe(404);
    const text = await hidden.llmsTxt(llms).text();
    expect(text).toBe("# Example\n\n> An example site.\n");
  });

  it("robots.txt still allows crawling and names no sitemap", () => {
    const robots: MetadataRoute.Robots = hidden.robots();
    expect(robots.sitemap).toBeUndefined();
    for (const rule of [robots.rules].flat()) expect(rule.allow).toBe("/");
  });
});

describe("open site (indexable: true)", () => {
  it("indexes pages that pass and keeps the rest noindex, follow", () => {
    expect(open.siteRobots()).toEqual({ index: true, follow: true });
    expect(open.pageRobots()).toEqual({ index: true, follow: true });
    expect(open.pageRobots(false)).toEqual({ index: false, follow: true });
    expect(open.headers()).toEqual([]);
  });

  it("builds page metadata with an absolute canonical", () => {
    const metadata: Metadata = open.pageMetadata({ title: "Fees", description: "What the fee is.", path: "/blog/fees" });
    expect(metadata).toEqual({
      title: "Fees",
      description: "What the fee is.",
      alternates: { canonical: "https://example.com/blog/fees" },
      robots: { index: true, follow: true },
      openGraph: { title: "Fees", description: "What the fee is.", url: "https://example.com/blog/fees" },
    });
    expect(open.pageMetadata({ title: "T", description: "D", path: "/thin", pass: false }).robots).toEqual({ index: false, follow: true });
    expect(() => open.pageMetadata({ title: "T", description: "D", path: "thin" })).toThrow(/start with a slash/);
  });

  it("serves the sitemap index and its shards", async () => {
    expect(open.listed(pages)).toEqual(pages);
    expect(await open.sitemapIndex(pages).text()).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "  <sitemap><loc>https://example.com/sitemaps/pages-1.xml</loc><lastmod>2026-05-01</lastmod></sitemap>",
        "  <sitemap><loc>https://example.com/sitemaps/blog-1.xml</loc><lastmod>2026-04-01</lastmod></sitemap>",
        "  <sitemap><loc>https://example.com/sitemaps/blog-2.xml</loc></sitemap>",
        "</sitemapindex>",
        "",
      ].join("\n"),
    );
    expect(open.sitemapParams(pages)).toEqual([{ shard: "pages-1.xml" }, { shard: "blog-1.xml" }, { shard: "blog-2.xml" }]);
    const shard = open.sitemapShard(pages, "blog-1.xml");
    expect(shard.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    const xml = await shard.text();
    expect(xml).toContain("<url><loc>https://example.com/blog/a</loc><lastmod>2026-03-09</lastmod></url>");
    expect(xml.indexOf("/blog/a")).toBeLessThan(xml.indexOf("/blog/b"));
    // No date is invented for the page whose lastModified is not a date.
    expect(await open.sitemapShard(pages, "blog-2").text()).toContain("<url><loc>https://example.com/blog/c</loc></url>");
    for (const missing of ["blog-3.xml", "nope-1.xml", "pages-1.txt", "../x"])
      expect(open.sitemapShard(pages, missing).status, missing).toBe(404);
  });

  it("every URL in the index resolves to a shard, and every page is in exactly one", async () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ path: `/p/${i}`, type: i % 2 ? "odd" : "even" }));
    const seen: string[] = [];
    for (const { shard } of open.sitemapParams(many)) {
      const response = open.sitemapShard(many, shard);
      expect(response.status).toBe(200);
      seen.push(...[...(await response.text()).matchAll(/<loc>https:\/\/example\.com([^<]+)<\/loc>/g)].map((match) => match[1] as string));
    }
    expect(seen.sort()).toEqual(many.map((page) => page.path).sort());
    const index = await open.sitemapIndex(many).text();
    expect(index.match(/<loc>/g)).toHaveLength(open.sitemapParams(many).length);
  });

  it("serves llms.txt and robots.txt with the sitemap", async () => {
    const response = open.llmsTxt({ ...llms, headings: { blog: "Guides" } });
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const text = await response.text();
    expect(text).toContain("## Guides");
    expect(text).toContain("- [A](https://example.com/blog/a): Post A.");
    expect(open.robots().sitemap).toBe("https://example.com/sitemap.xml");
  });

  it("an empty open site still has one empty shard for a static export", async () => {
    expect(open.sitemapParams([])).toEqual([{ shard: "pages-1.xml" }]);
    expect(open.sitemapShard([], "pages-1.xml").status).toBe(200);
  });
});

describe("createIndexing", () => {
  it("builds URLs and the www redirect from the origin", () => {
    expect(open.origin).toBe("https://example.com");
    expect(hidden.origin).toBe("https://example.com");
    expect(open.url("/a?b=1")).toBe("https://example.com/a?b=1");
    const request = (host: string) => ({ headers: new Headers({ host }), url: "http://internal/blog?x=1" });
    expect(open.wwwRedirect(request("www.example.com"))?.href).toBe("https://example.com/blog?x=1");
    expect(open.wwwRedirect(request("example.com"))).toBeNull();
    expect(open.wwwRedirect(request("www.evil.example"))).toBeNull();
  });

  it("fails at start-up on a bad option, not later in a route", () => {
    expect(() => createIndexing({ indexable: true, origin: "example.com" })).toThrow(/origin/);
    expect(() => createIndexing({ indexable: "false" as never, origin: "https://example.com" })).toThrow(/indexable must be true or false/);
    expect(() => createIndexing({ indexable: undefined as never, origin: "https://example.com" })).toThrow(
      /indexable must be true or false/,
    );
    expect(() => createIndexing({ indexable: true, origin: "https://example.com", disallow: ["/"] })).toThrow(/noindex/);
    expect(() => createIndexing({ indexable: true, origin: "https://example.com", shardSize: 60_000 })).toThrow(/shard size/);
  });

  it("applies the AI policy", () => {
    const kit = createIndexing({ indexable: true, origin: "https://example.com", ai: "block-training" });
    const rules = [kit.robots().rules].flat();
    expect(rules.at(-1)?.disallow).toBe("/");
    expect([rules.at(-1)?.userAgent].flat()).toContain("GPTBot");
  });
});

describe("nextSitemapIndex", () => {
  const files = [{}, { path: "/products", ids: [{ id: 0 }] }];

  it("lists the files once open and nothing while hidden", async () => {
    const options = { origin: "https://example.com", sitemapPath: "/sitemap-index.xml" };
    const open = createIndexing({ ...options, indexable: true }).nextSitemapIndex(files);
    expect(open.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect((await open.text()).match(/<sitemap>/g)).toHaveLength(2);
    const hidden = await createIndexing({ ...options, indexable: false })
      .nextSitemapIndex(files)
      .text();
    expect(hidden).toContain("<sitemapindex");
    expect(hidden).not.toContain("<loc>");
  });

  it("fails before launch when the index would list itself or its path is wrong", () => {
    const hidden = createIndexing({ indexable: false, origin: "https://example.com" });
    expect(() => hidden.nextSitemapIndex(files)).toThrow(/cannot list itself/);
    expect(() => createIndexing({ indexable: false, origin: "https://example.com", sitemapPath: "sitemap.xml" })).toThrow(/sitemapPath/);
  });
});
