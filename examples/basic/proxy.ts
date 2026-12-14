import { type NextRequest, NextResponse } from "next/server";
import { indexing } from "./lib/indexing";

/** Send www.example.com to example.com, so only one host is indexed. In Next.js 15 and earlier this file is middleware.ts. */
export function proxy(request: NextRequest) {
  const target = indexing.wwwRedirect(request);
  return target ? NextResponse.redirect(target, 308) : NextResponse.next();
}
