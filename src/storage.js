import { MAX_WISH_LENGTH, sanitizeGroupText, sanitizeText } from "./text.js";

const HISTORY_TTL = 14 * 24 * 60 * 60;
const MAX_HISTORY_MESSAGES = 12;
const WISH_PREFIX = "wish:";
const WISH_CLEAR_PAGE_SIZE = 100;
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

const DRAFT_PREFIX = "wish:draft:";

export async function saveWish(env, { title, summary, project }) {
  const now = Date.now();
  // Stable numbers also sort in reverse chronological order when KV lists keys.
  const reverseTime = String(9_999_999_999_999 - now).padStart(13, "0");
  const random = crypto.getRandomValues(new Uint32Array(1))[0];
  const id = reverseTime + String(random).padStart(10, "0");
  await updateWish(env, id, { title, summary, project, status: "pending", createdAt: new Date(now).toISOString() });
  return id;
}

export function getWish(env, id) {
  return env.BOT_KV.get(DRAFT_PREFIX + id, "json");
}

export function updateWish(env, id, wish) {
  return env.BOT_KV.put(DRAFT_PREFIX + id, JSON.stringify(wish), { metadata: { status: wish.status } });
}

export async function loadPendingWishes(env) {
  const drafts = [];
  let cursor;
  do {
    const page = await env.BOT_KV.list({ prefix: DRAFT_PREFIX, cursor, limit: 100 });
    const pending = page.keys.filter(({ metadata }) => metadata?.status === "pending");
    const results = await Promise.all(pending.map(async ({ name }) => {
      const id = name.slice(DRAFT_PREFIX.length);
      const wish = await getWish(env, id);
      return wish?.status === "pending" ? { ...wish, id } : null;
    }));
    drafts.push(...results.filter(Boolean));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && drafts.length < MAX_LISTED_WISHES);
  return drafts.slice(0, MAX_LISTED_WISHES);
}

export async function loadWishes(env, limit = MAX_LISTED_WISHES) {
  const pages = await Promise.all([WISH_PREFIX, DRAFT_PREFIX].map((prefix) => env.BOT_KV.list({ prefix, limit })));
  const keys = new Set(pages.flatMap((page) => page.keys.map(({ name }) => name)));
  const wishes = await Promise.all([...keys].map((name) => env.BOT_KV.get(name, "json")));
  return wishes
    .map((wish) => ({
      text: sanitizeGroupText(wish?.summary ?? wish?.text, undefined, MAX_WISH_LENGTH),
      createdAt: wish?.createdAt || "",
    }))
    .filter((wish) => wish.text)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, limit);
}

export async function clearWishes(env) {
  try {
    let cursor;
    do {
      const page = await env.BOT_KV.list({ prefix: WISH_PREFIX, cursor, limit: WISH_CLEAR_PAGE_SIZE });
      await Promise.all(page.keys.map(({ name }) => env.BOT_KV.delete(name)));
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return true;
  } catch {
    console.warn("KV wish clear failed");
    return false;
  }
}
