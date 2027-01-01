/**
 * The site's public origin without a trailing slash: `https://example.com`.
 * Throws on anything that is not a plain http(s) origin, so a typo fails at start-up and not in a sitemap.
 */
export function normalizeOrigin(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(`next-indexing-kit: origin must be a full URL such as https://example.com (got ${JSON.stringify(origin)})`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`next-indexing-kit: origin must start with https:// or http:// (got ${JSON.stringify(origin)})`);
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    throw new Error(`next-indexing-kit: origin must not have a path, query, fragment or credentials (got ${JSON.stringify(origin)})`);
  }
  return url.origin;
}

/**
 * A URL as the sitemap protocol wants it: characters a URL cannot hold are percent-encoded, so
 * `/café` is `/caf%C3%A9`. Escapes that are already there stay as they are.
 * https://www.sitemaps.org/protocol.html#escaping
 */
export const encodeUrl = (url: string): string =>
  url.replace(/\p{Surrogate}/gu, "\uFFFD").replace(/[^\x21-\x7E]+|["<>\\^`{|}]/g, encodeURIComponent);

export const escapeXml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
