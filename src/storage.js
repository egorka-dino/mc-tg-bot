import { MAX_WISH_LENGTH, sanitizeGroupText, sanitizeText } from "./text.js";

const HISTORY_TTL = 14 * 24 * 60 * 60;
const MAX_HISTORY_MESSAGES = 12;
const WISH_PREFIX = "wish:";
const MAX_STORED_WISHES = 100;
export const MAX_LISTED_WISHES = 20;

function normalizeHistory(value, group) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry) => entry?.role === "assistant" || (!group && entry?.role === "user"))
    .map(({ role, text }) => ({ role, text: group ? sanitizeGroupText(text, undefined, 1200) : sanitizeText(text, 1200) }))
    .filter((entry) => entry.text)
    .slice(-MAX_HISTORY_MESSAGES);
}

export async function loadHistory(env, chatId, group = false) {
  try {
    const key = group ? `group-conversation:${chatId}` : `conversation:${chatId}`;
    return normalizeHistory(await env.BOT_KV.get(key, "json"), group);
  } catch {
    console.warn("KV history read failed");
    return [];
  }
}

export async function saveHistory(env, chatId, history, group = false) {
  try {
    const key = group ? `group-conversation:${chatId}` : `conversation:${chatId}`;
    await env.BOT_KV.put(key, JSON.stringify(normalizeHistory(history, group)), {
      expirationTtl: HISTORY_TTL,
    });
  } catch {
    console.warn("KV history write failed");
  }
}

export async function saveWish(env, message, text) {
  const now = Date.now();
  // KV lists keys lexicographically. Reverse timestamps put the newest wishes first.
  const reverseTime = String(9_999_999_999_999 - now).padStart(13, "0");
  const key = `${WISH_PREFIX}${reverseTime}:${crypto.randomUUID()}`;

  try {
    await env.BOT_KV.put(key, JSON.stringify({
      text,
      createdAt: new Date(now).toISOString(),
      fromId: message.from?.id || null,
      chatType: message.chat?.type || "",
    }));
  } catch {
    console.warn("KV wish write failed");
    return false;
  }

  try {
    const { keys } = await env.BOT_KV.list({ prefix: WISH_PREFIX });
    const names = new Set([key, ...keys.map((entry) => entry.name)]);
    await Promise.all([...names].sort().slice(MAX_STORED_WISHES).map((name) => env.BOT_KV.delete(name)));
  } catch {
    console.warn("KV wish pruning failed");
  }

  return true;
}

export async function loadWishes(env, limit = MAX_LISTED_WISHES) {
  const { keys } = await env.BOT_KV.list({ prefix: WISH_PREFIX, limit });
  const wishes = await Promise.all(keys.map(({ name }) => env.BOT_KV.get(name, "json")));
  return wishes
    .map((wish) => ({
      text: sanitizeText(wish?.text, MAX_WISH_LENGTH),
      createdAt: wish?.createdAt || "",
      fromId: wish?.fromId || null,
      chatType: wish?.chatType || "",
    }))
    .filter((wish) => wish.text);
}

export async function clearWishes(env) {
  try {
    let cursor;
    do {
      const page = await env.BOT_KV.list({ prefix: WISH_PREFIX, cursor, limit: MAX_STORED_WISHES });
      await Promise.all(page.keys.map(({ name }) => env.BOT_KV.delete(name)));
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return true;
  } catch {
    console.warn("KV wish clear failed");
    return false;
  }
}
