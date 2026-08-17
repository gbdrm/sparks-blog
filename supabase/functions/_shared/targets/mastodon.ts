import { env } from "../env.ts";
import { formatForTarget } from "../format.ts";
import type { Post, PublishResult, SyndicationTarget } from "../types.ts";

const LIMIT = 500;

export const mastodon: SyndicationTarget = {
  name: "mastodon",

  isConfigured: () => Boolean(env("MASTODON_BASE_URL") && env("MASTODON_ACCESS_TOKEN")),

  async publish(post: Post): Promise<PublishResult> {
    const base = env("MASTODON_BASE_URL")!.replace(/\/+$/, "");

    const response = await fetch(`${base}/api/v1/statuses`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env("MASTODON_ACCESS_TOKEN")}`,
        // Mastodon dedupes on this server-side, so a retry after a timeout
        // returns the original status instead of posting twice.
        "Idempotency-Key": `sparks-${post.id}`,
      },
      body: JSON.stringify({
        status: formatForTarget(post, LIMIT),
        visibility: env("MASTODON_VISIBILITY") ?? "public",
      }),
    });

    if (!response.ok) {
      throw new Error(`Mastodon post failed (${response.status}): ${await response.text()}`);
    }

    const status = await response.json();
    return { externalId: status.id, url: status.url };
  },
};
