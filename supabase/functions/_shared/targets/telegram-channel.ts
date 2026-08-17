import { env } from "../env.ts";
import { formatForTarget } from "../format.ts";
import { sendMessage } from "../telegram.ts";
import type { Post, PublishResult, SyndicationTarget } from "../types.ts";

const LIMIT = 4096;

export const telegramChannel: SyndicationTarget = {
  name: "telegram_channel",

  isConfigured: () => Boolean(env("TELEGRAM_BOT_TOKEN") && env("TELEGRAM_CHANNEL_ID")),

  async publish(post: Post): Promise<PublishResult> {
    const channel = env("TELEGRAM_CHANNEL_ID")!;
    const message = await sendMessage(channel, formatForTarget(post, LIMIT));

    // Only public channels (@handle) have a guessable permalink; private ones
    // are addressed by numeric id and have no shareable URL.
    const handle = channel.startsWith("@") ? channel.slice(1) : message.chat.username;

    return {
      externalId: String(message.message_id),
      url: handle ? `https://t.me/${handle}/${message.message_id}` : undefined,
    };
  },
};
