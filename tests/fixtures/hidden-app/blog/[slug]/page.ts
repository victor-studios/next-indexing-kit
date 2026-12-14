import { indexing, posts } from "../../../site.js";

export function generateStaticParams() {
  return posts.map((post) => ({ slug: post.path.replace("/blog/", "") }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = posts.find((item) => item.path === `/blog/${slug}`);
  return indexing.pageMetadata({ title: post?.title ?? slug, description: post?.description ?? "", path: `/blog/${slug}` });
}

export default function Page() {
  return null;
}
