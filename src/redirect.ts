import { normalizeOrigin } from "./origin.js";

export interface WwwRedirectInput {
  /** The site's public origin: `https://example.com`. The redirect target is always built from this. */
  origin: string;
  /** The `x-forwarded-host` request header. */
  forwardedHost?: string | null;
  /** The `host` request header. */
  host?: string | null;
  /** The request URL. Only its path and query are used. */
  url: URL | string;
}

/**
 * Where to send a request that arrived on the site's own `www.` host, or null when no redirect is due.
 *
 * `www.example.com/x?q=1` goes to `https://example.com/x?q=1`. Any other host gets null, including
 * `www.` in front of someone else's domain: host headers are set by the client, so the target is
 * built from `origin` and never from a header. When `origin` is itself a `www.` host, nothing is
 * redirected.
 *
 * Use it in `proxy.ts` (`middleware.ts` before Next.js 16) with a 301 or 308, so the bare host and
 * the www host do not both get indexed.
 */
export function wwwRedirectUrl(input: WwwRedirectInput): URL | null {
  const site = new URL(normalizeOrigin(input.origin));
  const raw = (input.forwardedHost || input.host || "").split(",")[0]?.trim() ?? "";
  const hostname = raw.replace(/:\d+$/, "").replace(/\.$/, "").toLowerCase();
  if (site.hostname.startsWith("www.") || hostname !== `www.${site.hostname}`) return null;
  const request = typeof input.url === "string" ? new URL(input.url) : input.url;
  const target = new URL(site.origin);
  target.pathname = request.pathname;
  target.search = request.search;
  return target;
}
