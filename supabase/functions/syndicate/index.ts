// Fans one post out to every configured network, and retries whatever failed
// earlier. Safe to call repeatedly: a row that already reached 'sent' is never
// published again, which is what keeps a retry from duplicating your post.
//
// POST { "post_id": 123 }  -> publish that post
// POST { }                 -> sweep pending/failed rows (called by cron)

import { isServiceRole } from "../_shared/auth.ts";
import { adminClient, jsonResponse } from "../_shared/db.ts";
import { configuredTargets } from "../_shared/targets/index.ts";
import type { Post } from "../_shared/types.ts";

const MAX_ATTEMPTS = 5;

// How far back the sweep looks for posts that were never queued. Long enough to
// cover a weekend outage, short enough that turning on a new network doesn't
// replay your entire archive into it.
const LOOKBACK_DAYS = 3;

// How long a row may sit in 'sending' before another worker assumes the previous
// one died. Longer than any real publish, shorter than the gap between sweeps.
const STALE_SENDING_MINUTES = 10;

Deno.serve(async (request) => {
  if (request.method !== "POST") return jsonResponse({ error: "POST only" }, 405);
  if (!isServiceRole(request)) return jsonResponse({ error: "unauthorized" }, 401);

  const db = adminClient();
  const { post_id } = await request.json().catch(() => ({ post_id: undefined }));

  try {
    const results = post_id
      ? await syndicatePost(db, Number(post_id))
      : await sweepUnfinished(db);
    return jsonResponse({ ok: true, results });
  } catch (error) {
    console.error("syndicate failed", error);
    return jsonResponse({ ok: false, error: String(error) }, 500);
  }
});

async function syndicatePost(db: ReturnType<typeof adminClient>, postId: number) {
  const { data: post, error } = await db
    .from("ideas")
    .select("id, text, created_at, source")
    .eq("id", postId)
    .single();

  if (error || !post) throw new Error(`Post ${postId} not found: ${error?.message}`);

  const targets = configuredTargets();
  if (targets.length === 0) return [];

  // Claim a row per target up front. The unique (idea_id, target) constraint means
  // a second concurrent call finds the rows already there instead of creating twins.
  await db.from("syndications").upsert(
    targets.map((target) => ({ idea_id: post.id, target: target.name, status: "pending" })),
    { onConflict: "idea_id,target", ignoreDuplicates: true },
  );

  const { data: rows } = await db
    .from("syndications")
    .select("id, target, status, attempts")
    .eq("idea_id", post.id)
    .neq("status", "sent");

  return await Promise.all(
    (rows ?? []).map((row) => publishOne(db, post as Post, row.id, row.target)),
  );
}

async function sweepUnfinished(db: ReturnType<typeof adminClient>) {
  await claimUnsyndicatedPosts(db);

  // Rows stuck in 'sending' belong to a worker that died mid-publish. After the
  // stale window they are fair game again — the alternative is a row that never
  // retries because nothing is coming back to release it.
  const staleBefore = new Date(Date.now() - STALE_SENDING_MINUTES * 60_000).toISOString();

  const { data: rows } = await db
    .from("syndications")
    .select("id, target, attempts, ideas(id, text, created_at, source)")
    .or(`status.in.(pending,failed),and(status.eq.sending,updated_at.lt.${staleBefore})`)
    .lt("attempts", MAX_ATTEMPTS)
    .order("updated_at", { ascending: true })
    .limit(25);

  return await Promise.all(
    (rows ?? [])
      .filter((row) => row.ideas)
      .map((row) => publishOne(db, row.ideas as unknown as Post, row.id, row.target)),
  );
}

/**
 * Gives recent posts that have no syndication rows yet a full set of pending ones.
 *
 * A post written in the web composer goes straight into the table without anything
 * calling this function, so the sweep is what picks it up. It also catches posts
 * from before a network was configured, and anything missed while a deploy was down.
 */
async function claimUnsyndicatedPosts(db: ReturnType<typeof adminClient>) {
  const targets = configuredTargets();
  if (targets.length === 0) return;

  const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60_000).toISOString();

  const { data: recent } = await db
    .from("ideas")
    .select("id, syndications(target)")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(50);

  const missing = (recent ?? []).flatMap((post) => {
    const already = new Set(
      ((post.syndications ?? []) as { target: string }[]).map((row) => row.target),
    );
    return targets
      .filter((target) => !already.has(target.name))
      .map((target) => ({ idea_id: post.id, target: target.name, status: "pending" }));
  });

  if (missing.length > 0) {
    await db.from("syndications").upsert(missing, {
      onConflict: "idea_id,target",
      ignoreDuplicates: true,
    });
  }
}

async function publishOne(
  db: ReturnType<typeof adminClient>,
  post: Post,
  rowId: number,
  targetName: string,
) {
  const target = configuredTargets().find((candidate) => candidate.name === targetName);

  // A target that was configured when the row was created but is not any more:
  // park it rather than burning retries on secrets that no longer exist.
  if (!target) {
    await db.from("syndications")
      .update({ status: "skipped", error: "target not configured" })
      .eq("id", rowId);
    return { target: targetName, status: "skipped" };
  }

  const claimed = await claimRow(db, rowId);
  if (!claimed) return { target: targetName, status: "skipped", error: "already in flight" };

  try {
    const { externalId, url } = await target.publish(post);
    await db.from("syndications").update({
      status: "sent",
      external_id: externalId ?? null,
      external_url: url ?? null,
      error: null,
    }).eq("id", rowId);

    return { target: targetName, status: "sent", url };
  } catch (error) {
    const message = String(error).slice(0, 500);
    console.error(`syndication to ${targetName} failed`, message);

    await db.from("syndications")
      .update({ status: "failed", error: message })
      .eq("id", rowId);

    return { target: targetName, status: "failed", error: message };
  }
}

/**
 * Takes exclusive ownership of a row, or reports that someone else has it.
 *
 * This is one UPDATE, so Postgres serialises it: if the cron sweep and the
 * Telegram webhook reach for the same row together, exactly one sees a row come
 * back and the other publishes nothing. Without it, both would post.
 */
async function claimRow(db: ReturnType<typeof adminClient>, rowId: number): Promise<boolean> {
  const staleBefore = new Date(Date.now() - STALE_SENDING_MINUTES * 60_000).toISOString();

  const { data, error } = await db
    .from("syndications")
    .update({ status: "sending" })
    .eq("id", rowId)
    .or(`status.in.(pending,failed),and(status.eq.sending,updated_at.lt.${staleBefore})`)
    .select("id, attempts");

  if (error || !data || data.length === 0) return false;

  await db
    .from("syndications")
    .update({ attempts: (data[0].attempts ?? 0) + 1 })
    .eq("id", rowId);

  return true;
}
