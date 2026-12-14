import type { MetadataRoute } from "next";
import { indexing } from "../lib/indexing";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return indexing.robots();
}
