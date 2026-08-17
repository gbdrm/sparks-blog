import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPost } from "../../lib/posts";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

/** Every syndicated copy links back here, so this page is the one that gets
 *  unfurled into link previews on other networks. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const post = await getPost(Number(id));
  if (!post) return { title: "Post not found — SparksBlog" };

  const summary = post.text.replace(/\s+/g, " ").slice(0, 160);

  return {
    title: `${summary.slice(0, 60)}${summary.length > 60 ? "…" : ""} — SparksBlog`,
    description: summary,
    openGraph: {
      title: "SparksBlog",
      description: summary,
      type: "article",
      publishedTime: post.created_at,
    },
  };
}

export default async function PostPage({ params }: Props) {
  const { id } = await params;
  const postId = Number(id);
  if (!Number.isInteger(postId)) notFound();

  const post = await getPost(postId);
  if (!post) notFound();

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-purple-50">
      <header className="bg-white/80 backdrop-blur-md border-b border-gray-200">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Link
            href="/"
            className="text-sm text-gray-600 hover:text-gray-900 inline-flex items-center gap-2"
          >
            <span aria-hidden>←</span> All posts
          </Link>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <article className="bg-white rounded-xl shadow-md border border-gray-100 p-6">
          <div className="text-gray-900 text-lg whitespace-pre-wrap break-words">{post.text}</div>
          <div className="mt-6 pt-4 border-t border-gray-100 flex items-center justify-between text-xs text-gray-400">
            <time dateTime={post.created_at}>{new Date(post.created_at).toLocaleString()}</time>
            <span>
              {post.likes_count} {post.likes_count === 1 ? "like" : "likes"}
            </span>
          </div>
        </article>
      </main>
    </div>
  );
}
