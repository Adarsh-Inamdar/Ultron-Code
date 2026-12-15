import "server-only";
import { getServerSetting } from "@/lib/integrations/memory";
import type { ApprovalRequest } from "@/lib/types";

export function isTelegramConfigured(): boolean {
  return Boolean(
    process.env.TELEGRAM_BOT_TOKEN?.trim() &&
      process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim() &&
      process.env.TELEGRAM_WEBHOOK_SECRET?.trim(),
  );
}

function botApiUrl(method: string): string {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
  return `https://api.telegram.org/bot${token}/${method}`;
}

/** Escapes special characters for Telegram HTML parse_mode cleanly without brittle MarkdownV2 failures. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function splitChunks(text: string, maxLen = 3500): string[] {
  if (text.length <= maxLen) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > 0) {
    if (rest.length <= maxLen) {
      chunks.push(rest);
      break;
    }
    let cut = rest.lastIndexOf("\n", maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf(" ", maxLen);
    if (cut < maxLen * 0.3) cut = maxLen;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  return chunks;
}

export async function sendTelegramChatAction(chatId: string | number, action: "typing" | "record_voice" = "typing") {
  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) return;
  await fetch(botApiUrl("sendChatAction"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, action }),
  }).catch(() => {});
}

export async function sendTelegramMessage(
  text: string,
  options?: {
    chatId?: string | number;
    replyMarkup?: Record<string, unknown>;
  },
): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = options?.chatId ?? process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
  if (!token || !chatId) return { ok: false, error: "Telegram not configured" };

  const chunks = splitChunks(text, 3500);
  for (let i = 0; i < chunks.length; i++) {
    const isLast = i === chunks.length - 1;
    const res = await fetch(botApiUrl("sendMessage"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: escapeHtml(chunks[i]),
        parse_mode: "HTML",
        ...(isLast && options?.replyMarkup ? { reply_markup: options.replyMarkup } : {}),
      }),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      return { ok: false, error: err || `Telegram API error (${res.status})` };
    }
  }
  return { ok: true };
}

export async function sendTelegramVoice(audioBuffer: Buffer, chatId?: string | number) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const targetChat = chatId ?? process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
  if (!token || !targetChat) return;

  const form = new FormData();
  form.append("chat_id", String(targetChat));
  form.append("audio", new Blob([new Uint8Array(audioBuffer)], { type: "audio/mpeg" }), "ultron-reply.mp3");
  await fetch(botApiUrl("sendAudio"), { method: "POST", body: form }).catch(() => {});
}

export async function sendTelegramApproval(approval: ApprovalRequest, chatId?: string | number) {
  return sendTelegramMessage(
    `🛡️ Approval needed: ${approval.title}\n${approval.summary}`,
    {
      chatId,
      replyMarkup: {
        inline_keyboard: [
          [
            { text: "✅ Approve", callback_data: `approve:${approval.id}` },
            { text: "❌ Cancel", callback_data: `cancel:${approval.id}` },
          ],
        ],
      },
    },
  );
}

export async function answerCallbackQuery(callbackQueryId: string, text: string) {
  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) return;
  await fetch(botApiUrl("answerCallbackQuery"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
  }).catch(() => {});
}

export async function downloadTelegramFile(fileId: string): Promise<{ buffer: Buffer; filePath: string } | null> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return null;
  const infoRes = await fetch(botApiUrl(`getFile?file_id=${encodeURIComponent(fileId)}`));
  if (!infoRes.ok) return null;
  const info = (await infoRes.json()) as { ok: boolean; result?: { file_path?: string } };
  const filePath = info.result?.file_path;
  if (!filePath) return null;
  const dlRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`);
  if (!dlRes.ok) return null;
  const arr = await dlRes.arrayBuffer();
  return { buffer: Buffer.from(arr), filePath };
}

/** Sends a push-style message to Telegram if the user enabled Telegram output in Settings. */
export async function maybeSendTelegramAlert(text: string) {
  if (!isTelegramConfigured()) return;
  const enabled = await getServerSetting<boolean>("telegramOutput", true);
  if (!enabled) return;
  await sendTelegramMessage(text);
}
