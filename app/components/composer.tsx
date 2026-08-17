"use client";
import { useSessionContext, useSupabaseClient } from "@supabase/auth-helpers-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * The web composer, for posts longer than you'd want to thumb into Telegram.
 *
 * This writes the post and stops there. The syndicate function's sweep picks up
 * posts that have no syndication rows yet, so a web post fans out on the next
 * cron tick rather than instantly — the tradeoff for not putting a service-role
 * key inside a database trigger.
 */
export default function Composer() {
  const { session } = useSessionContext();
  const supabase = useSupabaseClient();
  const router = useRouter();
  const [text, setText] = useState("");
  const [isPosting, setIsPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) return null;

  const post = async () => {
    if (!text.trim()) return;

    setIsPosting(true);
    setError(null);

    const { error: insertError } = await supabase
      .from("ideas")
      .insert([{ text: text.trim(), source: "web" }]);

    setIsPosting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setText("");
    router.refresh();
  };

  return (
    <div className="bg-white rounded-xl shadow-md p-4 mb-8 border border-gray-100">
      <div className="flex items-start space-x-3">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="What's on your mind today?"
          rows={3}
          disabled={isPosting}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              post();
            }
          }}
          className="flex-1 px-4 py-3 rounded-2xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-900 bg-gray-50 outline-none resize-y min-h-[5rem]"
        />
        <button
          onClick={post}
          disabled={!text.trim() || isPosting}
          className="bg-gradient-to-r from-blue-500 to-purple-600 text-white px-6 py-2 rounded-full font-bold hover:from-blue-600 hover:to-purple-700 transition-all duration-200 shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isPosting ? "Posting…" : "Post"}
        </button>
      </div>
      <p className="text-xs text-gray-400 mt-2">⌘/Ctrl + Enter to post</p>
      {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
    </div>
  );
}
