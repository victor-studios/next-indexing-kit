import { indexing } from "../../lib/indexing";

export const dynamic = "force-static";

/** A route handler instead of app/robots.ts, so the Content-Signal lines are sent on every Next.js version. */
export function GET() {
  return indexing.robotsTxt();
}
