# SparksBlog

A short-form daily blog you post to from Telegram. Messages sent to the bot become
posts, fan out to your other networks, and a daily reminder nudges you only on days
you haven't written yet.

- **Front end** — Next.js 15 App Router, server-rendered, reads from Supabase.
- **Back end** — Supabase Postgres plus four Edge Functions. No other host required.
- **Networks** — Telegram channel, Bluesky, Mastodon, Threads. Adding another is one file.

Full setup: **[docs/DAILY_POSTING.md](docs/DAILY_POSTING.md)**.

## Local development

```bash
npm install
```

Create `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=your-supabase-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

```bash
npm run dev
```

Then open <http://localhost:3000>.

## Layout

```
app/
  page.tsx              feed, server-rendered
  p/[id]/page.tsx       permalink — where syndicated copies link back to
  components/           timeline, composer, auth bar (client)
  lib/posts.ts          server-side reads
supabase/
  migrations/           schema
  functions/
    telegram-webhook/   bot messages in
    syndicate/          fan-out and retries
    daily-reminder/     the nudge
    refresh-tokens/     keeps the Threads token alive
    _shared/targets/    one file per network
```

## How a post travels

A message to the bot is written to `ideas`, then `syndicate` publishes it to each
configured network and records the outcome in `syndications` — one row per
(post, network), which is what stops a retry from posting twice.

Posts written in the web composer are picked up by the sweep that runs every five
minutes, so they go out on a short delay rather than instantly.
