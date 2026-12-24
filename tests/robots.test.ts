import type { MetadataRoute } from "next";
import { describe, expect, it } from "vitest";
import {
  AI_CRAWLERS,
  AI_SEARCH_CRAWLERS,
  AI_TRAINING_CRAWLERS,
  AI_USER_AGENTS,
  buildRobots,
  createIndexing,
  robotsTxt,
  SEARCH_CRAWLERS,
} from "../src/index.js";
import { parseRobotsTxt } from "../src/testing.js";

const origin = "https://example.com";
const rulesOf = (robots: MetadataRoute.Robots) => [robots.rules].flat();
const agents = (value: string | string[] | undefined) => [value ?? []].flat();

describe("buildRobots", () => {
  it("allows crawling and names the sitemap on an open site", () => {
    const robots: MetadataRoute.Robots = buildRobots({ indexable: true, origin, disallow: ["/api/"] });
    expect(robots.sitemap).toBe("https://example.com/sitemap.xml");
    expect(rulesOf(robots)).toEqual([
      { userAgent: "*", allow: "/", disallow: ["/api/"] },
      {
        userAgent: [...SEARCH_CRAWLERS, ...AI_SEARCH_CRAWLERS, ...AI_USER_AGENTS, ...AI_TRAINING_CRAWLERS],
        allow: "/",
        disallow: ["/api/"],
      },
    ]);
  });

  it("still allows crawling while hidden, and names no sitemap", () => {
    const robots = buildRobots({ indexable: false, origin });
    expect(robots.sitemap).toBeUndefined();
    expect("sitemap" in robots).toBe(false);
    for (const rule of rulesOf(robots)) {
      expect(rule.allow).toBe("/");
      expect(rule.disallow).toBeUndefined();
    }
  });

  it("block-training refuses training crawlers and keeps AI search and user fetchers", () => {
    const rules = rulesOf(buildRobots({ indexable: true, origin, ai: "block-training", disallow: ["/api/"] }));
    expect(rules).toHaveLength(3);
    expect(rules[1]?.userAgent).toEqual([...SEARCH_CRAWLERS, ...AI_SEARCH_CRAWLERS, ...AI_USER_AGENTS]);
    expect(rules[2]).toEqual({ userAgent: [...AI_TRAINING_CRAWLERS], disallow: "/" });
  });

  it("block-all refuses every AI crawler and leaves search engines alone", () => {
    const rules = rulesOf(buildRobots({ indexable: true, origin, ai: "block-all" }));
    expect(rules[1]?.userAgent).toEqual([...SEARCH_CRAWLERS]);
    expect(new Set(agents(rules[2]?.userAgent))).toEqual(new Set(AI_CRAWLERS));
    expect(rules[2]?.disallow).toBe("/");
    expect(rules[0]).toEqual({ userAgent: "*", allow: "/" });
  });

  it("no crawler is both welcomed and refused", () => {
    for (const ai of ["allow", "block-training", "block-all"] as const) {
      const rules = rulesOf(
        buildRobots({ indexable: true, origin, ai, alsoAllow: ["ExampleBot", "GPTBot"], alsoBlock: ["BadBot", "perplexitybot"] }),
      );
      const welcome = agents(rules[1]?.userAgent).map((name) => name.toLowerCase());
      const refused = agents(rules[2]?.userAgent).map((name) => name.toLowerCase());
      expect(
        welcome.filter((name) => refused.includes(name)),
        ai,
      ).toEqual([]);
      expect(new Set(welcome).size).toBe(welcome.length);
      expect(welcome).toContain("examplebot");
      expect(refused).toContain("badbot");
      expect(refused).toContain("perplexitybot");
      expect(welcome).not.toContain("perplexitybot");
    }
  });

  it("uses a custom sitemap path", () => {
    expect(buildRobots({ indexable: true, origin, sitemapPath: "/sitemap-index.xml" }).sitemap).toBe(
      "https://example.com/sitemap-index.xml",
    );
    expect(() => buildRobots({ indexable: true, origin, sitemapPath: "sitemap.xml" })).toThrow(/sitemapPath/);
  });

  it('refuses to disallow "/", which would hide the noindex', () => {
    expect(() => buildRobots({ indexable: false, origin, disallow: ["/"] })).toThrow(/cannot read noindex/);
    expect(() => buildRobots({ indexable: true, origin, disallow: ["/*"] })).toThrow(/cannot read noindex/);
    expect(() => buildRobots({ indexable: true, origin, disallow: ["api/"] })).toThrow(/start with a slash/);
    expect(() => buildRobots({ indexable: true, origin, ai: "block" as never })).toThrow(/ai must be/);
    expect(() => buildRobots({ indexable: true, origin: "example.com" })).toThrow(/origin/);
  });

  it("the crawler groups do not overlap", () => {
    const all = [...SEARCH_CRAWLERS, ...AI_CRAWLERS].map((name) => name.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
    expect(AI_CRAWLERS).toHaveLength(AI_SEARCH_CRAWLERS.length + AI_USER_AGENTS.length + AI_TRAINING_CRAWLERS.length);
  });
});

describe("content signals", () => {
  const contentSignals = { search: true, aiInput: true, aiTrain: false } as const;
  const signalsOf = (robots: MetadataRoute.Robots) => rulesOf(robots).map((rule) => rule.other?.["Content-Signal"]);

  it("are sent to every welcome group and not to refused crawlers", () => {
    const robots = buildRobots({ indexable: true, origin, ai: "block-training", contentSignals });
    expect(signalsOf(robots)).toEqual(["search=yes, ai-input=yes, ai-train=no", "search=yes, ai-input=yes, ai-train=no", undefined]);
  });

  it("keep only the refusals while the site is hidden", () => {
    expect(signalsOf(buildRobots({ indexable: false, origin, contentSignals }))).toEqual(["ai-train=no", "ai-train=no"]);
    expect(signalsOf(buildRobots({ indexable: false, origin, contentSignals: { search: true } }))).toEqual([undefined, undefined]);
  });

  it("add nothing when none is set", () => {
    for (const rule of rulesOf(buildRobots({ indexable: true, origin, contentSignals: {} }))) expect(rule).not.toHaveProperty("other");
  });

  it("must agree with the AI policy and the switch", () => {
    const build = (options: object) => () => buildRobots({ indexable: true, origin, ...options });
    expect(build({ ai: "block-training", contentSignals: { aiTrain: true } })).toThrow(/refuses the training crawlers/);
    expect(build({ ai: "block-all", contentSignals: { aiInput: true } })).toThrow(/refuses the AI search crawlers/);
    expect(build({ ai: "block-training", contentSignals: { aiInput: true } })).not.toThrow();
    expect(build({ contentSignals: { search: false } })).toThrow(/indexable: false/);
    expect(build({ contentSignals: { aiTrain: "no" } })).toThrow(/must be true or false/);
    expect(build({ contentSignals: { "ai-train": false } })).toThrow(/unknown content signal/);
  });
});

describe("robotsTxt", () => {
  it("writes what Next.js writes", () => {
    expect(
      robotsTxt({
        rules: [
          { userAgent: "*", allow: "/", disallow: ["/api/", "/admin"], other: { "Content-Signal": "ai-train=no" } },
          { userAgent: ["GPTBot", "CCBot"], disallow: "/", crawlDelay: 5 },
        ],
        sitemap: "https://example.com/sitemap.xml",
      }),
    ).toBe(
      "User-Agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nContent-Signal: ai-train=no\n\n" +
        "User-Agent: GPTBot\nUser-Agent: CCBot\nDisallow: /\nCrawl-delay: 5\n\n" +
        "Sitemap: https://example.com/sitemap.xml\n",
    );
    expect(robotsTxt({ rules: { allow: "/" }, host: "example.com" })).toBe("User-Agent: *\nAllow: /\n\nHost: example.com\n");
  });

  it("serves the same rules from createIndexing, with the sitemap path given", async () => {
    const indexing = createIndexing({
      indexable: true,
      origin,
      disallow: ["/api/"],
      contentSignals: { aiTrain: false },
      sitemapPath: "/sitemap-index.xml",
    });
    const response = indexing.robotsTxt();
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const text = await response.text();
    expect(text.match(/^Content-Signal: ai-train=no$/gm)).toHaveLength(2);
    const parsed = parseRobotsTxt(text);
    expect(parsed.sitemap).toEqual(["https://example.com/sitemap-index.xml"]);
    expect(parsed.rules[0]).toEqual({ userAgent: ["*"], allow: ["/"], disallow: ["/api/"] });
  });
});
