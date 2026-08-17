import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { requireEnv } from "./env.ts";

/** Service-role client. Both SUPABASE_ vars are injected into every Edge Function
 *  by the platform, so nothing here needs to be set by hand. */
export function adminClient(): SupabaseClient {
  return createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
