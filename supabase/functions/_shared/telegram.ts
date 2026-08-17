import { requireEnv } from "./env.ts";

export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string; username?: string };
  from?: { id: number; is_bot: boolean; username?: string };
  text?: string;
  caption?: string;
  date: number;
}

export async function callTelegram<T>(
  method: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const token = requireEnv("TELEGRAM_BOT_TOKEN");
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok || body?.ok !== true) {
    throw new Error(
      `Telegram ${method} failed (${response.status}): ${body?.description ?? "unknown error"}`,
    );
  }
  return body.result as T;
}

export function sendMessage(
  chatId: number | string,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<TelegramMessage> {
  return callTelegram<TelegramMessage>("sendMessage", {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    ...extra,
  });
}
