import { env } from "../env.ts";
import { formatForTarget } from "../format.ts";
import { getToken } from "../tokens.ts";
import type { Post, PublishResult, SyndicationTarget } from "../types.ts";

const LIMIT = 500;
export const THREADS_API = "https://graph.threads.net/v1.0";

/**
 * Threads publishes in two steps: build a media container, then publish it.
 * Both calls are required; a container left unpublished expires after 24h.
 *
 * The access token expires every 60 days and is rotated by the refresh-tokens
 * function, so it is read from integration_tokens rather than the environment.
 */
export const threads: SyndicationTarget = {
  name: "threads",

  isConfigured: () =>
    Boolean(env("THREADS_USER_ID") && (env("THREADS_ACCESS_TOKEN") || env("THREADS_ENABLED"))),

  async publish(post: Post): Promise<PublishResult> {
    const userId = env("THREADS_USER_ID")!;
    const token = await getToken("threads", "THREADS_ACCESS_TOKEN");
    if (!token) throw new Error("No Threads access token in integration_tokens or THREADS_ACCESS_TOKEN");

    const container = await threadsPost(`${userId}/threads`, {
      media_type: "TEXT",
      text: formatForTarget(post, LIMIT),
      access_token: token,
    });

    const published = await threadsPost(`${userId}/threads_publish`, {
      creation_id: container.id,
      access_token: token,
    });

    // Best effort: a missing permalink is not worth failing an already-published post over.
    let url: string | undefined;
    try {
      const details = await fetch(
        `${THREADS_API}/${published.id}?fields=permalink&access_token=${encodeURIComponent(token)}`,
      );
      if (details.ok) url = (await details.json()).permalink;
    } catch {
      // ignore
    }

    return { externalId: published.id, url };
  },
};

async function threadsPost(path: string, params: Record<string, string>) {
  const response = await fetch(`${THREADS_API}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) {
    throw new Error(
      `Threads ${path} failed (${response.status}): ${body.error?.message ?? "unknown error"}`,
    );
  }
  return body as { id: string };
}
