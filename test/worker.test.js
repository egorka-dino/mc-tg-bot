import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";

test("Worker acknowledges a Telegram update and replies using mocked DeepSeek", { timeout: 10000 }, async (t) => {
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
    },
    kvNamespaces: ["BOT_KV"],
    ratelimits: { REQUEST_LIMITER: { namespace_id: "208613", simple: { limit: 6, period: 60 } } },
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

  const update = (text, secret = "fake-webhook") => worker.dispatchFetch("http://worker/telegram", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": secret, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: { message_id: 7, chat: { id: 123, type: "private" }, from: { id: 37 }, text },
    }),
  });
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

async function waitFor(check) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("Worker background task did not finish");
}
