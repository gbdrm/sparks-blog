// The daily nudge. Invoked by pg_cron; see docs/DAILY_POSTING.md for the schedule.
//
// Stays quiet on days you've already posted — a reminder that fires when the job
// is done is the fastest way to train yourself to ignore it.

import { isServiceRole } from "../_shared/auth.ts";
import { adminClient, jsonResponse } from "../_shared/db.ts";
import { env, requireEnv } from "../_shared/env.ts";
import { sendMessage } from "../_shared/telegram.ts";

Deno.serve(async (request) => {
  if (!isServiceRole(request)) return jsonResponse({ error: "unauthorized" }, 401);

  const chatId = Number(requireEnv("TELEGRAM_REMINDER_CHAT_ID"));
  const timezone = env("REMINDER_TIMEZONE") ?? "UTC";
  const force = new URL(request.url).searchParams.get("force") === "1";

  const db = adminClient();
  const today = localDate(timezone);

  if (!force && (await hasPostedOn(db, today, timezone))) {
    return jsonResponse({ ok: true, skipped: "already posted today" });
  }

  // Insert-first, send-second: the unique (chat_id, kind, sent_on) index is what
  // stops a retried or double-scheduled cron tick from nagging you twice.
  if (!force) {
    const { error } = await db
      .from("reminder_log")
      .insert({ chat_id: chatId, kind: "daily", sent_on: today });

    if (error) {
      return jsonResponse({ ok: true, skipped: "already reminded today" });
    }
  }

  const { data: streak } = await db.rpc("posting_streak", { tz: timezone });
  const days = Number(streak ?? 0);

  await sendMessage(chatId, reminderText(days));
  return jsonResponse({ ok: true, sent: true, streak: days });
});

function reminderText(streak: number): string {
  if (streak > 1) {
    return `You're on ${streak} days. Don't break it — reply here and it goes live.`;
  }
  if (streak === 1) {
    return "Day one yesterday. Reply here to make it two.";
  }
  return "Nothing posted yet. Reply to this message and it goes straight to the blog.";
}

/** Calendar date in the reminder's timezone, as YYYY-MM-DD. */
function localDate(timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function hasPostedOn(
  db: ReturnType<typeof adminClient>,
  date: string,
  timezone: string,
): Promise<boolean> {
  // Bracket the local day in UTC so "today" means your today, not the server's.
  // The trailing Z is load-bearing: without it the runtime's own timezone would
  // decide where the day starts.
  const start = new Date(`${date}T00:00:00Z`);
  const offsetMinutes = timezoneOffsetMinutes(timezone, start);
  const from = new Date(start.getTime() - offsetMinutes * 60_000);
  const to = new Date(from.getTime() + 24 * 60 * 60_000);

  const { count } = await db
    .from("ideas")
    .select("id", { count: "exact", head: true })
    .gte("created_at", from.toISOString())
    .lt("created_at", to.toISOString());

  return (count ?? 0) > 0;
}

function timezoneOffsetMinutes(timezone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "longOffset",
  }).formatToParts(at);

  const name = parts.find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  const match = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  if (!match) return 0;

  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3]));
}
