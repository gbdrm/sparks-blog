"use client";
import { useSessionContext, useSupabaseClient } from "@supabase/auth-helpers-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Post } from "../lib/posts";

/**
 * Posts arrive already rendered from the server, so the timeline is in the HTML
 * before any JavaScript runs. Only the like state — which is per-visitor and
 * therefore uncacheable — is fetched on the client.
 */
export default function Timeline({ posts }: { posts: Post[] }) {
  const { session } = useSessionContext();
  const supabase = useSupabaseClient();
  const [liked, setLiked] = useState<Set<number>>(new Set());
  const [delta, setDelta] = useState<Record<number, number>>({});

  useEffect(() => {
    if (!session) {
      setLiked(new Set());
      return;
    }

    let active = true;
    supabase
      .from("likes")
      .select("idea_id")
      .eq("user_id", session.user.id)
      .then(({ data, error }) => {
        if (!active || error || !data) return;
        setLiked(new Set(data.map((like) => like.idea_id as number)));
      });

    return () => {
      active = false;
    };
  }, [session, supabase]);

  const toggleLike = async (postId: number) => {
    if (!session) return;

    const wasLiked = liked.has(postId);

    // Flip immediately, roll back if the write fails — a like that lags behind
    // the tap feels broken even when it eventually lands.
    setLiked((current) => {
      const next = new Set(current);
      if (wasLiked) next.delete(postId);
      else next.add(postId);
      return next;
    });
    setDelta((current) => ({ ...current, [postId]: (current[postId] ?? 0) + (wasLiked ? -1 : 1) }));

    const { error } = wasLiked
      ? await supabase.from("likes").delete().eq("idea_id", postId).eq("user_id", session.user.id)
      : await supabase.from("likes").insert([{ idea_id: postId, user_id: session.user.id }]);

    if (error) {
      console.error(error);
      setLiked((current) => {
        const next = new Set(current);
        if (wasLiked) next.add(postId);
        else next.delete(postId);
        return next;
      });
      setDelta((current) => ({ ...current, [postId]: (current[postId] ?? 0) + (wasLiked ? 1 : -1) }));
    }
  };

  if (posts.length === 0) {
    return (
      <div className="text-center text-gray-400 py-12">
        No posts yet. Send your bot a message.
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="absolute left-5 top-0 bottom-0 w-0.5 bg-gradient-to-b from-blue-200 to-purple-200 z-0" />
      <ul className="space-y-8 pl-0">
        {posts.map((post) => {
          const isLiked = liked.has(post.id);
          const count = post.likes_count + (delta[post.id] ?? 0);

          return (
            <li key={post.id} className="relative flex items-start space-x-4">
              <div className="z-10 w-10 h-10 shrink-0 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full flex items-center justify-center text-white font-bold text-lg">
                {post.user_email?.charAt(0).toUpperCase() ?? "S"}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-gray-900 text-base mb-2 whitespace-pre-wrap break-words">
                  {post.text}
                </div>
                <div className="flex items-center justify-between">
                  <Link
                    href={`/p/${post.id}`}
                    className="text-xs text-gray-400 hover:text-gray-600 hover:underline"
                  >
                    <time dateTime={post.created_at}>
                      {new Date(post.created_at).toLocaleString()}
                    </time>
                  </Link>
                  <button
                    onClick={() => toggleLike(post.id)}
                    disabled={!session}
                    title={session ? undefined : "Sign in to like"}
                    className={`flex items-center space-x-1 transition-colors disabled:cursor-default ${
                      isLiked ? "text-red-500" : "text-gray-500 enabled:hover:text-red-500"
                    }`}
                  >
                    <svg
                      className="w-4 h-4"
                      fill={isLiked ? "currentColor" : "none"}
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                      />
                    </svg>
                    <span className="text-sm">{count}</span>
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
