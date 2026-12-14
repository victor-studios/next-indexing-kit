import type { NextConfig } from "next";
import { indexing } from "./lib/indexing";

const config: NextConfig = {
  // While the site is hidden, every response carries X-Robots-Tag: noindex, nofollow. Nothing once it is open.
  headers: async () => [...indexing.headers()],
};

export default config;
