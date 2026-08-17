# Daily posting setup

You write a message to your Telegram bot. It becomes a blog post, then goes out to
every network you've configured. Each morning the bot nudges you — but only on days
you haven't posted yet.

Everything server-side runs as Supabase Edge Functions, so there is no second host
to pay for or keep alive. The Next.js app is a read-only front end you can deploy
wherever you like.

```
  Telegram DM ──► telegram-webhook ──► ideas table ──► syndicate ──┬─► Telegram channel
                                            ▲                      ├─► Bluesky
  web composer ─────────────────────────────┘                      ├─► Mastodon
                                                                   └─► Threads
  pg_cron ──► daily-reminder ──► Telegram DM
```

---

## 1. Prerequisites

```bash
npm install -g supabase
supabase login
supabase link --project-ref <your-project-ref>
```

Your project ref is in the Supabase dashboard URL.

## 2. Apply the migration

```bash
supabase db push
```

This is additive — it adds columns to `ideas` and creates `syndications`,
`integration_tokens`, and `reminder_log`. Existing posts and likes are untouched.

## 3. Create the Telegram bot

1. Message [@BotFather](https://t.me/BotFather), send `/newbot`, follow the prompts.
   Keep the token it gives you.
2. Send your new bot a `/start`.
3. You need your own numeric user id. Easiest way: finish the setup below, then
   message the bot — since you aren't on the allow-list yet, it replies with your id.
   Put that id in `TELEGRAM_ALLOWED_USER_IDS` and message it again.
4. For the channel: create it, add the bot as an administrator with "Post messages"
   permission. Use `@yourchannel` for a public channel, or the numeric `-100…` id
   for a private one.

## 4. Set the secrets

```bash
supabase secrets set \
  TELEGRAM_BOT_TOKEN="123456:ABC…" \
  TELEGRAM_WEBHOOK_SECRET="$(openssl rand -hex 32)" \
  TELEGRAM_ALLOWED_USER_IDS="<your numeric id>" \
  TELEGRAM_CHANNEL_ID="@yourchannel" \
  TELEGRAM_REMINDER_CHAT_ID="<your numeric id>" \
  REMINDER_TIMEZONE="Europe/Kyiv" \
  SITE_URL="https://your-blog.example" \
  AUTHOR_EMAIL="you@example.com"
```

Save the value you generated for `TELEGRAM_WEBHOOK_SECRET` — step 6 needs it.

| Secret | Required | Purpose |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | yes | Bot API access |
| `TELEGRAM_WEBHOOK_SECRET` | yes | Proves an incoming webhook is really Telegram |
| `TELEGRAM_ALLOWED_USER_IDS` | yes | Comma-separated ids allowed to post |
| `TELEGRAM_REMINDER_CHAT_ID` | yes | Where the daily nudge is sent |
| `TELEGRAM_CHANNEL_ID` | no | Enables the channel target |
| `REMINDER_TIMEZONE` | no | IANA name, default `UTC` |
| `SITE_URL` | no | Enables permalinks back to the blog |
| `AUTHOR_EMAIL` | no | Stamped on posts made via Telegram |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically — don't set them.

## 5. Deploy the functions

```bash
supabase functions deploy telegram-webhook
supabase functions deploy syndicate
supabase functions deploy daily-reminder
supabase functions deploy refresh-tokens
```

## 6. Point Telegram at the webhook

```bash
curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
  -H 'content-type: application/json' \
  -d '{
    "url": "https://<project-ref>.supabase.co/functions/v1/telegram-webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>",
    "allowed_updates": ["message"]
  }'
```

Check it took: `curl "https://api.telegram.org/bot<BOT_TOKEN>/getWebhookInfo"`.
A non-empty `last_error_message` there is the first place to look if posting goes quiet.

**Send your bot a message now.** It should reply "Posted." and the text should appear
on the blog. If you're not on the allow-list yet, it replies with your user id instead —
add it to `TELEGRAM_ALLOWED_USER_IDS`, redeploy, and try again.

## 7. Schedule the cron jobs

In the Supabase SQL editor. Store the service key in Vault rather than pasting it
into the job body, where it would be readable in `cron.job` forever:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<your-service-role-key>', 'service_role_key');
```

Then schedule the three jobs (replace `<project-ref>`):

```sql
-- The daily nudge. 06:00 UTC; set it to whatever hour suits, in UTC.
select cron.schedule('daily-reminder', '0 6 * * *', $$
  select net.http_post(
    url     := 'https://<project-ref>.supabase.co/functions/v1/daily-reminder',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'
      )
    ),
    body    := '{}'::jsonb
  );
$$);

-- Picks up web-composer posts and retries anything that failed.
select cron.schedule('syndicate-sweep', '*/5 * * * *', $$
  select net.http_post(
    url     := 'https://<project-ref>.supabase.co/functions/v1/syndicate',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'
      )
    ),
    body    := '{}'::jsonb
  );
$$);

-- Only matters once Threads is configured, but harmless before then.
select cron.schedule('refresh-tokens', '0 4 * * 1', $$
  select net.http_post(
    url     := 'https://<project-ref>.supabase.co/functions/v1/refresh-tokens',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'
      )
    ),
    body    := '{}'::jsonb
  );
$$);
```

`cron.schedule` is keyed by name, so re-running one of these replaces it rather than
creating a duplicate. Check what's scheduled with `select * from cron.job;`.

Note that `cron.schedule` takes **UTC**. `REMINDER_TIMEZONE` does not change when the
job fires — it decides which calendar day counts as "today" when working out whether
you've already posted and how long your streak is. Set it to the zone you actually
live in, or a post written just after midnight will be credited to the day before.

You can check the streak calculation directly:

```sql
select public.posting_streak('Europe/Kyiv');
```

---

## Networks

Each is optional. A network with no secrets set is skipped, not failed, so you can
add them one at a time.

### Telegram channel

Covered in step 3–4. Nothing further.

### Bluesky

Settings → Privacy and Security → App Passwords. Use an app password, never your
account password.

```bash
supabase secrets set \
  BLUESKY_IDENTIFIER="you.bsky.social" \
  BLUESKY_APP_PASSWORD="xxxx-xxxx-xxxx-xxxx"
```

Set `BLUESKY_SERVICE` too if you're on a PDS other than `https://bsky.social`.

### Mastodon

Preferences → Development → New application. It needs the `write:statuses` scope
only. Copy "Your access token".

```bash
supabase secrets set \
  MASTODON_BASE_URL="https://mastodon.social" \
  MASTODON_ACCESS_TOKEN="…"
```

Optionally `MASTODON_VISIBILITY` (`public`, `unlisted`, `private`); defaults to `public`.

### Threads

The fiddly one, and the only one that can break on its own months later.

1. At [developers.facebook.com](https://developers.facebook.com), create an app and
   add the **Threads API** use case with the `threads_basic` and
   `threads_content_publish` permissions.
2. Add yourself as a Threads tester and accept the invite in your Threads account
   settings.
3. Run the OAuth flow once to get a short-lived token, then exchange it:

   ```bash
   curl -s -G "https://graph.threads.net/access_token" \
     -d grant_type=th_exchange_token \
     -d client_secret="<THREADS_APP_SECRET>" \
     -d access_token="<SHORT_LIVED_TOKEN>"
   ```

4. That returns a 60-day token. Seed it:

   ```bash
   supabase secrets set \
     THREADS_USER_ID="<your threads user id>" \
     THREADS_ACCESS_TOKEN="<long lived token>"
   ```

The weekly `refresh-tokens` job rotates it from then on and writes the new value to
`integration_tokens`, which takes precedence over the env var. If you'd rather clear
`THREADS_ACCESS_TOKEN` once the database copy exists, set `THREADS_ENABLED=1` so the
target still reports itself as configured. If a refresh ever
fails, the bot messages you — act on that, because a dead token stops Threads posting
silently and re-authorising means walking through Meta's flow again by hand.

### Adding another network

One file and one line:

1. Copy `supabase/functions/_shared/targets/mastodon.ts` as a starting point and
   implement `SyndicationTarget` — `name`, `isConfigured()`, `publish()`.
2. Add it to `ALL_TARGETS` in `supabase/functions/_shared/targets/index.ts`.
3. Set its secrets and redeploy `syndicate` and `telegram-webhook`.

Existing posts aren't backfilled beyond the sweep's three-day window, so a new
network starts from roughly now rather than replaying your archive.

Worth knowing before you try: **X/Twitter** write access requires a paid API tier,
and **LinkedIn** requires an approved partner app for posting. Neither is a code
problem, so neither has an adapter here.

---

## Bot commands

| Command | Effect |
| --- | --- |
| any plain message | Becomes a post and syndicates |
| `/streak` | Consecutive days you've posted |
| `/retry` | Re-sends anything that failed |
| `/help` | Lists the above and the configured networks |

---

## Troubleshooting

**The bot doesn't answer.** `getWebhookInfo` shows the last delivery error. A 401
there means `TELEGRAM_WEBHOOK_SECRET` differs between `setWebhook` and the function's
secrets.

**Posts appear on the blog but nowhere else.** Check the rows:

```sql
select target, status, attempts, error, updated_at
from syndications order by id desc limit 20;
```

`skipped` with "target not configured" means the secrets for that network are missing.
`failed` keeps the provider's error message. Fix the cause, then `/retry`.

**A network gave up.** After 5 attempts the sweep stops picking a row up. Reset it:

```sql
update syndications set status = 'pending', attempts = 0 where id = <row id>;
```

**Nothing retries at all.** `select * from cron.job;` — if `syndicate-sweep` isn't
there, step 7 didn't run. `select * from cron.job_run_details order by start_time desc
limit 10;` shows whether jobs are firing and what they returned.

**The reminder fires on days you already posted.** `REMINDER_TIMEZONE` is probably
wrong, so "today" is being measured in the wrong day boundary.

**Reminder never arrives.** It stays silent by design once you've posted. To prove it
works, call it with `?force=1`, which bypasses both the already-posted and
already-reminded checks.
