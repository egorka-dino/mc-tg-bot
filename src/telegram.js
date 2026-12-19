import { getBotUsername, getChatMode, getMessageText, isGroup } from "./addressing.js";
import { handleCommand, parseCommand } from "./commands.js";
import {
  applyMembershipChange, GROUP_LIMIT_NOTICE, groupHelp, membershipChange, rememberGroup, reserveGroupReply,
} from "./groups.js";
import { createMinecraftAnswer } from "./model.js";
import { matchesSecret } from "./security.js";
import { loadHistory, saveHistory } from "./storage.js";
import { sanitizeGroupText } from "./text.js";
import { collectWish, WISH_SAVED } from "./wishes.js";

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

  const membership = membershipChange(update);
  if (membership) {
    ctx.waitUntil(handleMembership(env, membership));
    return Response.json({ ok: true });
  }

  const message = update.message;
  const text = getMessageText(message);
  const mode = getChatMode(message, text, getBotUsername(env));
  const group = isGroup(message?.chat);
  if (!Number.isSafeInteger(message?.chat?.id) || !mode.shouldReply ||
      ignoreMessage(env, message) ||
      (group && (!Number.isSafeInteger(message.from?.id) || !Number.isSafeInteger(message.message_id) ||
        parseCommand(mode.promptText)?.command === "/groups"))) {
    return Response.json({ ok: true, skipped: true });
  }

  ctx.waitUntil(replyToMessage(env, message, mode.promptText, group));
  return Response.json({ ok: true });
}

function ignoreMessage(env, message) {
  const botId = Number(env.TELEGRAM_BOT_TOKEN?.split(":", 1)[0]);
  return message.from?.is_bot || message.from?.id === botId ||
    message.forward_origin || message.forward_date || message.is_automatic_forward ||
    message.new_chat_members || message.left_chat_member || message.pinned_message;
}

async function handleMembership(env, membership) {
  try {
    if (await applyMembershipChange(env, membership)) {
      let replied = false;
      try {
        await callTelegram(env, "sendMessage", { chat_id: membership.chat.id, text: groupHelp(env) });
        replied = true;
      } finally {
        await rememberGroup(env, membership.chat, replied);
      }
    }
  } catch {
    console.warn("Telegram membership handling failed");
  }
}

async function replyToMessage(env, message, text, group) {
  const chatId = message.chat.id;
  const send = async (answer, recordGroupReply = true) => {
    await callTelegram(env, "sendMessage", {
      chat_id: chatId,
      text: answer,
      reply_parameters: {
        message_id: message.message_id,
        allow_sending_without_reply: true,
      },
    });
    if (group && recordGroupReply) {
      await rememberGroup(env, message.chat, true).catch(() => console.warn("Group registry write failed"));
    }
  };

  try {
    const chatLimit = await env.REQUEST_LIMITER.limit({ key: `chat:${chatId}` });
    if (!chatLimit.success) return;

    if (Number.isSafeInteger(message.from?.id)) {
      const key = group ? `group-user:${chatId}:${message.from.id}` : `user:${message.from.id}`;
      const userLimit = await env.REQUEST_LIMITER.limit({ key });
      if (!userLimit.success) return;
    }

    if (group) {
      const result = await reserveGroupReply(env, message).catch(() => {
        console.warn("Group quota reservation failed");
        return "skip";
      });
      if (result === "warn") {
        await send(GROUP_LIMIT_NOTICE).catch(() => console.warn("Group quota notice failed"));
      }
      if (result !== "reply") return;
    }

    const command = await handleCommand(env, message, text);
    if (command.handled) {
      if (command.answer) await send(command.answer);
      return;
    }

    const typing = callTelegram(env, "sendChatAction", { chat_id: chatId, action: "typing" })
      .catch(() => console.warn("Telegram typing action failed"));
    try {
      const history = await loadHistory(env, chatId, group);
      const prompt = command.promptText ?? text;
      const safePrompt = group ? sanitizeGroupText(prompt, message.from) : prompt;
      const modelAnswer = await createMinecraftAnswer(env, safePrompt, undefined, history, { group });
      const answer = group ? sanitizeGroupText(modelAnswer, message.from, 3900) : modelAnswer;
      await send(answer);
      const context = history.findLast(({ role }) => role === "user")?.text;
      await Promise.all([
        saveHistory(env, chatId, [
          ...history,
          ...(!group ? [{ role: "user", text: prompt }] : []),
          { role: "assistant", text: answer },
        ], group),
        (async () => {
          try {
            if (await collectWish(env, safePrompt, message.from, { context })) await send(WISH_SAVED, false);
          } catch {
            console.warn("Automatic wish collection or confirmation failed");
          }
        })(),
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
