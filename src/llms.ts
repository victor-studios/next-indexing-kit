import { normalizeOrigin } from "./origin.js";
import { sitemapPath } from "./sitemap.js";

export interface LlmsPage {
  /** Path from the site root: `/blog/my-post`. */
  path: string;
  title: string;
  /** One line about the page. */
  description?: string;
  /** Section the page is listed under. Default `pages`. */
  type?: string;
}

export interface LlmsHub {
  path: string;
  title: string;
  note?: string;
}

export interface LlmsInput {
  /** The site or project name: the H1. */
  name: string;
  /** One or two sentences: the summary block. */
  description: string;
  /** The public origin: `https://example.com`. */
  origin: string;
  /** Paragraphs after the summary: what the site covers, how it is made, what it is not. */
  details?: string | readonly string[];
  /** Pages to open first. A hub is listed only when its path is in `pages`. */
  hubs?: readonly LlmsHub[];
  /** The pages to list. Pass only pages that may be indexed. */
  pages: readonly LlmsPage[];
  /** Section titles by page type: `{ blog: "Guides" }`. A type without one uses its own name. */
  headings?: Readonly<Record<string, string>>;
  /** Page types to put under a final "Optional" section, which readers short on context may skip. */
  optional?: readonly string[];
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
/** Square brackets would end the link text early. */
const linkText = (text: string): string => oneLine(text).replace(/[[\]]/g, "");

/**
 * An llms.txt file in the layout described at https://llmstxt.org: an H1 with the name, a summary
 * in a blockquote, optional paragraphs, then H2 sections of links.
 *
 * With an empty `pages` list it carries the name, summary and details, and no links.
 */
export function llmsTxt(input: LlmsInput): string {
  const origin = normalizeOrigin(input.origin);
  const lines = [`# ${oneLine(input.name)}`, "", `> ${oneLine(input.description)}`, ""];
  const details = typeof input.details === "string" ? [input.details] : (input.details ?? []);
  for (const paragraph of details) {
    const text = oneLine(paragraph);
    if (text) lines.push(text, "");
  }

  const pages: (LlmsPage & { path: string })[] = [];
  const seen = new Set<string>();
  for (const page of input.pages) {
    const path = sitemapPath(page.path);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    pages.push({ ...page, path });
  }

  const link = (title: string, path: string, note: string | undefined): string => {
    const text = note ? oneLine(note) : "";
    return `- [${linkText(title)}](${origin}${path.replace(/\(/g, "%28").replace(/\)/g, "%29")})${text ? `: ${text}` : ""}`;
  };

  const hubs = (input.hubs ?? []).filter((hub) => seen.has(sitemapPath(hub.path) ?? ""));
  if (hubs.length) {
    lines.push("## Key pages", "");
    for (const hub of hubs) lines.push(link(hub.title, sitemapPath(hub.path) as string, hub.note));
    lines.push("");
  }

  const optional = new Set(input.optional ?? []);
  const types = [...new Set(pages.map((page) => page.type ?? "pages"))];
  for (const type of types.filter((name) => !optional.has(name))) {
    lines.push(`## ${oneLine(input.headings?.[type] ?? type)}`, "");
    for (const page of pages) if ((page.type ?? "pages") === type) lines.push(link(page.title, page.path, page.description));
    lines.push("");
  }
  const extra = pages.filter((page) => optional.has(page.type ?? "pages"));
  if (extra.length) {
    lines.push("## Optional", "");
    for (const page of extra) lines.push(link(page.title, page.path, page.description));
    lines.push("");
  }
  return lines.join("\n");
}
