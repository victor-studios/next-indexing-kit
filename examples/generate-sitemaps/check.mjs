// Checks a running production build: node check.mjs http://127.0.0.1:3000
import assert from "node:assert/strict";
import { assertInFirstHtml, parseRobotsTxt, placeInHtml } from "next-indexing-kit/testing";

const server = process.argv[2] ?? "http://127.0.0.1:3000";
const origin = "https://example.com";

async function get(path) {
  const response = await fetch(server + path);
  assert.equal(response.status, 200, `${path} answered ${response.status}`);
  return response;
}
const locs = (xml) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

const robots = await (await get("/robots.txt")).text();
assert.match(robots, /^Content-Signal: search=yes, ai-input=yes, ai-train=no$/m);
assert.deepEqual(parseRobotsTxt(robots).sitemap, [`${origin}/sitemap-index.xml`]);

const response = await get("/sitemap-index.xml");
assert.match(response.headers.get("content-type"), /^application\/xml/);
const index = await response.text();
assert.match(index, /<loc>https:\/\/example\.com\/products\/sitemap\/0\.xml<\/loc><lastmod>2026-03-09<\/lastmod>/);
const sitemaps = locs(index);
assert.equal(sitemaps.length, 4);

// Every sitemap the index names must exist, and together they must hold every page once.
const pages = [];
for (const url of sitemaps) pages.push(...locs(await (await get(url.slice(origin.length))).text()));
assert.deepEqual(pages.map((url) => url.slice(origin.length).replace(/^$/, "/")).sort(), [
  "/",
  "/guide",
  "/products/blue-lamp",
  "/products/oak-desk",
  "/products/pine-desk",
  "/products/red-lamp",
  "/products/wall-clock",
]);

assertInFirstHtml(await (await get("/")).text(), ["Example Shop", "Lamps, desks and clocks."], "/");
const guide = await (await get("/guide")).text();
assertInFirstHtml(guide, ["How to choose a lamp"], "/guide");
assert.equal(placeInHtml(guide, ["This note arrives late."])[0].place, "streamed");
assert.throws(() => assertInFirstHtml(guide, ["This note arrives late."], "/guide"), /is sent late/);

console.log(`ok: ${sitemaps.length} sitemaps, ${pages.length} pages`);
