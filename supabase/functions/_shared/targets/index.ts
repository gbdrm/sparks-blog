import { bluesky } from "./bluesky.ts";
import { mastodon } from "./mastodon.ts";
import { telegramChannel } from "./telegram-channel.ts";
import { threads } from "./threads.ts";
import type { SyndicationTarget } from "../types.ts";

/**
 * Every network the blog can syndicate to.
 *
 * To add one: write an adapter next to these implementing SyndicationTarget,
 * and add it here. A target whose secrets are absent reports isConfigured()
 * false and is skipped, so listing one costs nothing until you configure it.
 */
export const ALL_TARGETS: SyndicationTarget[] = [
  telegramChannel,
  bluesky,
  mastodon,
  threads,
];

export function configuredTargets(): SyndicationTarget[] {
  return ALL_TARGETS.filter((target) => target.isConfigured());
}
