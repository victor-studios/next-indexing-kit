import { describe, expect, it } from "vitest";
import {
  buildShards,
  MAX_SHARD_SIZE,
  nextSitemapIndexXml,
  pagesForSitemap,
  parseShardId,
  planShards,
  shardXml,
  sitemapIndexXml,
  sitemapPath,
} from "../src/index.js";

const now = new Date("2026-06-15T12:00:00Z");
const origin = "https://example.com";

describe("URL encoding", () => {
  const loc = (path: string) => /<loc>(.*)<\/loc>/.exec(shardXml([{ path }], "https://example.com"))?.[1];

  it.each([
    ["/café", "https://example.com/caf%C3%A9"],
    ["/caf%C3%A9", "https://example.com/caf%C3%A9"],
    ["/عربي", "https://example.com/%D8%B9%D8%B1%D8%A8%D9%8A"],
    ["/😀", "https://example.com/%F0%9F%98%80"],
    ["/s?q=a b&c=ü", "https://example.com/s?q=a%20b&amp;c=%C3%BC"],
    ["/it's-(50%-off)", "https://example.com/it&apos;s-(50%-off)"],
    ["/broken-\ud800", "https://example.com/broken-%EF%BF%BD"],
  ])("writes %s as %s", (path, expected) => {
    expect(loc(path)).toBe(expected);
  });

  it("lists a URL once, however it was written", () => {
    const pages = ["/café", "/caf%C3%A9", "/caf%c3%a9", "/cafe"].map((path) => ({ path }));
    expect(pagesForSitemap(pages, now).map((page) => page.path)).toEqual(["/café", "/cafe"]);
    const files = [{ path: "/käse" }, { path: "/k%C3%A4se" }];
    expect(nextSitemapIndexXml(files, origin).match(/<loc>/g)).toHaveLength(1);
    expect(() => nextSitemapIndexXml(files, origin, { indexPath: "/käse/sitemap.xml" })).toThrow("cannot list itself");
  });

  it("encodes language versions and the folder of a sitemap file", () => {
    const xml = shardXml([{ path: "/en/a", alternates: { en: "/en/a", de: "/de/über" } }], "https://example.com");
    expect(xml).toContain('hreflang="de" href="https://example.com/de/%C3%BCber"');
    expect(nextSitemapIndexXml([{ path: "/käse" }], "https://example.com")).toContain(
      "<loc>https://example.com/k%C3%A4se/sitemap.xml</loc>",
    );
  });
});

describe("sitemapPath", () => {
  it("keeps normal paths and trims a trailing slash, except on the root", () => {
    expect(sitemapPath("/")).toBe("/");
    expect(sitemapPath("/blog")).toBe("/blog");
    expect(sitemapPath("/blog/")).toBe("/blog");
    expect(sitemapPath("/blog/a-post#section")).toBe("/blog/a-post");
    expect(sitemapPath("/search?q=shoes")).toBe("/search?q=shoes");
    expect(sitemapPath("/blog/?ref=x")).toBe("/blog?ref=x");
  });

  it("drops paginated URLs", () => {
    for (const path of ["/blog/page/2", "/blog/page/2/", "/blog?page=3", "/blog?sort=new&page=3", "/blog?page=3&sort=new"]) {
      expect(sitemapPath(path), path).toBeNull();
    }
    // Not pagination.
    expect(sitemapPath("/blog/page/about")).toBe("/blog/page/about");
    expect(sitemapPath("/blog?homepage=1")).toBe("/blog?homepage=1");
    expect(sitemapPath("/blog?page=two")).toBe("/blog?page=two");
  });

  it("drops paths that are not site paths", () => {
    for (const path of ["", "blog", "https://example.com/blog", "//evil.example/x", "/a//b", "/a b"]) {
      expect(sitemapPath(path), path).toBeNull();
    }
  });
});

describe("pagesForSitemap", () => {
  it("normalizes paths, removes duplicates and bad dates, and sets the default type", () => {
    const pages = pagesForSitemap(
      [
        { path: "/a/", lastModified: "2026-03-09" },
        { path: "/a", lastModified: "2026-05-01" },
        { path: "/b", type: "blog", lastModified: "soon" },
        { path: "/blog/page/2", type: "blog" },
      ],
      now,
    );
    expect(pages).toEqual([
      { path: "/a", type: "pages", lastModified: "2026-03-09" },
      { path: "/b", type: "blog", lastModified: undefined },
    ]);
  });

  it("refuses a type that would not make a clean file name", () => {
    for (const type of ["Blog", "blog posts", "blog/2", "", "-blog", "blog-", "a--b"]) {
      expect(() => pagesForSitemap([{ path: "/a", type }]), type).toThrow(/page type/);
    }
  });
});

describe("buildShards", () => {
  const pages = [
    { path: "/blog/c", type: "blog" },
    { path: "/blog/a", type: "blog" },
    { path: "/", type: "pages" },
    { path: "/blog/b", type: "blog" },
    { path: "/about" },
  ];

  it("splits by type, sorts by path and numbers the parts", () => {
    const shards = buildShards(pages, 2, now);
    expect(shards.map((shard) => [shard.id, shard.pages.map((page) => page.path)])).toEqual([
      ["blog-1", ["/blog/a", "/blog/b"]],
      ["blog-2", ["/blog/c"]],
      ["pages-1", ["/", "/about"]],
    ]);
  });

  it("gives the same shards whatever order the pages arrive in", () => {
    expect(buildShards([...pages].reverse(), 2, now).map((shard) => shard.pages.map((page) => page.path))).toEqual([
      ["/", "/about"],
      ["/blog/a", "/blog/b"],
      ["/blog/c"],
    ]);
  });

  it("uses 5000 by default and never more than the protocol allows", () => {
    const many = Array.from({ length: 5001 }, (_, i) => ({ path: `/p/${i}` }));
    expect(buildShards(many).map((shard) => shard.pages.length)).toEqual([5000, 1]);
    expect(buildShards([])).toEqual([]);
    for (const size of [0, -1, 1.5, MAX_SHARD_SIZE + 1, Number.NaN])
      expect(() => buildShards(pages, size), String(size)).toThrow(/shard size/);
  });
});

describe("planShards and parseShardId", () => {
  it("plans shards from row counts", () => {
    expect(planShards({ stores: 12_000, posts: 40, drafts: 0 }, 5000)).toEqual([
      { id: "stores-1", type: "stores", part: 1, offset: 0, limit: 5000 },
      { id: "stores-2", type: "stores", part: 2, offset: 5000, limit: 5000 },
      { id: "stores-3", type: "stores", part: 3, offset: 10_000, limit: 5000 },
      { id: "posts-1", type: "posts", part: 1, offset: 0, limit: 5000 },
    ]);
    expect(planShards({ stores: 5000 }, 5000)).toHaveLength(1);
    expect(() => planShards({ stores: -1 })).toThrow(/zero or more/);
    expect(() => planShards({ "Bad Type": 1 })).toThrow(/page type/);
  });

  it("reads a shard id from a route parameter", () => {
    expect(parseShardId("stores-2.xml", 5000)).toEqual({ id: "stores-2", type: "stores", part: 2, offset: 5000, limit: 5000 });
    expect(parseShardId("best-of-2026-1")).toMatchObject({ type: "best-of-2026", part: 1, offset: 0 });
    expect(parseShardId("stores-02.xml")).toBeNull();
    for (const bad of ["stores", "stores-0", "stores-.xml", "stores-1.txt", "../x-1", "Stores-1", "stores-1e3", "stores-12345678901", ""]) {
      expect(parseShardId(bad), bad).toBeNull();
    }
  });
});

describe("XML", () => {
  it("writes an index with each shard's newest real lastmod", () => {
    const shards = buildShards(
      [
        { path: "/blog/a", type: "blog", lastModified: "2026-03-09" },
        { path: "/blog/b", type: "blog", lastModified: "2026-04-01" },
        { path: "/blog/c", type: "blog", lastModified: "2099-01-01" },
        { path: "/about", lastModified: "not a date" },
      ],
      5000,
      now,
    );
    expect(sitemapIndexXml(shards, "https://example.com/", { now })).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "  <sitemap><loc>https://example.com/sitemaps/blog-1.xml</loc><lastmod>2026-04-01</lastmod></sitemap>",
        "  <sitemap><loc>https://example.com/sitemaps/pages-1.xml</loc></sitemap>",
        "</sitemapindex>",
        "",
      ].join("\n"),
    );
  });

  it("writes an index from planned ids, and an empty index", () => {
    const xml = sitemapIndexXml([{ id: "stores-1", lastModified: Date.UTC(2026, 2, 9) }, { id: "stores-2" }], origin, {
      now,
      sitemapsPath: "/maps/",
    });
    expect(xml).toContain("<loc>https://example.com/maps/stores-1.xml</loc><lastmod>2026-03-09T00:00:00.000Z</lastmod>");
    expect(xml).toContain("<sitemap><loc>https://example.com/maps/stores-2.xml</loc></sitemap>");
    expect(sitemapIndexXml([], origin)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</sitemapindex>\n',
    );
    expect(() => sitemapIndexXml([], origin, { sitemapsPath: "maps" })).toThrow(/sitemapsPath/);
  });

  it("writes a shard with loc and real lastmod only", () => {
    const xml = shardXml(
      [
        { path: "/blog/a", lastModified: "2026-03-09" },
        { path: "/blog/b", lastModified: "2026-02-30" },
        { path: "/blog/c" },
        { path: "/blog/page/2" },
        { path: "/search?q=a&b=<c>'\"" },
      ],
      origin,
      { now },
    );
    expect(xml.split("\n")).toEqual([
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      "  <url><loc>https://example.com/blog/a</loc><lastmod>2026-03-09</lastmod></url>",
      "  <url><loc>https://example.com/blog/b</loc></url>",
      "  <url><loc>https://example.com/blog/c</loc></url>",
      "  <url><loc>https://example.com/search?q=a&amp;b=%3Cc%3E&apos;%22</loc></url>",
      "</urlset>",
      "",
    ]);
    expect(xml).not.toMatch(/priority|changefreq/);
    expect(shardXml([], origin)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n',
    );
  });

  it("refuses a bad origin and an oversized file", () => {
    for (const bad of [
      "example.com",
      "ftp://example.com",
      "https://example.com/blog",
      "https://example.com/?x=1",
      "https://user:pw@example.com",
      "",
    ]) {
      expect(() => shardXml([], bad), bad).toThrow(/origin/);
    }
    const tooMany = Array.from({ length: MAX_SHARD_SIZE + 1 }, (_, i) => ({ path: `/p/${i}` }));
    expect(() => shardXml(tooMany, origin)).toThrow(/at most 50000/);
  });
});

describe("hreflang alternates", () => {
  const alternates = { en: "/en/about", de: "/de/about/", "x-default": "/about" };

  it("writes one xhtml:link per language with absolute URLs and adds the xhtml namespace", () => {
    const xml = shardXml([{ path: "/en/about", alternates }, { path: "/de/about", alternates }, { path: "/contact" }], origin, { now });
    const links =
      '<xhtml:link rel="alternate" hreflang="en" href="https://example.com/en/about"/>' +
      '<xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/about"/>' +
      '<xhtml:link rel="alternate" hreflang="x-default" href="https://example.com/about"/>';
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
        `  <url><loc>https://example.com/en/about</loc>${links}</url>\n` +
        `  <url><loc>https://example.com/de/about</loc>${links}</url>\n` +
        "  <url><loc>https://example.com/contact</loc></url>\n" +
        "</urlset>\n",
    );
  });

  it("skips alternate paths that sitemapPath rejects, and escapes URLs", () => {
    const xml = shardXml(
      [{ path: "/en", alternates: { en: "/en?a=1&b=2", fr: "https://other.example/fr", es: "/es/page/2", "pt-BR": "/pt-br" } }],
      origin,
      { now },
    );
    expect(xml).toContain('hreflang="en" href="https://example.com/en?a=1&amp;b=2"');
    expect(xml).toContain('hreflang="pt-BR" href="https://example.com/pt-br"');
    expect(xml).not.toContain("other.example");
    expect(xml).not.toContain('hreflang="es"');
  });

  it("leaves the namespace out when no alternate survives", () => {
    const xml = shardXml(
      [
        { path: "/a", alternates: { en: "//evil.example/a" } },
        { path: "/b", alternates: {} },
      ],
      origin,
      { now },
    );
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).not.toContain("xhtml");
  });

  it("refuses a value that is not a language code", () => {
    expect(() => shardXml([{ path: "/a", alternates: { english: "/a" } }], origin)).toThrow(/hreflang "english"/);
    expect(() => shardXml([{ path: "/a", alternates: { "zh-Hant-TW": "/a" } }], origin)).not.toThrow();
  });

  it("keeps alternates through pagesForSitemap and buildShards", () => {
    const [shard] = buildShards([{ path: "/en/about/", alternates }], 10, now);
    expect(shard?.pages[0]?.alternates).toEqual(alternates);
    expect(pagesForSitemap([{ path: "/x" }], now)[0]).not.toHaveProperty("alternates");
  });
});

describe("nextSitemapIndexXml", () => {
  const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

  it("lists the URLs Next.js serves, for files with and without generateSitemaps", () => {
    const xml = nextSitemapIndexXml(
      [{}, { path: "/docs/" }, { path: "/products", ids: [{ id: 0 }, { id: "sale-2.a" }] }, { path: "/", ids: [{ id: 7 }] }],
      origin,
      { indexPath: "/sitemap-index.xml", now },
    );
    expect(locs(xml)).toEqual([
      "https://example.com/sitemap.xml",
      "https://example.com/docs/sitemap.xml",
      "https://example.com/products/sitemap/0.xml",
      "https://example.com/products/sitemap/sale-2.a.xml",
      "https://example.com/sitemap/7.xml",
    ]);
    expect(xml).toMatch(
      /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n/,
    );
    expect(xml).not.toContain("<lastmod>");
  });

  it("writes real dates only, and lists a repeated URL once", () => {
    const ids = [
      { id: 0, lastModified: "2026-03-09" },
      { id: 1, lastModified: "2026-02-30" },
      { id: 1, lastModified: "2026-02-30" },
    ];
    const xml = nextSitemapIndexXml(
      [
        { path: "/a", ids },
        { path: "/b", lastModified: "2027-01-01" },
      ],
      origin,
      { now },
    );
    expect(xml.match(/<lastmod>[^<]*<\/lastmod>/g)).toEqual(["<lastmod>2026-03-09</lastmod>"]);
    expect(locs(xml)).toHaveLength(3);
  });

  it("escapes the path and gives a valid empty index", () => {
    expect(nextSitemapIndexXml([{ path: "/a&b" }], origin)).toContain("https://example.com/a&amp;b/sitemap.xml");
    expect(nextSitemapIndexXml([{ path: "/products", ids: [] }], origin)).toMatch(/<sitemapindex [^>]*>\n<\/sitemapindex>\n$/);
  });

  it("throws for an index that lists itself, a bad path, a bad id and too many sitemaps", () => {
    expect(() => nextSitemapIndexXml([{}], origin, { indexPath: "/sitemap.xml" })).toThrow(/cannot list itself/);
    for (const path of ["products", "//evil.example", "/a b", "/a?b", "/a#b", "/products/[slug]", "https://example.com/a"]) {
      expect(() => nextSitemapIndexXml([{ path }], origin), path).toThrow(/plain URL path/);
    }
    for (const id of ["", "a b", "a/b", "é", "..", ".", "a&b"]) {
      expect(() => nextSitemapIndexXml([{ ids: [{ id }] }], origin), id).toThrow(/sitemap id/);
    }
    const ids = Array.from({ length: MAX_SHARD_SIZE + 1 }, (_, id) => ({ id }));
    expect(() => nextSitemapIndexXml([{ ids }], origin)).toThrow(/at most 50000/);
  });
});
