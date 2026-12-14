import { describe, expect, it } from "vitest";
import { wwwRedirectUrl } from "../src/index.js";

const origin = "https://site.test";

describe("wwwRedirectUrl", () => {
  it("sends the site's own www host to the origin, keeping the path and query", () => {
    expect(
      wwwRedirectUrl({ origin, forwardedHost: "www.site.test", host: "internal:3000", url: "http://internal:3000/blog/x?q=1" })?.href,
    ).toBe("https://site.test/blog/x?q=1");
    expect(wwwRedirectUrl({ origin: "https://site.test/", host: "WWW.Site.Test:443", url: new URL("http://www.site.test/") })?.href).toBe(
      "https://site.test/",
    );
    expect(wwwRedirectUrl({ origin, forwardedHost: "www.site.test, proxy.internal", url: "http://x/a" })?.href).toBe("https://site.test/a");
    expect(wwwRedirectUrl({ origin, host: "www.site.test.", url: "http://x/a" })?.href).toBe("https://site.test/a");
  });

  it("does not redirect a host that is not the site's own www host", () => {
    for (const host of [
      "www.evil.example",
      "www.site.test.evil.example",
      "www.evil.example.site.test",
      "evil.example",
      "site.test",
      "wwwsite.test",
      "www.",
      "",
    ]) {
      expect(wwwRedirectUrl({ origin, forwardedHost: host, host: "site.test", url: "https://site.test/blog/x" }), host).toBeNull();
    }
    expect(wwwRedirectUrl({ origin, host: "www.evil.example", url: "https://www.evil.example/" })).toBeNull();
    expect(wwwRedirectUrl({ origin, url: "https://www.site.test/" })).toBeNull();
  });

  it("never builds the target from the request", () => {
    const target = wwwRedirectUrl({ origin, forwardedHost: "www.site.test", url: "https://attacker.example//evil.example/path" });
    expect(target?.origin).toBe("https://site.test");
    expect(target?.host).toBe("site.test");
  });

  it("does nothing when the origin is itself a www host", () => {
    const www = "https://www.site.test";
    expect(wwwRedirectUrl({ origin: www, forwardedHost: "www.www.site.test", url: "https://www.www.site.test/" })).toBeNull();
    expect(wwwRedirectUrl({ origin: www, forwardedHost: "www.site.test", url: "https://www.site.test/" })).toBeNull();
  });
});
