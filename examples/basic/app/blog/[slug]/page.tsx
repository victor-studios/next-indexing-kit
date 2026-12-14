import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { indexing, posts } from "../../../lib/indexing";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return posts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = posts.find((item) => item.slug === slug);
  if (!post) return { robots: indexing.pageRobots(false) };
  // `pass: false` keeps an unfinished post noindex even after the site opens.
  return indexing.pageMetadata({ title: post.title, description: post.description, path: `/blog/${post.slug}`, pass: post.ready });
}

export default async function PostPage({ params }: Props) {
  const { slug } = await params;
  const post = posts.find((item) => item.slug === slug);
  if (!post) notFound();
  return (
    <main>
      <h1>{post.title}</h1>
      <p>{post.description}</p>
    </main>
  );
}
