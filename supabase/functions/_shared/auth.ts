import { requireEnv } from "./env.ts";

/**
 * Requires the service-role key specifically.
 *
 * Supabase's built-in verify_jwt also accepts the anon key, which is published in
 * the browser bundle — so it alone would let any visitor trigger these functions.
 */
export function isServiceRole(request: Request): boolean {
  const header = request.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  return token.length > 0 && token === requireEnv("SUPABASE_SERVICE_ROLE_KEY");
}
