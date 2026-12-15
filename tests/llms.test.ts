import { describe, expect, it } from "vitest";
import { llmsTxt } from "../src/index.js";

const site = {
  name: "Example Guides",
  description: "Plain guides to selling online,\n  each written from named sources.",
  origin: "https://example.com",
};

describe("llmsTxt", () => {
  it("writes the name, summary, details, key pages and sections", () => {
    const text = llmsTxt({
      ...site,
      details: ["Pages are general information.", "  Every figure has a source.  ", ""],
      hubs: [
        { path: "/", title: "Home", note: "Where to start" },
        { path: "/blog", title: "Guides" },
        { path: "/pricing", title: "Pricing", note: "Not published, so not listed" },
      ],
      headings: { blog: "Guides" },
      pages: [
        { path: "/", title: "Home", description: "The front page." },
        { path: "/blog", title: "All guides", type: "blog" },
        { path: "/blog/fees/", title: "What the [listing] fee is", description: "The fee,\nwith an example.", type: "blog" },
        { path: "/legal/terms", title: "Terms", type: "legal" },
      ],
      optional: ["legal"],
    });
    expect(text.split("\n")).toEqual([
      "# Example Guides",
      "",
      "> Plain guides to selling online, each written from named sources.",
      "",
      "Pages are general information.",
      "",
      "Every figure has a source.",
      "",
      "## Key pages",
      "",
      "- [Home](https://example.com/): Where to start",
      "- [Guides](https://example.com/blog)",
      "",
      "## pages",
      "",
      "- [Home](https://example.com/): The front page.",
      "",
      "## Guides",
      "",
      "- [All guides](https://example.com/blog)",
      "- [What the listing fee is](https://example.com/blog/fees): The fee, with an example.",
      "",
      "## Optional",
      "",
      "- [Terms](https://example.com/legal/terms)",
      "",
    ]);
  });

  it("with no pages it carries the summary and no links or sections", () => {
    const text = llmsTxt({ ...site, details: "Not open yet.", hubs: [{ path: "/", title: "Home" }], pages: [] });
    expect(text).toBe("# Example Guides\n\n> Plain guides to selling online, each written from named sources.\n\nNot open yet.\n");
    expect(text).not.toMatch(/\]\(|##/);
  });

  it("lists each path once and skips paginated or broken paths", () => {
    const text = llmsTxt({
      ...site,
      pages: [
        { path: "/a", title: "A" },
        { path: "/a/", title: "A again" },
        { path: "/blog/page/2", title: "Page 2" },
        { path: "https://other.example/x", title: "Elsewhere" },
      ],
    });
    expect(text.match(/^- /gm)).toHaveLength(1);
    expect(text).toContain("- [A](https://example.com/a)");
  });

  it("refuses a bad origin", () => {
    expect(() => llmsTxt({ ...site, origin: "example.com", pages: [] })).toThrow(/origin/);
  });
});

describe("llmsTxt links", () => {
  it("keeps a link whole when the path has parentheses", () => {
    const text = llmsTxt({ ...site, pages: [{ path: "/guide/tips-(2026)", title: "Tips" }] });
    expect(text).toContain("- [Tips](https://example.com/guide/tips-%282026%29)");
  });
});
