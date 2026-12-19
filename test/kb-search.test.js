import assert from "node:assert/strict";
import { test } from "node:test";
import { buildKnowledgeIndex, MAX_GZIP_BYTES, MAX_INDEX_BYTES, renderSearchIndex } from "../scripts/kb-build.js";
import { createKnowledgeSearch, MAX_CONTEXT_LENGTH } from "../src/kb-search.js";

// In-memory fixture models the topics covered by the seven original guides.
const articles = [
  ["launcher/install.md", "# Установка и вход\n\nДля Windows скачай установщик. На Mac открой DMG.\n\nДля входа укажи ник."],
  ["launcher/play.md", "# Игра и серверы\n\nДля игры открой список сборок.\n\nДля входа на сервер нажми треугольник. Лаунчер разбудит спящий сервер."],
  ["launcher/mods.md", "# Моды, шейдеры и ресурспаки\n\nВ каталоге есть моды Fabric. Для шейдеров открой Iris."],
  ["launcher/troubleshooting.md", "# Частые проблемы\n\nЕсли не запускается Java, выбери автоматические настройки.\n\nЕсли пропал Wi-Fi, повтори загрузку."],
  ["site/workshop.md", "# Мастерская\n\nНарисуй текстуру предмета. Для картины и пластинки скачай датапак."],
  ["site/profile.md", "# Профиль игрока и гардероб\n\nВ аккаунте Google можно сменить ник.\n\nЧтобы снять плащ, открой гардероб. Для скина проверь коллекцию."],
  ["site/browser-play.md", "# Одиночная игра в браузере\n\nНажми Singleplayer и сохрани мир через Save and Quit to Title."],
];
const search = createKnowledgeSearch(buildKnowledgeIndex(articles));

const examples = [
  ["Где загрузить MC World Launcher на Windows?", "Установка и вход"],
  ["Где скачать лаунчер?", "Установка и вход"],
  ["На Mac как установить лаунчер из DMG?", "Установка и вход"],
  ["Где указать ник для входа в лаунчере?", "Установка и вход"],
  ["Где список сборок в лаунчере?", "Игра и серверы"],
  ["Как подключиться к серверу в лаунчере?", "Игра и серверы"],
  ["Как разбудить спящий сервер?", "Игра и серверы"],
  ["Как найти шейдиры в лаунчере?", "Моды, шейдеры и ресурспаки"],
  ["Где католог модов Fabric?", "Моды, шейдеры и ресурспаки"],
  ["Шейдеры Iris", "Моды, шейдеры и ресурспаки"],
  ["Лаунчер не открывается с Java", "Частые проблемы"],
  ["Почему лаунчер не работает с Java?", "Частые проблемы"],
  ["В лаунчере пропал вай-фай", "Частые проблемы"],
  ["Как сделать пластинку в мастерской?", "Мастерская"],
  ["Как нарисовать текстуру предмета?", "Мастерская"],
  ["Как установить датапак для картины на сайте?", "Мастерская"],
  ["Где гардероб на сайте?", "Профиль игрока и гардероб"],
  ["Как снять плащ в гардеробе?", "Профиль игрока и гардероб"],
  ["Как сменить ник в профиле?", "Профиль игрока и гардероб"],
  ["Где коллекция скёнов на сайте?", "Профиль игрока и гардероб"],
  ["Как играть в браузере на сайте?", "Одиночная игра в браузере"],
  ["Как сохронить мир в браузере?", "Одиночная игра в браузере"],
  ["Где в MC World нажать Singleplayer?", "Одиночная игра в браузере"],
];
for (const [question, heading] of examples) {
  test(question, () => {
    const result = search(question);
    assert.equal(result.aboutProduct, true);
    assert.equal(result.chunks[0]?.split("\n")[0].split("] ")[1], heading);
  });
}

test("irrelevant product requests and general Minecraft questions have no passages", () => {
  for (const question of ["Где купить билет в лаунчере?", "На сайте есть печать чеков?", "Какой на сайте прогноз погоды?"]) {
    assert.deepEqual(search(question), { aboutProduct: true, chunks: [] }, question);
  }
  for (const question of ["Как построить дом в Minecraft?", "Как сделать факел?", "Как установить моды?", "Как найти сервер Minecraft?"]) {
    assert.deepEqual(search(question), { aboutProduct: false, chunks: [] }, question);
  }
});

test("explicit project filters apply even when another project matches", () => {
  assert.deepEqual(search("Как снять плащ в гардеробе лаунчера?"), { aboutProduct: true, chunks: [] });
  assert.deepEqual(search("Есть ли шейдеры Iris на сайте?"), { aboutProduct: true, chunks: [] });
  assert.match(search("На сайте и в лаунчере есть шейдеры Iris?").chunks[0], /^\[Лаунчер\]/);
});

test("section titles and FAQ affect rankings, and metadata stays out of the index", () => {
  const index = buildKnowledgeIndex([
    ["site/plain.md", "# Помощь\n\nСмени пароль."],
    ["site/faq.md", "---\nverified: 2026-12-19\nsource: example@123\n---\n# Помощь\n\n## FAQ\n\nСмени пароль."],
    ["site/title.md", "# Смена пароля\n\nНажми кнопку."],
  ]);
  const result = createKnowledgeSearch(index)("Как сменить пароль на сайте?");
  assert.match(result.chunks[0], /Смена пароля/);
  assert.match(result.chunks[1], /FAQ/);
  assert.doesNotMatch(JSON.stringify(index), /verified:|example@123/);
});

test("build and prompt budgets hold for hundreds of articles and large paragraphs", () => {
  const fixture = Array.from({ length: 400 }, (_, i) => [
    `site/help-${i}.md`, `# Панель инструментов\n\n## FAQ\n\n${"Открой панель инструментов для настройки вида и масштаба. ".repeat(12)}`,
  ]);
  const diverse = [...fixture, ...fixture.slice(0, 8).map(([path]) => [
    path.replace("help", "button"), `# Масштабная линейка\n\n${"Открой масштабную линейку для разметки. ".repeat(16)}`,
  ])];
  const { bytes, gzipBytes } = renderSearchIndex(diverse);
  assert.ok(bytes < MAX_INDEX_BYTES);
  assert.ok(gzipBytes < MAX_GZIP_BYTES);
  const selected = createKnowledgeSearch(buildKnowledgeIndex(diverse))("Где масштабная линейка на сайте?").chunks;
  assert.equal(selected.length, 4);
  assert.ok(selected.join("\n\n").length <= MAX_CONTEXT_LENGTH);
  assert.throws(() => renderSearchIndex([["site/too-long.md", "# Справка\n\n" + "слово ".repeat(500_000)]]), /превысил бюджет/);
});
