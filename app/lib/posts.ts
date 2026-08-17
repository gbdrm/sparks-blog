import { createClient } from "@supabase/supabase-js";

export interface Post {
  id: number;
  text: string;
  created_at: string;
  user_email?: string | null;
  source?: string | null;
  likes_count: number;
}

interface PostRow extends Omit<Post, "likes_count"> {
  likes_count: { count: number }[] | null;
}

/**
 * Read-only client for server rendering. Uses the anon key and no session, so it
 * sees exactly what a logged-out visitor sees — which is the right basis for the
 * HTML that gets cached and indexed.
 */
function readClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function toPost(row: PostRow): Post {
  return { ...row, likes_count: row.likes_count?.[0]?.count ?? 0 };
}

export async function getPosts(limit = 50): Promise<Post[]> {
  const supabase = readClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("ideas")
    .select("id, text, created_at, user_email, source, likes_count:likes(count)")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("Could not load posts:", error.message);
    return [];
  }
  return (data as PostRow[]).map(toPost);
}

export async function getPost(id: number): Promise<Post | null> {
  const supabase = readClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("ideas")
    .select("id, text, created_at, user_email, source, likes_count:likes(count)")
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;
  return toPost(data as PostRow);
}
