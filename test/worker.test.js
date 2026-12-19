import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";

function makeWorker(t, options = {}) {
  const modelCalls = [];
  const sent = [];
  const worker = new Miniflare(convertV4MiniflareOptions({
    modulesRoot: fileURLToPath(new URL("../src/", import.meta.url)),
    modules: ["index.js", ...readdirSync(new URL("../src/", import.meta.url))
      .filter((name) => name.endsWith(".js") && name !== "index.js")]
      .map((name) => ({ type: "ESModule", path: fileURLToPath(new URL("../src/" + name, import.meta.url)) })),
    compatibilityDate: "2026-12-19",
    compatibilityFlags: ["nodejs_compat"],
    bindings: {
      DEEPSEEK_API_KEY: "fake-key",
      TELEGRAM_BOT_TOKEN: "fake-token",
      TELEGRAM_WEBHOOK_SECRET: "fake-webhook",
      MCP_BEARER_TOKEN: "fake-mcp",
      TELEGRAM_ADMIN_IDS: "37",
      ...options.bindings,
    },
    kvNamespaces: ["BOT_KV"],
    ratelimits: {
      REQUEST_LIMITER: { namespace_id: "208613", simple: { limit: options.minuteLimit ?? 6, period: 60 } },
      GROUP_NOTICE_LIMITER: { namespace_id: "208614", simple: { limit: 1, period: 60 } },
    },
    outboundService: async (request) => {
      const url = new URL(request.url);
      const body = await request.json();
      if (url.href === "https://api.deepseek.com/chat/completions") {
        modelCalls.push(body);
        if (body.messages.at(-1).content === "Сбой модели") {
          return new Response(null, { status: 503 });
        }
        return Response.json({ choices: [{ message: { content: "Построй дом из дуба." } }] });
      }
      if (url.origin === "https://api.telegram.org") {
        if (url.pathname === "/botfake-token/sendMessage") sent.push(body);
        return Response.json({ ok: true });
      }
      return new Response(null, { status: 500 });
    },
  }));
  t.after(() => worker.dispose());
  const post = (body, secret = "fake-webhook") => worker.dispatchFetch("http://worker/telegram", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": secret, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { worker, post, modelCalls, sent };
}

test("Worker acknowledges a Telegram update and replies using mocked DeepSeek", { timeout: 10000 }, async (t) => {
  const { worker, post, modelCalls, sent } = makeWorker(t);
  const update = (text, secret) => post({
    message: { message_id: 7, chat: { id: 123, type: "private" }, from: { id: 37 }, text },
  }, secret);
  const callMcp = (name, args = {}) => worker.dispatchFetch("http://worker/mcp", {
    method: "POST",
    headers: { Authorization: "Bearer fake-mcp", "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });

  assert.equal((await worker.dispatchFetch("http://worker/")).status, 200);
  assert.equal((await update("Как построить дом?", "wrong")).status, 401);
  assert.deepEqual(await (await update("Как построить дом? https://example.com")).json(), { ok: true });

  const kv = await worker.getKVNamespace("BOT_KV");
  await waitFor(async () => (await kv.get("conversation:123")) !== null);
  assert.equal(modelCalls[0].model, "deepseek-flash");
  assert.match(modelCalls[0].messages.at(-1).content, /\[ссылка скрыта\]/);
  assert.equal(sent[0].text, "Построй дом из дуба.");
  assert.equal(sent[0].reply_parameters.message_id, 7);

  assert.equal((await worker.dispatchFetch("http://worker/mcp")).status, 401);
  const draft = await (await callMcp("draft_minecraft_reply", { text: "Из чего строить?" })).json();
  assert.equal(draft.result.structuredContent.answer, "Построй дом из дуба.");
  assert.equal(sent.length, 1);

  await update("/wish хочу карту https://example.com");
  await waitFor(() => sent.length === 2);
  const list = await (await callMcp("list_website_wishes")).json();
  assert.equal(list.result.structuredContent.wishes[0].text, "хочу карту [ссылка скрыта]");

  await update("/clear_wishes");
  await waitFor(() => sent.length === 3);
  const cleared = await (await callMcp("list_website_wishes")).json();
  assert.equal(cleared.result.structuredContent.count, 0);

  await update("Сбой модели");
  await waitFor(() => sent.length === 4);
  assert.match(sent[3].text, /Попробуй написать еще раз/);
});

test("group webhook filters updates, protects shared context and applies both hourly quotas", { timeout: 10000 }, async (t) => {
  const { worker, post, modelCalls, sent } = makeWorker(t, {
    minuteLimit: 30,
    bindings: {
      TELEGRAM_BOT_USERNAME: "minecraft_bot",
      TELEGRAM_GROUP_REPLIES_PER_HOUR: "3",
      TELEGRAM_GROUP_USER_REPLIES_PER_HOUR: "2",
    },
  });
  const chat = { id: -200, type: "supergroup", title: "Строители" };
  const from = { id: 38, first_name: "Анна", last_name: "Иванова", username: "nickname" };
  const bot = { id: 9, is_bot: true, username: "minecraft_bot" };
  let messageId = 0;
  const message = (fields) => post({ message: { message_id: ++messageId, from, chat, ...fields } });
  const member = (update_id, oldStatus, newStatus, eventChat = chat) => post({
    update_id,
    my_chat_member: {
      chat: eventChat,
      old_chat_member: { user: bot, status: oldStatus },
      new_chat_member: { user: bot, status: newStatus },
    },
  });
  const skip = async (result) => assert.deepEqual(await (await result).json(), { ok: true, skipped: true });

  await skip(message({ text: "Строим дом" }));
  await skip(message({ chat: { ...chat, type: "group" }, text: "Строим дом" }));
  await skip(message({ text: "/help@another_bot" }));
  await skip(message({ text: "@minecraft_bot помоги", from: { ...from, is_bot: true } }));
  await skip(message({ text: "@minecraft_bot помоги", from: bot }));
  await skip(message({ caption: "@minecraft_bot помоги", forward_origin: { type: "hidden_user" } }));
  await skip(message({ new_chat_members: [bot] }));
  await skip(message({ text: "/groups@minecraft_bot", from: { id: 37 } }));
  await skip(member(1, "left", "administrator", { ...chat, type: "channel" }));
  assert.equal(modelCalls.length, 0);
  assert.equal(sent.length, 0);

  await Promise.all([member(2, "left", "member"), member(2, "left", "member")]);
  await waitFor(() => sent.length === 1);
  assert.match(sent[0].text, /@minecraft_bot/);
  assert.equal(sent[0].reply_parameters, undefined);
  await skip(member(3, "member", "administrator"));

  await message({ text: "/help@minecraft_bot" });
  await waitFor(() => sent.length === 2);
  assert.match(sent[1].text, /@minecraft_bot/);
  await message({ caption: "@minecraft_bot, Анна Иванова (@nickname), как построить ферму? https://example.com" });
  const kv = await worker.getKVNamespace("BOT_KV");
  await waitFor(async () => await kv.get(`group-conversation:${chat.id}`));
  assert.equal(modelCalls.length, 1);
  assert.doesNotMatch(JSON.stringify(modelCalls[0]), /Анна|Иванова|nickname|example\.com/);
  assert.match(modelCalls[0].messages.at(-1).content, /как построить ферму/);
  assert.equal(sent.length, 3);

  await message({ text: "/mc ещё один вопрос" });
  await waitFor(() => sent.length === 4);
  assert.match(sent[3].text, /Я устал/);
  await message({ text: "/mc ещё один вопрос" });
  await message({ text: "А из какого дерева?", from: { id: 39 }, reply_to_message: { from: bot } });
  await waitFor(() => modelCalls.length === 2 && sent.length === 5);
  assert.deepEqual(modelCalls[1].messages.slice(1).map(({ content }) => content),
    ["Построй дом из дуба.", "А из какого дерева?"]);

  await message({ text: "/mc ещё один вопрос", from: { id: 40 } });
  await waitFor(() => sent.length === 6);
  assert.match(sent[5].text, /Я устал/);
  await message({ text: "/mc ещё один вопрос", from: { id: 41 } });
  await message({ text: "/groups", chat: { id: 38, type: "private" } });
  await waitFor(() => sent.length === 7);
  assert.match(sent[6].text, /только администратору/);
  await message({ text: "/groups", from: { id: 37 }, chat: { id: 37, type: "private" } });
  await waitFor(() => sent.length === 8);
  assert.match(sent[7].text, /-200 · Строители · \d{4}-\d{2}-\d{2}T/);
  assert.equal(modelCalls.length, 2);

  await member(4, "administrator", "left");
  await waitFor(async () => !(await kv.get("telegram-group:-200")));
  await message({ text: "/groups", from: { id: 37 }, chat: { id: 37, type: "private" } });
  await waitFor(() => sent.length === 9);
  assert.match(sent[8].text, /пока нет групп/);
});

async function waitFor(check) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("Worker background task did not finish");
}
