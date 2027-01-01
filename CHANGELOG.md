# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Sitemaps: a path with letters outside ASCII, such as `/café` or `/عربي`, was written as it is. The sitemap protocol asks for percent-encoded URLs, so it is now `/caf%C3%A9`. Paths that are already encoded do not change.

## [0.3.0] - 2026-12-24

### Added

- `indexing.nextSitemapIndex(files)` and `nextSitemapIndexXml`: a sitemap index for `sitemap.ts` files, including those with `generateSitemaps`, which Next.js does not write.
- `sitemapPath` option of `createIndexing`: the sitemap URL that robots.txt names, for an index that is not at `/sitemap.xml`.
- `contentSignals` option: `Content-Signal` lines in robots.txt, checked against the `ai` policy and the switch.
- `indexing.robotsTxt()` and `robotsTxt(robots)`: robots.txt as text. Next.js before 16.3 drops `Content-Signal` lines returned from `app/robots.ts`.
- `assertInFirstHtml` and `placeInHtml` in `next-indexing-kit/testing`: fail when a text is missing from the HTML the server sends, or only appears once a script has run.
- Guide: [Moving from next-sitemap](https://github.com/victor-studios/next-indexing-kit/blob/main/docs/moving-from-next-sitemap.md).
- Example app `examples/generate-sitemaps`, built and checked in CI on Next.js 14.0.0, 14, 15 and 16.

## [0.2.0] - 2026-12-16

### Changed

- Installing from GitHub (`npm install github:victor-studios/next-indexing-kit`) now builds the package through a `prepare` script, so the install is no longer empty.
- The npm package name is now `next-indexing-kit` instead of `@victor-studios/next-indexing-kit`. Nothing has been published under either name yet.
- Release workflow that publishes to npm with trusted publishing (OIDC) and provenance. See RELEASING.md.

### Added

- hreflang alternates in sitemap shards: `SitemapPage.alternates` (language code to path) writes one `<xhtml:link rel="alternate">` per language and adds the `xhtml` namespace. Shards without alternates are unchanged.
- `parseRobotsTxt(text)` in `next-indexing-kit/testing`. `assertRobotsWhileHidden` accepts robots.txt text, and the `robots` option of `describeIndexingLock` may return text or a `Response`.
- CI builds and checks the example app on Next.js 14.0.0, the newest 14 and 15 releases, and 16.

### Fixed

- `assertLlmsTxtEmpty` missed relative links such as `[A](about)` and `[A](./about)`.
- `assertNoindexHeader` accepted a `headers()` rule that only applies when a `has` or `missing` condition holds; it does not cover every path.
- `realLastmod` published a 1970 date for a Unix time in seconds; numbers before 1973 (read as milliseconds) are now dropped.
- `llmsTxt` broke the Markdown link when a path contained parentheses; they are now percent-encoded.
- The route check now builds params for nested dynamic routes as Next.js does: the parent segment's `generateStaticParams` runs first and the child's runs once per parent params object. Before, a child ran with no parent params and URLs such as `/[lang]/blog/[slug]` lost their `[lang]` part. A segment nobody supplies a value for is reported as unchecked.
- README: the package is not on npm yet, and the footer no longer names sites that may not be public.

## [0.1.0] - 2026-12-15

First release.

### Added

- `createIndexing({ indexable, origin })`: one switch behind page robots values, the `X-Robots-Tag` header, robots.txt, the sitemap and llms.txt.
- Sharded sitemaps: `buildShards`, `sitemapIndexXml`, `shardXml`, and `planShards` / `parseShardId` for sites that read each shard from a database. `<lastmod>` is written only for a real date (`realLastmod`), never the build time.
- `buildRobots`: crawling stays allowed while hidden, welcome crawlers are named, and an AI policy (`allow`, `block-training`, `block-all`).
- `llmsTxt`: an llms.txt builder.
- `wwwRedirectUrl`: a www-to-bare-host redirect target that cannot be steered by request headers.
- `next-indexing-kit/testing`: `assertNoIndexableRoutes` and friends, for any test runner.
- `next-indexing-kit/vitest`: `describeIndexingLock`, a ready-made suite that fails the run if any page is indexable before launch.
- A runnable example app in `examples/basic`.
