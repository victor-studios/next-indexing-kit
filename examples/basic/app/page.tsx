import type { Metadata } from "next";
import Link from "next/link";
import { indexing, posts, SITE } from "../lib/indexing";

export const metadata: Metadata = indexing.pageMetadata({ title: SITE.name, description: SITE.description, path: "/" });

export default function Home() {
  return (
    <main>
      <h1>{SITE.name}</h1>
      <ul>
        {posts.map((post) => (
          <li key={post.slug}>
            <Link href={`/blog/${post.slug}`}>{post.title}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
