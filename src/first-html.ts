/**
 * Where a text sits in the HTML a server sends, before any JavaScript runs.
 * - `visible`: in the page, readable without JavaScript.
 * - `streamed`: sent later in the same response, in a hidden block that React's script moves into place.
 *   The reader without JavaScript sees the Suspense fallback instead.
 * - `hidden`: in an element with the `hidden` attribute.
 * - `script`: only inside a script, such as the data React uses to hydrate the page.
 * - `missing`: nowhere in the response.
 */
export type TextPlace = "visible" | "streamed" | "hidden" | "script" | "missing";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
/** Elements whose content is not markup. `title` is one of them, and a page title is not page text. */
const RAW = new Set(["script", "style", "textarea", "title"]);
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const TAG = /^<(\/?)([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/;
/** The id React gives a streamed segment: `S:0`, with an optional prefix. */
const SEGMENT = /\sid=["']?(?:[^"'\s]*[^A-Za-z0-9"'\s])?S:[0-9a-f]+(?=["'\s]|$)/;
/** An unquoted value such as `href=/a/` may end in a slash that does not close the element. */
const UNQUOTED_SLASH = /=[^\s"']*\/$/;
const HIDDEN = /\shidden(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?(?=[\s/]|$)/i;

const decode = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : Number.parseInt(hex as string, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Spaces are ignored in the comparison: markup between two words may or may not show as a space. */
const squash = (text: string): string => text.replace(/\s+/g, "");

function isHidden(attributes: string): boolean {
  // Quoted values are emptied first, except the value of `hidden` itself, so `title="a hidden b"` does not count.
  const match = HIDDEN.exec(attributes.replace(/(\s(?!hidden\s*=)[^\s=]+\s*=\s*)(?:"[^"]*"|'[^']*')/gi, '$1""'));
  // `until-found` content can be found and shown by the browser without a script.
  return match !== null && (match[1] ?? match[2] ?? match[3] ?? "").toLowerCase() !== "until-found";
}

function readHtml(html: string): Record<"visible" | "streamed" | "hidden" | "script", string> {
  const found = { visible: "", streamed: "", hidden: "", script: "" };
  let place: "visible" | "streamed" | "hidden" = "visible";
  // While inside a hidden element or a template: its tag name, and how many of the same name are open.
  let skip: { name: string; depth: number; drop: boolean } | undefined;
  let at = 0;
  while (at < html.length) {
    const next = html.indexOf("<", at);
    const text = next === -1 ? html.slice(at) : html.slice(at, next);
    if (!skip?.drop) found[place] += text;
    if (next === -1) break;
    if (html.startsWith("<!--", next)) {
      const end = html.indexOf("-->", next + 4);
      at = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("<!", next)) {
      const end = html.indexOf(">", next);
      at = end === -1 ? html.length : end + 1;
      continue;
    }
    const close = html.indexOf(">", next);
    // A quoted attribute may hold a ">", so the tag is matched on a longer slice only when it needs one.
    const tag = close === -1 ? null : (TAG.exec(html.slice(next, close + 1)) ?? TAG.exec(html.slice(next)));
    if (!tag) {
      if (!skip?.drop) found[place] += "<";
      at = next + 1;
      continue;
    }
    at = next + tag[0].length;
    const name = (tag[2] as string).toLowerCase();
    const attributes = tag[3] as string;
    if (tag[1]) {
      if (skip?.name === name) {
        skip.depth -= 1;
        if (skip.depth === 0) {
          skip = undefined;
          place = "visible";
        }
      }
      continue;
    }
    if (RAW.has(name)) {
      const rest = html.slice(at);
      const end = rest.search(new RegExp(`</${name}[\\s/>]`, "i"));
      const body = end === -1 ? rest : rest.slice(0, end);
      if (name === "script") found.script += body;
      at += body.length;
      continue;
    }
    if (VOID.has(name) || (attributes.endsWith("/") && !UNQUOTED_SLASH.test(attributes))) continue;
    if (skip) {
      if (skip.name === name) skip.depth += 1;
      continue;
    }
    if (name === "template") skip = { name, depth: 1, drop: true };
    else if (isHidden(attributes)) {
      skip = { name, depth: 1, drop: false };
      place = SEGMENT.test(attributes) ? "streamed" : "hidden";
    }
  }
  return {
    visible: squash(decode(found.visible)),
    streamed: squash(decode(found.streamed)),
    hidden: squash(decode(found.hidden)),
    // React writes its data as JSON inside a JavaScript string, so quotes arrive escaped once or twice.
    script: squash(found.script.replace(/\\+"/g, '"')),
  };
}

/** Where each text sits in the HTML of one response. */
export function placeInHtml(html: string, texts: readonly string[]): { text: string; place: TextPlace }[] {
  const found = readHtml(html);
  return texts.map((text) => {
    const wanted = squash(text);
    if (!wanted) throw new Error("next-indexing-kit: a text to look for must not be empty");
    const place = (["visible", "streamed", "hidden", "script"] as const).find((name) => found[name].includes(wanted));
    return { text, place: place ?? "missing" };
  });
}
