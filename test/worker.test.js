import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { INDEX_FILE, renderSearchIndex } from "../scripts/kb-build.js";

test("MC World answers retrieve matching text and handle an empty search", { timeout: 10000 }, async (t) => {
  const cases = [
    ["Как установить MC World Launcher на Windows?", "launcher/install.md", "Скачай установщик для Windows."],
    ["Как войти на сервер в лаунчере?", "launcher/play.md", "Лаунчер разбудит сервер перед входом."],
    ["Как скачать шейдеры в лаунчере?", "launcher/mods.md", "Для шейдеров лаунчер добавит Iris."],
    ["Как сделать пластинку в Мастерской?", "site/workshop.md", "В Мастерской для пластинки скачай и ресурспак, и датапак."],
    ["Как снять плащ в гардеробе?", "site/profile.md", "Чтобы снять плащ, в гардеробе выбери «Без плаща»."],
    ["Как играть в браузере на сайте MC World?", "site/browser-play.md", "Открой игру в браузере. Сохрани мир через Save and Quit to Title."],
    ["Лаунчер пишет: не нашли Java", "launcher/troubleshooting.md", "Если не нашли Java, в настройках выбери «Автоматически»."],
    ["Где таймер в лаунчере?", "launcher/timer.md", "Таймер показывает длительность игры."],
  ];
  const knowledge = Object.fromEntries(cases.map(([, path, excerpt]) => [
    path, `---\nverified: 2026-12-19\nsource: egorka-dino/example@1234567\n---\n# Подсказка\n\n${excerpt}\n`,
  ]));
  const { post, sent, modelCalls } = makeWorker(t, {
    minuteLimit: 30,
    knowledge,
    agent({ messages }) {
      return messages.at(-1).content === cases[0][0] ? null : {};
    },
    answer({ messages }) {
      const expected = cases.find(([question]) => question === messages.at(-1).content)?.[2];
      if (!expected) return "Я не знаю ответа. Можно оставить пожелание через /wish.";
      return messages[0].content.includes(expected) ? expected : "Материал не найден.";
    },
  });
  for (const [index, [question, , expected]] of cases.entries()) {
    await post({ message: { message_id: index + 1, chat: { id: 700 + index, type: "private" }, from: { id: 38 }, text: question } });
    await waitFor(() => sent.length === index + 1);
    assert.equal(sent[index].text, expected);
    assert.doesNotMatch(modelCalls.filter((call) => !call.tools)[index].messages[0].content, /verified:|source:|egorka-dino/);
  }
  await post({ message: { message_id: 9, chat: { id: 709, type: "private" }, from: { id: 38 }, text: "Есть ли печать чеков в лаунчере?" } });
  await waitFor(() => sent.length === cases.length + 1);
  assert.match(sent.at(-1).text, /не знаю.*\/wish/);
  assert.equal(modelCalls.filter((call) => !call.tools).length, cases.length + 1);
  assert.match(modelCalls.at(-1).messages[0].content, /Подходящих фрагментов нет/);
});

test("Telegram uses the model's search query and lets it answer without sources", { timeout: 10000 }, async (t) => {
  const cases = [
    ["Привет, у меня лаунчер не обновляется сам, а приходится скачивать его постоянно. Нет кнопки обновиться, есть кнопка скачать. Почему так может быть?", "обновление папка кнопка скачать", /не может обновиться в своей папке/],
    ["А расскажи, что нового вышло в последней версии лаунчера?", "изменения последняя версия лаунчера", /окно «Что нового»/],
    ["Расскажи, как установить лаунчер на Mас.", "установка mac файл dmg", /перетащи в Программы/],
    ["Расскажи, как войти в лаунчер через MCWorld.", "авторизация аккаунт MC World", /закончи вход в браузере/],
    ["А после этого где её открыть?", "папка установки mac dmg", /перетащи в Программы/],
    ["Можно ли в лаунчере печатать визитки?", "печать визиток принтер", /Ничего не найдено/],
    ["Какая завтра будет погода?", "", /Говори только на безопасные темы Minecraft/],
  ];
  const { post, worker, sent, modelCalls } = makeWorker(t, {
    minuteLimit: 30,
    knowledge: {
      "launcher/updates.md": "# Обновление лаунчера\n\nЕсли лаунчер не может обновиться в своей папке, нажми «Скачать».\n\nГде посмотреть изменения: открой окно «Что нового».",
      "launcher/mac.md": "# Установка на macOS\n\nОткрой файл DMG и перетащи в Программы.",
      "launcher/account.md": "# Авторизация через аккаунт MC World\n\nНажми «Войти через MC World» и закончи вход в браузере.",
    },
    agent({ messages, tool_choice }) {
      const question = messages.findLast(({ role }) => role === "user").content;
      const [, query, passage] = cases.find(([text]) => text === question);
      const results = messages.filter(({ role }) => role === "tool");
      if (!query) return { content: "Давай поговорим о погоде в Minecraft." };
      if (question === cases[4][0]) {
        assert.ok(messages.some(({ role, content }) => role === "user" && content === cases[3][0]));
        if (!results.length) return { tool_calls: [toolCall("retry-empty", "search_knowledge_base", { query: "марсианский экскаватор" })] };
        if (results.length === 1) assert.match(results[0].content, /Ничего не найдено/);
      }
      if (!results.length || question === cases[4][0] && results.length === 1) {
        assert.equal(tool_choice, "auto");
        return { tool_calls: [toolCall("search", "search_knowledge_base", { query, question, project: "launcher" })] };
      }
      assert.match(results.at(-1).content, passage);
      return { content: [cases[1][0], cases[5][0]].includes(question) ?
        "Я не нашёл этого в справке. Предложи идею через /wish." : "Ответ модели." };
    },
  });
  const kv = await worker.getKVNamespace("BOT_KV");
  for (const [i, [text]] of cases.entries()) {
    await post({ message: { message_id: i + 1, chat: { id: 700, type: "private" }, from: { id: 38 }, text } });
    await waitFor(async () => (await kv.get("conversation:700", "json"))?.at(-2)?.text === text);
  }
  assert.equal(modelCalls.length, cases.length * 2);
  assert.ok(modelCalls.every((call) => call.tools.length === 6 && call.thinking.type === "disabled"));
  assert.match(modelCalls[0].messages[0].content, /Оглавление справки.*Установка на macOS/s);
  assert.match(sent[1].text, /не нашёл.*\/wish/);
  assert.match(sent[5].text, /не нашёл.*\/wish/);
  assert.ok(!modelCalls.at(-1).messages.some(({ role }) => role === "tool"));
});

test("the agent runs at most three tool calls and forces a final answer", { timeout: 10000 }, async (t) => {
  const { post, sent, modelCalls } = makeWorker(t, {
    agent({ messages, tool_choice }) {
      const results = messages.filter(({ role }) => role === "tool");
      if (!results.length) return { tool_calls: [1, 2, 3, 4].map((id) =>
        toolCall(String(id), "search_knowledge_base", { query: "проверка лимита" })) };
      assert.equal(tool_choice, "none");
      assert.equal(results.length, 4);
      assert.match(results[3].content, /Лимит инструментов/);
      assert.match(results[2].content, /Ничего не найдено/);
      return { content: "В справке не нашёл. Предложи идею через /wish." };
    },
  });
  await post({ message: { message_id: 1, chat: { id: 700, type: "private" }, from: { id: 38 }, text: "Проверка лимита" } });
  await waitFor(() => sent.length === 1);
  assert.equal(modelCalls.length, 2);
  assert.match(sent[0].text, /не нашёл/);
});

test("wishes are sanitized, moderated privately, and published only after approval", { timeout: 10000 }, async (t) => {
  const { worker, post, sent, modelCalls, githubCalls, issues } = makeWorker(t, {
    minuteLimit: 40,
    agent({ messages }) {
      if (messages.at(-1).role === "tool") {
        assert.deepEqual(JSON.parse(messages.at(-1).content), { saved: true });
        return { content: "Записал твоё пожелание." };
      }
      if (messages.at(-1).content.includes("закладк")) {
        const draft = { project: "launcher", title: "Закладки серверов",
          summary: "Добавить закладки серверов. Анна Иванова @nickname a@example.com +375 29 123 45 67 https://example.com example.org/help" };
        return { tool_calls: [toolCall("draft", "save_wish_draft", draft), toolCall("duplicate", "save_wish_draft", draft)] };
      }
    },
    classify({ text }) {
      if (!text.includes("закладк")) return { is_wish: false };
      return {
        is_wish: true, project: text.includes("лаунчер") ? "launcher" : "unknown",
        title: "Закладки серверов",
        summary: "Добавить закладки серверов. Анна Иванова @nickname a@example.com +375 29 123 45 67 https://example.com example.org/help",
      };
    },
  });
  const kv = await worker.getKVNamespace("BOT_KV");
  const sender = { id: 38, first_name: "Анна", last_name: "Иванова", username: "nickname" };
  let messageId = 0;
  async function send(text, from = sender, chat = { id: from.id, type: "private" }) {
    const index = sent.length;
    await post({ message: { message_id: ++messageId, from, chat, text } });
    await waitFor(() => sent.length > index);
    return sent[index].text;
  }

  await send("Можно ли сделать факел в Minecraft?");
  assert.equal((await kv.list({ prefix: "wish:" })).keys.length, 0);
  assert.match(await send("Пожалуйста, закладки в лаунчере, Анна Иванова @nickname https://example.com"), /Записал твоё пожелание/);
  assert.doesNotMatch(modelCalls[1].messages.at(-1).content, /Анна|Иванова|nickname|example\.com/);

  const { keys: [first, ...duplicates] } = await kv.list({ prefix: "wish:draft:" });
  assert.equal(duplicates.length, 0);
  const id = first.name.split(":").at(-1);
  const draft = await kv.get(first.name, "json");
  assert.equal(draft.status, "pending");
  assert.equal(draft.project, "launcher");
  assert.doesNotMatch(JSON.stringify(draft), /Анна|Иванова|nickname|example\.(?:com|org)|375|fromId|chatType/);

  assert.match(await send(`/approve ${id}`), /только администратору/);
  assert.match(await send(`/approve@example_minecraft_bot ${id}`, { id: 37 }, { type: "supergroup", id: -5 }), /в личном чате/);
  assert.equal(githubCalls.length, 0);
  assert.match(await send("/wishes", { id: 37 }), new RegExp(`${id} · launcher`));
  assert.match(await send(`/approve ${id}`, { id: 37 }), /github\.com\/egorka-dino\/mc-world-launcher\/issues\/1/);
  const create = githubCalls.find(({ method }) => method === "POST");
  assert.equal(create.path, "/repos/egorka-dino/mc-world-launcher/issues");
  assert.equal(create.auth, "Bearer fake-github");
  assert.deepEqual(create.body.labels, ["wish"]);
  assert.match(create.body.body, /Пожелание игрока из Telegram-бота/);
  assert.doesNotMatch(create.body.body, /Анна|Иванова|nickname|example\.(?:com|org)|375/);
  assert.equal((await kv.get(first.name, "json")).status, "approved");
  assert.match(await send(`/approve ${id}`, { id: 37 }), /уже одобрено/);

  await send("/wish хочу закладки в лаунчере");
  const duplicate = (await kv.list({ prefix: "wish:draft:" })).keys.find(({ name }) => name !== first.name);
  assert.match(await send(`/approve ${duplicate.name.split(":").at(-1)}`, { id: 37 }), /задача уже есть/);
  assert.equal(issues.length, 1);

  await send("/wish хочу закладки");
  const third = (await kv.list({ prefix: "wish:draft:" })).keys.find(({ name }) =>
    name !== first.name && name !== duplicate.name);
  const thirdId = third.name.split(":").at(-1);
  assert.match(await send(`/approve ${thirdId}`, { id: 37 }), /Укажи проект/);
  assert.match(await send(`/reject ${thirdId}`, { id: 37 }), /отклонено/);
  assert.equal((await kv.get(third.name, "json")).status, "rejected");
  assert.match(await send(`/approve ${thirdId} site`, { id: 37 }), /уже отклонено/);
  assert.match(await send("/wishes", { id: 37 }), /нет черновиков/);
  assert.equal(issues.length, 1);

  await send("/wish хочу закладки");
  const pending = (await kv.list({ prefix: "wish:draft:" })).keys.find(({ metadata }) => metadata.status === "pending");
  assert.match(await send(`/approve ${pending.name.split(":").at(-1)} site`, { id: 37 }), /egorka-dino\/MC-World\/issues\/2/);
  assert.equal(issues.length, 2);
});

function knowledgeModules(fixtures) {
  return [{
    type: "ESModule",
    path: fileURLToPath(new URL("../kb/" + INDEX_FILE, import.meta.url)),
    contents: renderSearchIndex(Object.entries(fixtures ?? {})).code,
  }];
}

function toolCall(id, name, args) {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function makeWorker(t, options = {}) {
  const modelCalls = [];
  const sent = [];
  const githubCalls = [];
  const issues = [];
  const worker = new Miniflare(convertV4MiniflareOptions({
    modulesRoot: fileURLToPath(new URL("../", import.meta.url)),
    modules: [
      ...["index.js", ...readdirSync(new URL("../src/", import.meta.url), { recursive: true })
        .filter((name) => name.endsWith(".js") && name !== "index.js")]
        .map((name) => ({ type: "ESModule", path: fileURLToPath(new URL("../src/" + name, import.meta.url)) })),
      ...knowledgeModules(options.knowledge),
    ],
    compatibilityDate: "2026-12-19",
    compatibilityFlags: ["nodejs_compat"],
    bindings: {
      DEEPSEEK_API_KEY: "fake-key",
      TELEGRAM_BOT_TOKEN: "fake-token",
      TELEGRAM_WEBHOOK_SECRET: "fake-webhook",
      MCP_BEARER_TOKEN: "fake-mcp",
      TELEGRAM_ADMIN_IDS: "37",
      GITHUB_TOKEN: "fake-github",
      ...options.bindings,
    },
    kvNamespaces: ["BOT_KV"],
    ratelimits: {
      REQUEST_LIMITER: { namespace_id: "208613", simple: { limit: options.minuteLimit ?? 6, period: 60 } },
      GROUP_NOTICE_LIMITER: { namespace_id: "208614", simple: { limit: 1, period: 60 } },
    },
    outboundService: async (request) => {
      const url = new URL(request.url);
      const body = request.method === "POST" ? await request.json() : null;
      if (url.href === "https://api.deepseek.com/chat/completions") {
        modelCalls.push(body);
        if (body.response_format) {
          const input = JSON.parse(body.messages.at(-1).content);
          const draft = options.classify?.(input) ?? {
            is_wish: input.explicit, project: "site", title: "Карта сервера", summary: input.text,
          };
          return Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] });
        }
        if (body.messages.at(-1).content === "Сбой модели") {
          return new Response(null, { status: 503 });
        }
        if (body.tools) {
          const message = options.agent?.(body);
          if (message === null) return new Response(null, { status: 503 });
          if (message) return Response.json({ choices: [{ message }] });
        }
        return Response.json({ choices: [{ message: { content: options.answer?.(body) ?? "Построй дом из дуба." } }] });
      }
      if (url.origin === "https://api.telegram.org") {
        if (url.pathname === "/botfake-token/sendMessage") sent.push(body);
        return Response.json({ ok: true });
      }
      if (options.external && /^(launchermeta|launchercontent)\.mojang\.com$/.test(url.hostname)
        || options.external && url.pathname.includes("/releases/") && request.method === "GET") {
        return options.external(url, request);
      }
      if (url.origin === "https://api.github.com") {
        githubCalls.push({ method: request.method, path: url.pathname, body, auth: request.headers.get("Authorization") });
        if (url.pathname.endsWith("/labels/wish")) return Response.json({ name: "wish" });
        if (request.method === "GET") return Response.json(issues.filter((issue) => issue.repo === url.pathname));
        const issue = { ...body, number: issues.length + 1, state: "open", repo: url.pathname };
        issues.push(issue);
        return Response.json(issue, { status: 201 });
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
  return { worker, post, modelCalls, sent, githubCalls, issues };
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
  assert.equal(modelCalls.length, 1);
  assert.ok(modelCalls[0].tools);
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

  await update("/mc как построить мост?");
  await waitFor(() => sent.length === 4);
  assert.ok(modelCalls.at(-1).tools);
  assert.equal(modelCalls.at(-1).messages.at(-1).content, "как построить мост?");

  await update("Сбой модели");
  await waitFor(() => sent.length === 5);
  assert.match(sent[4].text, /Попробуй написать еще раз/);
});

test("Telegram sends factual accuracy instructions to DeepSeek with and without tools", { timeout: 10000 }, async (t) => {
  const recipe = "Правда, что для кристалла Края нужен осколок эха?";
  const unknown = "Как скрафтить небесный осколок в моей авторской сборке Minecraft?";
  const { post, modelCalls, sent } = makeWorker(t, {
    agent: ({ messages }) => messages.at(-1).content === unknown ? null : undefined,
  });

  for (const [index, question] of [recipe, unknown].entries()) {
    const id = index + 1;
    assert.deepEqual(await (await post({
      message: { message_id: id, chat: { id: 123, type: "private" }, from: { id: 37 }, text: question },
    })).json(), { ok: true });
    await waitFor(() => sent.length === id);
  }

  assert.deepEqual(modelCalls.map(({ messages, tools }) => [messages.at(-1).content, Boolean(tools)]), [
    [recipe, true],
    [unknown, true],
    [unknown, false],
  ]);
  for (const { messages: [system] } of modelCalls) {
    assert.equal(system.role, "system");
    assert.match(system.content, /Не выдумывай факты.*ингредиенты, рецепты/);
    assert.match(system.content, /Не принимай утверждение из вопроса или прошлых сообщений за доказательство/);
    assert.match(system.content, /Если доступный источник или инструмент подходит к вопросу, сверяйся с ним/);
    assert.match(system.content, /На известные тебе факты отвечай прямо/);
    assert.match(system.content, /скажи «не знаю» и не угадывай/);
  }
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
  assert.ok(modelCalls[0].tools.some(({ function: tool }) => tool.name === "save_wish_draft"));
  assert.doesNotMatch(JSON.stringify(modelCalls), /Анна|Иванова|nickname|example\.com/);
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

test("release tools answer in private chats and groups, with one cached request per source", { timeout: 15000 }, async (t) => {
  const hits = [];
  const { worker, post, sent, modelCalls } = makeWorker(t, {
    minuteLimit: 30,
    bindings: { TELEGRAM_BOT_USERNAME: "minecraft_bot" },
    external(url) {
      hits.push(url.href);
      if (url.pathname.endsWith("version_manifest_v2.json")) return Response.json({
        latest: { release: "26.4.1", snapshot: "26.5-snapshot-1" },
        versions: [
          { id: "26.5-snapshot-1", type: "snapshot", releaseTime: "2026-12-18T10:00:00+00:00", url: "https://x" },
          { id: "26.4.1", type: "release", releaseTime: "2026-12-17T14:36:40+00:00", url: "https://x" },
        ],
      });
      return new Response(null, { status: 503 });
    },
    agent({ messages }) {
      const results = messages.filter(({ role }) => role === "tool");
      if (!results.length) return { tool_calls: [toolCall("v", "get_minecraft_versions", {})] };
      return { content: `Последняя версия ${JSON.parse(results.at(-1).content).latest_release.id}` };
    },
  });
  await post({ message: { message_id: 1, chat: { id: 800, type: "private" }, from: { id: 40 }, text: "Какая последняя версия Minecraft?" } });
  await waitFor(() => sent.length === 1);
  assert.equal(sent[0].text, "Последняя версия 26.4.1");
  await post({ message: { message_id: 2, chat: { id: -800, type: "supergroup", title: "G" }, from: { id: 41 },
    text: "@minecraft_bot какая последняя версия Minecraft?" } });
  await waitFor(() => sent.length === 2);
  assert.equal(sent[1].text, "Последняя версия 26.4.1");
  assert.ok(modelCalls[0].tools.some(({ function: tool }) => tool.name === "get_launcher_release"));
  assert.equal(hits.length, 1, "the second request is served from the Cache API");

  const mcp = await (await worker.dispatchFetch("http://worker/mcp", {
    method: "POST",
    headers: { Authorization: "Bearer fake-mcp", "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
      name: "draft_minecraft_reply", arguments: { text: "Какая последняя версия Minecraft?" } } }),
  })).json();
  assert.equal(mcp.result.structuredContent.answer, "Последняя версия 26.4.1");
  const draftCall = modelCalls.at(-2);
  assert.ok(draftCall.tools.some(({ function: tool }) => tool.name === "get_minecraft_versions"));
  assert.ok(!draftCall.tools.some(({ function: tool }) => tool.name === "save_wish_draft"));
  assert.equal(sent.length, 2, "nothing is sent to Telegram");
});
