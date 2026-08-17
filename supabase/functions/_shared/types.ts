export interface Post {
  id: number;
  text: string;
  created_at: string;
  source: string;
}

export interface PublishResult {
  /** Provider-side id, kept so a post can be edited or deleted later. */
  externalId?: string;
  /** Permalink on the provider, shown in the Telegram confirmation. */
  url?: string;
}

export interface SyndicationTarget {
  /** Stable key. Written to syndications.target — renaming one orphans its history. */
  readonly name: string;
  /** False when its secrets are absent, which skips the network rather than failing the post. */
  isConfigured(): boolean;
  publish(post: Post): Promise<PublishResult>;
}
