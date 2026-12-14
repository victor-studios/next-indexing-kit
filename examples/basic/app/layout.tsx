import type { Metadata } from "next";
import type { ReactNode } from "react";
import { indexing, SITE } from "../lib/indexing";

export const metadata: Metadata = {
  title: SITE.name,
  description: SITE.description,
  // Pages without their own robots value inherit this one.
  robots: indexing.siteRobots(),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
