import { NextResponse } from "next/server";
import { runUltronChat } from "@/lib/chat-engine";
import { generateMorningBriefing } from "@/lib/integrations/briefings";
import { askDocument, uploadDocument } from "@/lib/integrations/documents";
import { synthesizeSpeechBuffer, transcribeAudio } from "@/lib/integrations/elevenlabs";
import {
  getApproval,
  getServerSetting,
  isUltronPaused,
  listTasks,
  logAction,
  setServerSetting,
  updateApproval,
} from "@/lib/integrations/memory";
import { saveNote } from "@/lib/integrations/notes";
import {
  answerCallbackQuery,
  downloadTelegramFile,
  sendTelegramApproval,
  sendTelegramChatAction,
  sendTelegramMessage,
  sendTelegramVoice,
} from "@/lib/integrations/telegram";
import { safeEqual } from "@/lib/security";
import { runRegisteredTool } from "@/lib/tools/registry";

interface TelegramUpdate {
  message?: {
    chat?: { id?: number | string };
    text?: string;
    caption?: string;
    voice?: { file_id: string };
    audio?: { file_id: string };
    document?: { file_id: string; file_name?: string; mime_type?: string };
    photo?: { file_id: string }[];
  };
  callback_query?: {
    id: string;
    message?: { chat?: { id?: number | string } };
    data?: string;
  };
}

export async function POST(req: Request) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const providedSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!expectedSecret || !safeEqual(providedSecret, expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized Telegram webhook" }, { status: 401 });
  }

  const allowedChatId = process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
  const update = (await req.json().catch(() => ({}))) as TelegramUpdate;

  // Handle inline keyboard approval callbacks
  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = String(cb.message?.chat?.id ?? "");
    if (!allowedChatId || chatId !== allowedChatId) {
      return NextResponse.json({ ok: true });
    }

    const [action, id] = String(cb.data || "").split(":");
    const approval = id ? await getApproval(id) : null;
    if (!approval || approval.status !== "pending") {
      await answerCallbackQuery(cb.id, "Already decided or expired.");
      return NextResponse.json({ ok: true });
    }

    if (action === "cancel") {
      await updateApproval(approval.id, { status: "cancelled", decidedAt: new Date().toISOString() });
      await logAction(approval.tool, approval.payload, "Cancelled via Telegram", false);
      await answerCallbackQuery(cb.id, "Cancelled");
      await sendTelegramMessage(`❌ Cancelled: ${approval.title}`, { chatId });
      return NextResponse.json({ ok: true });
    }

    if (action === "approve") {
      if (await isUltronPaused()) {
        await answerCallbackQuery(cb.id, "Ultron is paused.");
        return NextResponse.json({ ok: true });
      }
      const exec = await runRegisteredTool(approval.tool, approval.payload, { allowApprovalBypass: true });
      await updateApproval(approval.id, { status: "approved", decidedAt: new Date().toISOString() });
      await answerCallbackQuery(cb.id, exec.ok ? "Approved & executed" : "Execution failed");
      await sendTelegramMessage(
        exec.ok ? `✅ Approved: ${approval.title}` : `⚠️ Failed: ${exec.error || "Unknown error"}`,
        { chatId },
      );
      return NextResponse.json({ ok: true });
    }

    await answerCallbackQuery(cb.id, "Unknown action");
    return NextResponse.json({ ok: true });
  }

  const msg = update.message;
  const chatId = String(msg?.chat?.id ?? "");
  // Silently ignore any other account/chat ID
  if (!msg || !allowedChatId || chatId !== allowedChatId) {
    return NextResponse.json({ ok: true });
  }

  await sendTelegramChatAction(chatId, "typing");

  // Handle photo/PDF document with caption -> Documents module
  if (msg.document || (msg.photo && msg.photo.length > 0)) {
    const fileId = msg.document?.file_id || msg.photo?.[msg.photo.length - 1]?.file_id;
    if (fileId) {
      const downloaded = await downloadTelegramFile(fileId);
      if (downloaded) {
        const mime = msg.document?.mime_type || (msg.photo ? "image/jpeg" : "application/pdf");
        const name = msg.document?.file_name || `telegram-${Date.now()}.${mime.includes("pdf") ? "pdf" : "jpg"}`;
        const doc = await uploadDocument({ name, mime, buffer: downloaded.buffer });
        const question = msg.caption?.trim() || "Summarise this document in 4 crisp bullets.";
        const ans = await askDocument(doc.id, question);
        await sendTelegramMessage(`📄 ${doc.name}\n\n${ans.answer}`, { chatId });
        return NextResponse.json({ ok: true });
      }
    }
  }

  // Handle voice message (OGG/Opus) -> ElevenLabs STT -> chat loop
  let inputText = msg.text?.trim() || msg.caption?.trim() || "";
  let wasVoice = false;

  if (!inputText && (msg.voice?.file_id || msg.audio?.file_id)) {
    wasVoice = true;
    const dl = await downloadTelegramFile((msg.voice?.file_id || msg.audio?.file_id)!);
    if (!dl) {
      await sendTelegramMessage("Could not download voice message.", { chatId });
      return NextResponse.json({ ok: true });
    }
    const stt = await transcribeAudio(new Blob([new Uint8Array(dl.buffer)], { type: "audio/ogg" }), "voice.ogg");
    if ("error" in stt) {
      await sendTelegramMessage(`Voice transcription unavailable: ${stt.error}`, { chatId });
      return NextResponse.json({ ok: true });
    }
    inputText = stt.text;
  }

  if (!inputText) return NextResponse.json({ ok: true });

  // Shortcut commands
  if (inputText.startsWith("/note ")) {
    const body = inputText.slice(6).trim();
    const note = await saveNote({ body, source: "telegram", enrichNow: true });
    await sendTelegramMessage(`📝 Saved: ${note.title}${note.tags.length ? ` · #${note.tags.join(" #")}` : ""}`, { chatId });
    return NextResponse.json({ ok: true });
  }

  if (inputText === "/tasks") {
    const tasks = (await listTasks()).filter((t) => !t.done).slice(0, 8);
    const out = tasks.length
      ? tasks.map((t, i) => `${i + 1}. ${t.title}${t.priority === 1 ? " 🔥" : ""}`).join("\n")
      : "No open tasks!";
    await sendTelegramMessage(`✅ Open tasks:\n${out}`, { chatId });
    return NextResponse.json({ ok: true });
  }

  if (inputText === "/briefing") {
    const b = await generateMorningBriefing({ saveAsNote: false, sendNotification: false });
    await sendTelegramMessage(`☀️ Briefing:\n\n${b.text}`, { chatId });
    return NextResponse.json({ ok: true });
  }

  if (inputText === "/pause") {
    const cur = await isUltronPaused();
    await setServerSetting("paused", !cur);
    await sendTelegramMessage(!cur ? "⏸️ Ultron paused. All tools are off." : "▶️ Ultron resumed.", { chatId });
    return NextResponse.json({ ok: true });
  }

  const res = await runUltronChat({
    message: inputText,
    longTermMemory: true,
    ctx: { email: process.env.ALLOWED_EMAIL?.trim() },
  });

  if (res.error) {
    await sendTelegramMessage(`⚠️ ${res.error.message}`, { chatId });
    return NextResponse.json({ ok: true });
  }

  await sendTelegramMessage(res.reply, { chatId });

  for (const app of res.approvals) {
    await sendTelegramApproval(app, chatId);
  }

  if (wasVoice && (await getServerSetting("telegramVoiceReplies", true)) && res.reply.length <= 600) {
    const mp3 = await synthesizeSpeechBuffer(res.reply);
    if (mp3) await sendTelegramVoice(mp3, chatId);
  }

  return NextResponse.json({ ok: true });
}
