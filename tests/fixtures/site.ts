import { createIndexing } from "../../src/index.js";

/** The switch for the fixture site. */
export const SITE_INDEXABLE = false;

export const indexing = createIndexing({ indexable: SITE_INDEXABLE, origin: "https://example.com", disallow: ["/api/"] });

export const posts = [
  { path: "/blog/first-post", type: "blog", title: "First post", description: "The first post.", lastModified: "2026-03-09" },
  { path: "/blog/second-post", type: "blog", title: "Second post", description: "The second post.", lastModified: "2026-04-01" },
];
