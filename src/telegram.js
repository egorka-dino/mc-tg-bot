import { getBotUsername, getChatMode, getMessageText } from "./addressing.js";
import { handleCommand } from "./commands.js";
import { createMinecraftAnswer } from "./model.js";
import { matchesSecret } from "./security.js";
import { loadHistory, saveHistory } from "./storage.js";

const FALLBACK = "Ой, у меня сейчас лаг, как на сервере с дождем. Попробуй написать еще раз через минутку!";

export async function handleTelegram(request, env, ctx) {
  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, {
      status: 405,
      headers: { Allow: "POST" },
    });
  }

  if (!matchesSecret(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), env.TELEGRAM_WEBHOOK_SECRET)) {
    return Response.json({ ok: false, error: "Invalid webhook secret" }, { status: 401 });
  }

  const update = await request.json().catch(() => null);
  if (!update) {
    return Response.json({ ok: false, error: "Invalid update" }, { status: 400 });
  }

  const message = update.message;
  const text = getMessageText(message);
  const mode = getChatMode(message, text, getBotUsername(env));
  if (!Number.isSafeInteger(message?.chat?.id) || !mode.shouldReply) {
    return Response.json({ ok: true, skipped: true });
  }

  ctx.waitUntil(replyToMessage(env, message, mode.promptText));
  return Response.json({ ok: true });
}

async function replyToMessage(env, message, text) {
  const chatId = message.chat.id;
  const send = (answer) => callTelegram(env, "sendMessage", {
    chat_id: chatId,
    text: answer,
    reply_parameters: {
      message_id: message.message_id,
      allow_sending_without_reply: true,
    },
  });

  try {
    const chatLimit = await env.REQUEST_LIMITER.limit({ key: `chat:${chatId}` });
    if (!chatLimit.success) return;

    if (Number.isSafeInteger(message.from?.id)) {
      const userLimit = await env.REQUEST_LIMITER.limit({ key: `user:${message.from.id}` });
      if (!userLimit.success) return;
    }

    const command = await handleCommand(env, message, text);
    if (command.handled) {
      await send(command.answer);
      return;
    }

    const typing = callTelegram(env, "sendChatAction", { chat_id: chatId, action: "typing" })
      .catch(() => console.warn("Telegram typing action failed"));
    try {
      const history = await loadHistory(env, chatId);
      const prompt = command.promptText ?? text;
      const answer = await createMinecraftAnswer(env, prompt, undefined, history);
      await send(answer);
      await saveHistory(env, chatId, [
        ...history,
        { role: "user", text: prompt },
        { role: "assistant", text: answer },
      ]);
    } finally {
      await typing;
    }
  } catch (error) {
    console.error("Telegram reply failed", error.name);
    await send(FALLBACK).catch(() => console.error("Telegram fallback failed"));
  }
}

async function callTelegram(env, method, payload) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is not configured");

  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify(payload),
  });

  if (!response.ok || !(await response.json()).ok) {
    throw new Error(`Telegram ${method} failed (${response.status})`);
  }
}
