import assert from "node:assert/strict";
import { test } from "node:test";
import { getChatMode, getMessageText } from "../src/addressing.js";
import { handleCommand, parseCommand } from "../src/commands.js";
import { reserveGroupReply } from "../src/groups.js";
import { sanitizeGroupText, sanitizeText } from "../src/text.js";

test("group messages require a mention, command, or reply to this bot", () => {
  const group = { chat: { type: "supergroup" } };
  const bot = "minecraft_bot";
  assert.equal(getChatMode(group, "Строим дом", bot).shouldReply, false);
  assert.equal(getChatMode(group, "/help@another_bot", bot).shouldReply, false);
  assert.equal(getChatMode(group, "@minecraft_bot_extra помоги", bot).shouldReply, false);
  assert.equal(getChatMode(group, "https://example.com/@minecraft_bot", bot).shouldReply, false);
  assert.equal(getChatMode(group, "@Minecraft_Bot, помоги", bot).shouldReply, true);
  assert.equal(getChatMode(group, "/help@Minecraft_Bot", bot).promptText, "/help");
  assert.equal(getChatMode(group, "/minecraft", bot).shouldReply, true);
  assert.equal(getChatMode({
    ...group,
    reply_to_message: { from: { is_bot: true, username: bot } },
  }, "Как?", bot).shouldReply, true);
  assert.equal(getMessageText({ caption: "а".repeat(2200) }).length, 2000);
});

test("cleans links, emails, and phone numbers", () => {
  assert.equal(sanitizeText("Дом https://example.com x@example.org +375 (29) 123-45-67"),
    "Дом [ссылка скрыта] [email скрыт] [номер скрыт]");
  assert.equal(sanitizeText("  дом    у озера  "), "дом у озера");
  assert.equal(sanitizeGroupText("Я учусь в школе № 123"), "[личные данные скрыты]");
  assert.equal(sanitizeGroupText("Ферма t.me/example"), "Ферма [ссылка скрыта]");
});

test("hourly quota resets at the hour and accounts for a user separately in each group", async () => {
  const values = new Map();
  const env = {
    TELEGRAM_GROUP_USER_REPLIES_PER_HOUR: "1",
    GROUP_NOTICE_LIMITER: { limit: async () => ({ success: true }) },
    BOT_KV: {
      get: async (name) => values.get(name)?.value,
      put: async (name, value, { metadata }) => values.set(name, { value, metadata }),
      list: async ({ prefix }) => ({
        keys: [...values].filter(([name]) => name.startsWith(prefix))
          .map(([name, { metadata }]) => ({ name, metadata })),
        list_complete: true,
      }),
    },
  };
  const check = (chatId, message_id, time) => reserveGroupReply(env, {
    chat: { id: chatId },
    from: { id: 123 },
    message_id,
  }, time);
  assert.equal(await check(-1, 1, 0), "reply");
  assert.equal(await check(-1, 1, 0), "skip");
  assert.equal(await check(-1, 2, 0), "warn");
  assert.equal(await check(-1, 3, 0), "skip");
  assert.equal(await check(-2, 2, 0), "reply");
  assert.equal(await check(-1, 4, 3_600_000), "reply");
});

test("commands preserve arguments and restrict admin actions", async () => {
  const env = { TELEGRAM_ADMIN_IDS: "37" };
  const message = { chat: { type: "private" }, from: { id: 37 } };
  assert.deepEqual(parseCommand("/WISH@Minecraft_Bot карта сайта"), { command: "/wish", args: "карта сайта" });
  assert.match((await handleCommand(env, message, "/myid")).answer, /37/);
  assert.match((await handleCommand(env, message, "/wish")).answer, /Напиши пожелание/);
  assert.match((await handleCommand(env, message, "/help")).answer, /Minecraft/);
  assert.equal((await handleCommand(env, message, "/mc как построить дом?")).promptText, "как построить дом?");
  const nonAdmin = { ...message, from: { id: 38 } };
  assert.match((await handleCommand(env, nonAdmin, "/wishes")).answer, /только администратору/);
  const group = { ...message, chat: { type: "group" } };
  assert.match((await handleCommand(env, group, "/clear_wishes")).answer, /в личном чате/);
});
