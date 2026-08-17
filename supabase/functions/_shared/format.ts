import { siteUrl } from "./env.ts";
import type { Post } from "./types.ts";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Bluesky and Threads count user-perceived characters, not UTF-16 code units,
 *  so an emoji or a combining accent must count as one. */
export function graphemeLength(text: string): number {
  let count = 0;
  for (const _ of segmenter.segment(text)) count++;
  return count;
}

function truncateGraphemes(text: string, max: number): string {
  if (graphemeLength(text) <= max) return text;
  let out = "";
  let count = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (count >= max - 1) break;
    out += segment;
    count++;
  }
  return `${out.trimEnd()}…`;
}

export function permalink(post: Post): string | undefined {
  const base = siteUrl();
  return base ? `${base}/p/${post.id}` : undefined;
}

/**
 * Fits a post into one network's character budget.
 *
 * The blog is the canonical home, so the permalink is appended whenever there is
 * room and always kept when the body has to be cut — a truncated copy without a
 * link back is a dead end for the reader.
 */
export function formatForTarget(post: Post, limit: number): string {
  const body = post.text.trim();
  const url = permalink(post);

  if (!url) return truncateGraphemes(body, limit);

  const reserved = graphemeLength(url) + 2; // the url plus the blank line before it
  if (graphemeLength(body) + reserved <= limit) return `${body}\n\n${url}`;

  return `${truncateGraphemes(body, limit - reserved)}\n\n${url}`;
}
