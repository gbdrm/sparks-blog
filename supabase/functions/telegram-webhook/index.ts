// Telegram is the composer. Send the bot a message and it becomes a blog post,
// then fans out to every configured network.
//
// Set as the bot's webhook with a secret_token; see docs/DAILY_POSTING.md.

import { adminClient, jsonResponse } from "../_shared/db.ts";
import { env, envIdList, requireEnv, siteUrl } from "../_shared/env.ts";
import { sendMessage, type TelegramMessage } from "../_shared/telegram.ts";
import { configuredTargets } from "../_shared/targets/index.ts";

Deno.serve(async (request) => {
  // Anyone can find a function URL, so the shared secret is what makes this
  // endpoint Telegram-only. Without it a stranger could post to your blog.
  if (request.headers.get("x-telegram-bot-api-secret-token") !== requireEnv("TELEGRAM_WEBHOOK_SECRET")) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const update = await request.json().catch(() => null);
  const message: TelegramMessage | undefined = update?.message;

  // Everything below answers 200 no matter what: a non-2xx makes Telegram redeliver
  // the same update on a loop, and a redelivery of a bad update is still bad.
  if (!message?.from || message.from.is_bot) return jsonResponse({ ok: true });

  const allowed = envIdList("TELEGRAM_ALLOWED_USER_IDS");
  if (!allowed.includes(message.from.id)) {
    console.warn(`rejected update from unlisted user ${message.from.id}`);
    await sendMessage(
      message.chat.id,
      `This bot only accepts posts from its owner.\nYour Telegram user id is ${message.from.id}.`,
    ).catch(() => {});
    return jsonResponse({ ok: true });
  }

  try {
    await handle(message);
  } catch (error) {
    console.error("webhook handler failed", error);
    await sendMessage(message.chat.id, `Could not save that: ${error}`).catch(() => {});
  }

  return jsonResponse({ ok: true });
});

async function handle(message: TelegramMessage) {
  const text = (message.text ?? message.caption ?? "").trim();
  if (!text) {
    await sendMessage(message.chat.id, "Send me text and I'll post it. Photos aren't supported yet.");
    return;
  }

  if (text.startsWith("/")) {
    await handleCommand(text, message);
    return;
  }

  const db = adminClient();

  // Telegram redelivers an update until it sees a 200. If we already stored this
  // message id, the earlier delivery succeeded and this one must not post again.
  const { data: existing } = await db
    .from("ideas")
    .select("id")
    .eq("telegram_message_id", message.message_id)
    .maybeSingle();

  if (existing) {
    console.log(`ignoring redelivery of message ${message.message_id}`);
    return;
  }

  const { data: post, error } = await db
    .from("ideas")
    .insert({
      text,
      source: "telegram",
      telegram_message_id: message.message_id,
      ...(env("AUTHOR_EMAIL") ? { user_email: env("AUTHOR_EMAIL") } : {}),
    })
    .select("id")
    .single();

  if (error) throw new Error(`Insert failed: ${error.message}`);

  const targets = configuredTargets();
  const link = siteUrl() ? `\n${siteUrl()}/p/${post.id}` : "";

  await sendMessage(
    message.chat.id,
    targets.length > 0
      ? `Posted. Sending to ${targets.map((t) => t.name).join(", ")}…${link}`
      : `Posted.${link}`,
  );

  if (targets.length === 0) return;

  const results = await invokeSyndicate(post.id);
  if (results) await sendMessage(message.chat.id, results);
}

async function handleCommand(text: string, message: TelegramMessage) {
  const command = text.split(/[\s@]/)[0].toLowerCase();
  const db = adminClient();

  switch (command) {
    case "/start":
    case "/help":
      await sendMessage(
        message.chat.id,
        [
          "Send me any message and it becomes a post on the blog, then goes out to",
          `your other networks${configuredTargets().length ? `: ${configuredTargets().map((t) => t.name).join(", ")}` : " (none configured yet)"}.`,
          "",
          "/streak — how many days in a row you've posted",
          "/retry — re-send anything that failed to syndicate",
        ].join("\n"),
      );
      return;

    case "/streak": {
      const { data } = await db.rpc("posting_streak", { tz: env("REMINDER_TIMEZONE") ?? "UTC" });
      const days = Number(data ?? 0);
      await sendMessage(
        message.chat.id,
        days > 0 ? `${days} day${days === 1 ? "" : "s"} in a row.` : "No streak yet — post something.",
      );
      return;
    }

    case "/retry": {
      const results = await invokeSyndicate();
      await sendMessage(message.chat.id, results ?? "Nothing waiting to retry.");
      return;
    }

    default:
      await sendMessage(message.chat.id, `Unknown command. Try /help.`);
  }
}

/** Calls the syndicate function and renders its report as a short status line. */
async function invokeSyndicate(postId?: number): Promise<string | null> {
  try {
    const response = await fetch(`${requireEnv("SUPABASE_URL")}/functions/v1/syndicate`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${requireEnv("SUPABASE_SERVICE_ROLE_KEY")}`,
      },
      body: JSON.stringify(postId ? { post_id: postId } : {}),
    });

    const body = await response.json();
    const results: Array<{ target: string; status: string; error?: string }> = body.results ?? [];
    if (results.length === 0) return null;

    return results
      .map((r) => (r.status === "sent" ? `✅ ${r.target}` : `❌ ${r.target}: ${r.error ?? r.status}`))
      .join("\n");
  } catch (error) {
    console.error("could not reach syndicate function", error);
    return `Syndication could not be started: ${error}`;
  }
}
