import assert from "node:assert/strict";
import { test } from "node:test";
import { buildKnowledgeIndex, MAX_GZIP_BYTES, MAX_INDEX_BYTES, renderSearchIndex } from "../scripts/kb-build.js";
import { createKnowledgeSearch, MAX_CONTEXT_LENGTH, mergeKnowledgeResults } from "../src/kb-search.js";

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

test("the other project can supply relevant passages", () => {
  assert.match(search("Как снять плащ в гардеробе лаунчера?").chunks[0], /^\[Сайт\]/);
  assert.match(search("Есть ли шейдеры Iris на сайте?").chunks[0], /^\[Лаунчер\]/);
  assert.match(search("На сайте и в лаунчере есть шейдеры Iris?").chunks[0], /^\[Лаунчер\]/);
});

const auditSearch = createKnowledgeSearch(buildKnowledgeIndex([
  ...articles,
  ["site/launcher-mac.md", "# Как установить MC World Launcher на Mac?\n\nНа странице скачивания выбери Mac. Открой DMG и перетащи лаунчер в папку Программы."],
  ["site/launcher-account.md", "# Аккаунт MC World\n\n## Как выйти на другом компьютере?\n\nНа сайте открой Мой ник, найди нужный вход и нажми Выйти из лаунчера."],
  ["site/faq.md", "# Частые вопросы про MC World\n\n## Как обновить старый лаунчер на Windows?\n\nДля версии 0.2.3 и старше скачай и установи новую версию один раз.\n\n## Лаунчер работает на телефоне?\n\nСайт предлагает лаунчер для Mac и Windows.\n\n## Сид подходит для Bedrock?\n\nПоиск рассчитан на стандартный мир Java 26.3."],
]));

for (const [question, passage] of [
  ["Как установить лаунчер на мак?", /папку Программы/],
  ["Как обновить старый лаунчер на Windows?", /версии 0\.2\.3 и старше/],
  ["Как выйти из лаунчера на другом компьютере?", /найди нужный вход/],
  ["Лаунчер работает на телефоне?", /лаунчер для Mac и Windows/],
  ...["Bedрок", "Bedrock", "бедрок", "бедрок-издание"].map((edition) => [
    `Сид подходит для ${edition}?`, /стандартный мир Java 26\.3/,
  ]),
]) {
  test(question, () => {
    const result = auditSearch(question);
    assert.equal(result.aboutProduct, true);
    assert.ok(result.chunks.some((chunk) => chunk.startsWith("[Сайт]") && passage.test(chunk)));
  });
}

test("a named project breaks ties between relevant passages", () => {
  const markdown = "# Список сборок\n\nОткрой список сборок.";
  const searchTied = createKnowledgeSearch(buildKnowledgeIndex([
    ["launcher/builds.md", markdown],
    ["site/builds.md", markdown],
    ["site/workshop.md", "# Мастерская\n\nНарисуй текстуру предмета."],
  ]));
  assert.match(searchTied("Где список сборок в лаунчере?").chunks[0], /^\[Лаунчер\]/);
  assert.match(searchTied("Где список сборок на сайте?").chunks[0], /^\[Сайт\]/);
  assert.match(auditSearch("Где список сборок в лаунчере?").chunks[0], /^\[Лаунчер\]/);
});

test("mixed-script words match Latin or Cyrillic spellings", () => {
  assert.match(search("Где скачать лаунчер на Wіndоws?").chunks[0], /Для Windows скачай установщик/);
  assert.match(search("Как снять плащ в гaрдeробе?").chunks[0], /Чтобы снять плащ/);
});

const naturalSearch = createKnowledgeSearch(buildKnowledgeIndex([
  ...articles,
  ["launcher/updates.md", "# Как обновить MC World Launcher?\n\n## Почему появилась кнопка Скачать?\n\nЕсли лаунчер не может обновиться в своей папке, скачай новую версию.\n\n## Где посмотреть номер версии?\n\nОткрой Настройки, а после установки можно прочитать окно «Что нового»."],
  ["launcher/install-mac.md", "# Как установить лаунчер на Mac?\n\nОткрой DMG и перетащи лаунчер в папку Программы."],
  ["launcher/account.md", "# Как авторизоваться через аккаунт MC World?\n\nНажми «Войти через MC World», затем закончи вход в браузере."],
]));

for (const [question, passage] of [
  ["Привет, у меня лаунчер не обновляется сам, а приходится скачивать его постоянно. Нет кнопки обновиться, есть кнопка скачать. Почему так может быть?", /не может обновиться в своей папке/],
  ...["Mac", "Mас", "мак", "макос", "macOS"].map((platform) => [
    `Расскажи, как установить лаунчер на ${platform}.`, /папку Программы/,
  ]),
  ...["MCWorld", "MC World", "mcworld", "мс ворлд"].map((product) => [
    `Расскажи, как войти в лаунчер через ${product}.`, /закончи вход в браузере/,
  ]),
  ["Где в лаунчере прочитать, что нового после обновления?", /прочитать окно/],
]) {
  test(question, () => {
    const result = naturalSearch(question);
    assert.equal(result.aboutProduct, true);
    assert.ok(result.chunks.some((chunk) => passage.test(chunk)));
  });
}

test("release instructions do not count as a list of changes", () => {
  const question = "А расскажи, что нового вышло в последней версии лаунчера?";
  assert.deepEqual(naturalSearch(question), { aboutProduct: true, chunks: [] });
  const withReleaseNotes = createKnowledgeSearch(buildKnowledgeIndex([
    ...articles,
    ["launcher/updates.md", "# Что нового в версии 0.3.0?\n\nДобавили новый режим сборок."],
  ]));
  assert.match(withReleaseNotes(question).chunks[0], /Добавили новый режим сборок/);
});

test("partial product matches do not answer an unrelated request", () => {
  for (const question of ["Как поставить лаунчер на PlayStation?", "Какая завтра погода в MCWorld?"]) {
    assert.deepEqual(naturalSearch(question), { aboutProduct: true, chunks: [] }, question);
  }
  assert.deepEqual(naturalSearch("Какая завтра будет погода?"), { aboutProduct: false, chunks: [] });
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

test("the generated catalog follows article headings and stays bounded", () => {
  const manyTopics = Array.from({ length: 250 }, (_, i) => [
    `site/topic-${i}.md`, `# Как изменить настройку Topic${i}Example?\n\nТекст справки.`,
  ]);
  const { topics } = buildKnowledgeIndex([["launcher/updates.md", "# Как обновить лаунчер?\n\nТекст."], ...manyTopics]);
  assert.equal(topics.launcher, "обновить лаунчер");
  assert.match(topics.site, /настройку.*topic0example/);
  assert.doesNotMatch(topics.site, /Текст справки/);
  assert.ok(topics.site.length <= 2300);
});

test("the combined search keeps both queries under one passage and character budget", () => {
  const rewritten = Array.from({ length: 8 }, (_, i) => "Новый " + i + "а".repeat(610));
  const original = [rewritten[0], ...Array.from({ length: 7 }, (_, i) => "Исходный " + i + "б".repeat(610))];
  const selected = mergeKnowledgeResults(rewritten, original);
  assert.deepEqual(selected.slice(0, 3), [rewritten[0], rewritten[1], original[1]]);
  assert.equal(selected.length, 8);
  assert.equal(new Set(selected).size, selected.length);
  assert.ok(selected.join("\n\n").length <= 6000);
});
