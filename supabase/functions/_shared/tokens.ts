import { adminClient } from "./db.ts";
import { env } from "./env.ts";

/**
 * Reads a rotating OAuth token from the database, falling back to the env var
 * used to seed it. The DB copy wins because the refresh job writes there — an
 * env var cannot be updated from inside a function.
 */
export async function getToken(provider: string, seedEnvVar: string): Promise<string | undefined> {
  const { data } = await adminClient()
    .from("integration_tokens")
    .select("access_token")
    .eq("provider", provider)
    .maybeSingle();

  return data?.access_token ?? env(seedEnvVar);
}

export async function saveToken(
  provider: string,
  accessToken: string,
  expiresInSeconds?: number,
): Promise<void> {
  const expiresAt = expiresInSeconds
    ? new Date(Date.now() + expiresInSeconds * 1000).toISOString()
    : null;

  const { error } = await adminClient()
    .from("integration_tokens")
    .upsert({ provider, access_token: accessToken, expires_at: expiresAt }, { onConflict: "provider" });

  if (error) throw new Error(`Could not persist ${provider} token: ${error.message}`);
}
