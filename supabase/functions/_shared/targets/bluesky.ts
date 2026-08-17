import { env } from "../env.ts";
import { formatForTarget } from "../format.ts";
import type { Post, PublishResult, SyndicationTarget } from "../types.ts";

const LIMIT = 300;
const LINK = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g;

/**
 * Bluesky does not linkify text on its own — a URL is inert unless the record
 * carries a facet marking its byte range. Byte offsets, not character offsets.
 */
function linkFacets(text: string) {
  const bytes = new TextEncoder();
  const facets = [];
  for (const match of text.matchAll(LINK)) {
    const start = bytes.encode(text.slice(0, match.index)).byteLength;
    facets.push({
      index: { byteStart: start, byteEnd: start + bytes.encode(match[0]).byteLength },
      features: [{ $type: "app.bsky.richtext.facet#link", uri: match[0] }],
    });
  }
  return facets;
}

export const bluesky: SyndicationTarget = {
  name: "bluesky",

  isConfigured: () => Boolean(env("BLUESKY_IDENTIFIER") && env("BLUESKY_APP_PASSWORD")),

  async publish(post: Post): Promise<PublishResult> {
    const service = env("BLUESKY_SERVICE") ?? "https://bsky.social";
    const identifier = env("BLUESKY_IDENTIFIER")!;

    const sessionResponse = await fetch(`${service}/xrpc/com.atproto.server.createSession`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier, password: env("BLUESKY_APP_PASSWORD") }),
    });
    if (!sessionResponse.ok) {
      throw new Error(`Bluesky login failed (${sessionResponse.status}): ${await sessionResponse.text()}`);
    }
    const session = await sessionResponse.json();

    const text = formatForTarget(post, LIMIT);
    const createResponse = await fetch(`${service}/xrpc/com.atproto.repo.createRecord`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${session.accessJwt}`,
      },
      body: JSON.stringify({
        repo: session.did,
        collection: "app.bsky.feed.post",
        record: {
          $type: "app.bsky.feed.post",
          text,
          facets: linkFacets(text),
          createdAt: new Date(post.created_at).toISOString(),
        },
      }),
    });
    if (!createResponse.ok) {
      throw new Error(`Bluesky post failed (${createResponse.status}): ${await createResponse.text()}`);
    }

    const { uri } = await createResponse.json();
    const rkey = uri.split("/").pop();

    return {
      externalId: uri,
      url: `https://bsky.app/profile/${session.handle ?? identifier}/post/${rkey}`,
    };
  },
};
