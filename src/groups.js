import { getBotUsername, isGroup } from "./addressing.js";

const HOUR = 3600;
const GROUP_PREFIX = "telegram-group:";
const MAX_GROUPS = 40;
export const GROUP_LIMIT_NOTICE = "Я устал, попробуй чуть позже!";

export function groupHelp(env) {
  return `Привет! Я помогу с Minecraft. Напиши @${getBotUsername(env)} и свой вопрос или ответь на моё сообщение. Можно и так: /mc как построить дом?`;
}

function hourlyLimit(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 360 ? parsed : fallback;
}

// Each admitted update has its own KV key to avoid rewriting a hot counter.
export async function reserveGroupReply(env, message, now = Date.now()) {
  const groupLimit = hourlyLimit(env.TELEGRAM_GROUP_REPLIES_PER_HOUR, 24);
  const userLimit = hourlyLimit(env.TELEGRAM_GROUP_USER_REPLIES_PER_HOUR, 6);
  const hour = Math.floor(now / (HOUR * 1000));
  const root = `telegram-quota:${hour}:${message.chat.id}:`;
  const prefix = root + "reply:";
  const key = prefix + message.message_id;
  const userId = message.from.id;
  const options = { expirationTtl: HOUR * 2 };
  const keys = [];
  let cursor;
  do {
    const page = await env.BOT_KV.list({ prefix, cursor, limit: groupLimit - keys.length });
    keys.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && keys.length < groupLimit);

  if (keys.some((entry) => entry.name === key)) return "skip";

  const groupFull = keys.length >= groupLimit;
  if (groupFull || keys.filter((entry) => entry.metadata?.userId === userId).length >= userLimit) {
    const warning = root + (groupFull ? "warn:group" : `warn:user:${userId}`);
    return await claimNotice(env, warning, options) ? "warn" : "skip";
  }

  await env.BOT_KV.put(key, "1", { ...options, metadata: { userId } });
  return "reply";
}

function isMember(member) {
  return ["member", "administrator", "creator"].includes(member?.status) ||
    (member?.status === "restricted" && member.is_member === true);
}

export function membershipChange(update) {
  const event = update.my_chat_member;
  if (!isGroup(event?.chat) || !Number.isSafeInteger(event.chat.id) ||
      !Number.isSafeInteger(update.update_id)) return null;

  const wasMember = isMember(event.old_chat_member);
  const member = isMember(event.new_chat_member);
  return wasMember === member ? null : { chat: event.chat, joined: member, id: update.update_id };
}

export async function applyMembershipChange(env, { chat, joined, id }) {
  if (!await claimNotice(env, `telegram-membership:${id}`, { expirationTtl: 2 * 24 * HOUR })) return false;
  if (!joined) await env.BOT_KV.delete(GROUP_PREFIX + chat.id);
  return joined;
}

async function claimNotice(env, key, options) {
  if (!(await env.GROUP_NOTICE_LIMITER.limit({ key })).success || await env.BOT_KV.get(key)) return false;
  await env.BOT_KV.put(key, "1", options);
  return true;
}

export async function rememberGroup(env, chat, replied = false) {
  const key = GROUP_PREFIX + chat.id;
  const { metadata: previous } = await env.BOT_KV.getWithMetadata(key);
  const now = Date.now();
  // KV permits only one write per second to a key.
  if (previous && now - previous.updatedAt < 1000) return;
  await env.BOT_KV.put(key, "1", { metadata: {
    id: chat.id,
    title: String(chat.title || "").replace(/\s+/g, " ").trim().slice(0, 40),
    lastReply: replied ? now : previous?.lastReply ?? null,
    updatedAt: now,
  } });
  if (!previous) {
    const groups = await listGroups(env);
    const others = groups.filter(({ id }) => id !== chat.id);
    await Promise.all(others.slice(MAX_GROUPS - 1).map(({ id }) => env.BOT_KV.delete(GROUP_PREFIX + id)));
  }
}

export async function listGroups(env) {
  const groups = [];
  let cursor;
  do {
    const page = await env.BOT_KV.list({ prefix: GROUP_PREFIX, cursor });
    groups.push(...page.keys.map(({ metadata }) => metadata).filter(Boolean));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return groups.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function groupListText(env) {
  const groups = (await listGroups(env)).slice(0, MAX_GROUPS);
  if (!groups.length) return "В списке пока нет групп.";
  return groups.map(({ id, title, lastReply }) => {
    const date = lastReply ? new Date(lastReply).toISOString().slice(0, 16) + "Z" : "ответов пока нет";
    return `${id} · ${title || "Без названия"} · ${date}`;
  }).join("\n");
}
