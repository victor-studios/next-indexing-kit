import { createIndexing } from "@victor-studios/next-indexing-kit";

/**
 * THE switch. While it is false the whole site is hidden from search.
 * Set it to true in its own pull request on launch day, together with `expectIndexable` in
 * tests/indexing.test.ts.
 */
export const SITE_INDEXABLE = false;

export const indexing = createIndexing({
  indexable: SITE_INDEXABLE,
  origin: "https://example.com",
  ai: "block-training",
  disallow: ["/api/"],
});

export const SITE = { name: "Example Guides", description: "Short guides, each written from named sources." };

export interface Post {
  slug: string;
  title: string;
  description: string;
  /** The day the content last changed, from the content itself. Never the build time. */
  updated: string;
  /** A post that is not ready stays out of search even after launch. */
  ready: boolean;
}

/** Stand-in for your CMS, database or markdown loader. */
export const posts: Post[] = [
  { slug: "first-post", title: "First post", description: "What the first post covers.", updated: "2026-03-09", ready: true },
  { slug: "second-post", title: "Second post", description: "What the second post covers.", updated: "2026-04-01", ready: true },
  { slug: "draft-post", title: "Draft post", description: "Not finished.", updated: "2026-04-20", ready: false },
];

/** Every page that may be listed in the sitemap and llms.txt once the site is open. */
export function listablePages() {
  return [
    { path: "/", type: "pages", title: "Home", description: SITE.description },
    ...posts
      .filter((post) => post.ready)
      .map((post) => ({
        path: `/blog/${post.slug}`,
        type: "blog",
        title: post.title,
        description: post.description,
        lastModified: post.updated,
      })),
  ];
}
