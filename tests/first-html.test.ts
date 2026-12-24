import { describe, expect, it } from "vitest";
import { assertInFirstHtml, placeInHtml } from "../src/testing.js";

const place = (html: string, text: string) => placeInHtml(html, [text])[0]?.place;

describe("placeInHtml", () => {
  it("finds text across inline markup, React comments and entities", () => {
    const html = "<main><h1>Dog&#x27;s <b>din</b>ner</h1><p>Costs <!-- -->$5<!-- --> &amp; up,&nbsp;today</p></main>";
    expect(place(html, "Dog's dinner")).toBe("visible");
    expect(place(html, "Costs $5 & up, today")).toBe("visible");
  });

  it("tells a streamed Suspense boundary from visible text, with nested elements of the same name", () => {
    const html =
      '<main><!--$?--><template id="B:0"></template><p>Loading</p><!--/$--></main>' +
      '<div hidden id="S:0"><div><div>Deep</div></div><p>Late text</p></div><script>$RC("B:0","S:0")</script><footer>After</footer>';
    expect(place(html, "Loading")).toBe("visible");
    expect(place(html, "Deep")).toBe("streamed");
    expect(place(html, "Late text")).toBe("streamed");
    expect(place(html, "After")).toBe("visible");
    expect(place('<div hidden="" id="S:1f">Late</div>', "Late")).toBe("streamed");
    expect(place('<div hidden id="app_S:0">Late</div>', "Late")).toBe("streamed");
    expect(place('<div hidden id="FAQS:0">Late</div>', "Late")).toBe("hidden");
  });

  it("reports hidden elements, and not a mention of the word in another attribute", () => {
    expect(place("<div hidden>Secret</div>", "Secret")).toBe("hidden");
    expect(place('<div title="a hidden b" data-hidden="1" aria-hidden="true">Shown</div>', "Shown")).toBe("visible");
    expect(place('<div hidden="until-found">Closed answer</div>', "Closed answer")).toBe("visible");
    expect(place("<input hidden><p>Next</p>", "Next")).toBe("visible");
    expect(place("<div hidden data-url=/a/>Secret</div>", "Secret")).toBe("hidden");
    expect(place('<svg><path hidden d="M0"/></svg><p>Next</p>', "Next")).toBe("visible");
  });

  it("does not count scripts, styles, templates, comments or the page title", () => {
    expect(place('<script>self.__next_f.push([1,"{\\"t\\":\\"Only data\\"}"])</script>', "Only data")).toBe("script");
    expect(place('<script>push("say \\\\\\"hi\\\\\\" now")</script>', 'say "hi" now')).toBe("script");
    expect(place("<title>Page title</title><body></body>", "Page title")).toBe("missing");
    expect(place("<style>.a{content:'Styled'}</style>", "Styled")).toBe("missing");
    expect(place("<template><p>Inert</p></template>", "Inert")).toBe("missing");
    expect(place("<!-- Commented -->", "Commented")).toBe("missing");
  });

  it("reads attributes that hold a > and a script that holds markup", () => {
    expect(place('<a title="1 > 0" href="/">Link</a>', "Link")).toBe("visible");
    expect(place('<script>"<div hidden>"</script><p>Body</p>', "Body")).toBe("visible");
    expect(place("<p>2 < 3 and more</p>", "2 < 3 and more")).toBe("visible");
  });

  it("prefers the visible copy when a text is also in the data", () => {
    expect(place('<p>Both</p><script>"Both"</script>', "Both")).toBe("visible");
  });

  it("stays quick on a large page with broken markup", () => {
    const started = performance.now();
    placeInHtml(`${"<div>text</div>".repeat(50_000)}${"<".repeat(50_000)}`, ["absent"]);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it("refuses an empty text", () => {
    expect(() => placeInHtml("<p>x</p>", [" "])).toThrow(/must not be empty/);
  });
});

describe("assertInFirstHtml", () => {
  it("passes when every text is visible", () => {
    expect(() => assertInFirstHtml("<h1>One</h1><p>Two</p>", ["One", "Two"])).not.toThrow();
  });

  it("names each text and the reason", () => {
    const html = '<h1>One</h1><div hidden id="S:0">Two</div><script>"Three"</script>';
    expect(() => assertInFirstHtml(html, ["One", "Two", "Three", "Four"], "/guide")).toThrow(
      /\/guide hides text[\s\S]*"Two" is sent late[\s\S]*"Three" is only in script data[\s\S]*"Four" is not in the response/,
    );
  });

  it("refuses a check that checks nothing", () => {
    expect(() => assertInFirstHtml("<p>x</p>", [])).toThrow(/at least one text/);
  });
});
