// Keeps the Threads token alive.
//
// A Threads long-lived token dies after 60 days, and when it does, syndication
// fails silently in the background rather than anywhere you'd notice. Run this
// weekly (see docs/DAILY_POSTING.md) and the token never reaches that age.

import { isServiceRole } from "../_shared/auth.ts";
import { jsonResponse } from "../_shared/db.ts";
import { env } from "../_shared/env.ts";
import { getToken, saveToken } from "../_shared/tokens.ts";
import { sendMessage } from "../_shared/telegram.ts";

Deno.serve(async (request) => {
  if (!isServiceRole(request)) return jsonResponse({ error: "unauthorized" }, 401);

  const current = await getToken("threads", "THREADS_ACCESS_TOKEN");
  if (!current) return jsonResponse({ ok: true, skipped: "no threads token configured" });

  try {
    const url = new URL("https://graph.threads.net/refresh_access_token");
    url.searchParams.set("grant_type", "th_refresh_token");
    url.searchParams.set("access_token", current);

    const response = await fetch(url);
    const body = await response.json().catch(() => ({}));

    if (!response.ok || !body.access_token) {
      throw new Error(body.error?.message ?? `HTTP ${response.status}`);
    }

    await saveToken("threads", body.access_token, body.expires_in);
    return jsonResponse({ ok: true, provider: "threads", expires_in: body.expires_in });
  } catch (error) {
    // Worth interrupting for: once this stops working the clock is running, and
    // re-authorising needs you to walk through Meta's OAuth screen by hand.
    console.error("threads token refresh failed", error);
    const chatId = env("TELEGRAM_REMINDER_CHAT_ID");
    if (chatId) {
      await sendMessage(
        chatId,
        `⚠️ Threads token refresh failed: ${error}\nRe-authorise before it expires or Threads posting will stop.`,
      ).catch(() => {});
    }
    return jsonResponse({ ok: false, error: String(error) }, 500);
  }
});
