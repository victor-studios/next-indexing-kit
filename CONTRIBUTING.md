# Contributing

Thanks for helping. Bug reports, fixes and small, focused features are welcome.

## Setup

```sh
git clone https://github.com/victor-studios/next-indexing-kit.git
cd next-indexing-kit
npm ci
npm test
```

Node 20.12 or newer.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the test suite (vitest), including the example app's own indexing test |
| `npm run lint` | Biome: lint and formatting |
| `npm run format` | Fixes what Biome can fix |
| `npm run typecheck` | `tsc --noEmit`, strict |
| `npm run build` | Builds `lib/` |
| `npm run build && npx next build examples/basic` | Builds the example app against the built package |

CI runs all of these on Node 20 and 24, then starts the example and checks its real responses.

## What belongs here

The kit answers one question: may this site, and this page, be indexed, and do all the places that say so agree? Changes that keep those places in step are in scope. General SEO helpers (structured data, Open Graph images, meta description tuning) are not.

Rules the code holds to:

- **Never invent a date.** `<lastmod>` comes from the caller or is left out.
- **Hidden means crawlable.** While `indexable` is false, robots.txt must still allow crawling so `noindex` can be read.
- **Fail early.** A bad option throws when `createIndexing` runs, not when a crawler requests a route.
- No runtime dependencies. `next` is a peer dependency and is only used for types.
- Tests and examples use placeholders: `example.com`, made-up post titles. No real sites or data.

## Crawler names

`src/crawlers.ts` is a short list on purpose. To add or move a name, link the operator's own documentation for that crawler in the pull request. For a comprehensive list, see [ai.robots.txt](https://github.com/ai-robots-txt/ai.robots.txt).

## Pull requests

- Add or update tests for the change. `tests/fixtures/` has two small app directories for the route checks.
- Add a line to `CHANGELOG.md`.
- Keep pull requests to one purpose.

By contributing you agree that your contribution is licensed under the [MIT licence](LICENSE). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Response times

This project is maintained by a small team. We aim to reply to every issue and pull request within 7 days, often sooner; a full review of a larger change can take longer. Small, focused pull requests with a test are the quickest to review and merge. For a security problem, follow [SECURITY.md](SECURITY.md) instead of opening an issue.
