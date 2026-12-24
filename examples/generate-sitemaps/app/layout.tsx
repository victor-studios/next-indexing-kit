import type { Metadata } from "next";
import type { ReactNode } from "react";
import { indexing } from "../lib/indexing";

export const metadata: Metadata = {
  title: "Example Shop",
  robots: indexing.siteRobots(),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
