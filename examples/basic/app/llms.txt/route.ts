import { indexing, listablePages, SITE } from "../../lib/indexing";

export const dynamic = "force-static";

export function GET() {
  return indexing.llmsTxt({
    ...SITE,
    details: "Every figure on this site is taken from a named source.",
    hubs: [{ path: "/", title: "Home", note: "Where to start" }],
    headings: { pages: "Start here", blog: "Guides" },
    pages: listablePages(),
  });
}
