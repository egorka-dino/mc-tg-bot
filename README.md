# Minecraft Telegram Bot

Cloudflare Worker для детского Telegram-бота про Minecraft. Отвечает по-русски в личке, а в группе реагирует на упоминания, ответы боту и команды. `GET /` проверяет доступность Worker, `POST /telegram` принимает вебхук, `/mcp` открывает инструменты администратора по Bearer-токену.

Поддерживаются `/start`, `/help`, `/mc`, `/minecraft`, `/myid`, `/wish`, `/wishes`, `/approve`, `/reject`, `/clear_wishes` и `/groups`. Например, `/mc как построить ферму?` задаёт вопрос про Minecraft, а `/wish хочу карту сервера` сохраняет пожелание. Просмотр, одобрение, отклонение и очистка пожеланий, а также просмотр групп доступны только администраторам в личке. `/myid` показывает ID отправителя в личке.

## Разработка

Нужен Node.js 24.

```bash
npm ci
npm test
npm start
```

Для `npm start` задайте пять тестовых значений в игнорируемом Git файле `.dev.vars`: `DEEPSEEK_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (в примере ниже `fake-webhook`), `MCP_BEARER_TOKEN` и `GITHUB_TOKEN`. Wrangler использует локальный KV. Тест в Miniflare подменяет Telegram, DeepSeek и GitHub и проверяет полный цикл ответа. Для проверки маршрутов через Wrangler с фиктивными ключами используйте группу без обращения к боту:

```bash
curl -fsS http://localhost:8787/
curl -fsS http://localhost:8787/telegram \
  -H 'Content-Type: application/json' \
  -H 'X-Telegram-Bot-Api-Secret-Token: fake-webhook' \
  -d '{"message":{"message_id":1,"chat":{"id":-123,"type":"group"},"text":"Строим дом"}}'
```

Второй запрос возвращает `{"ok":true,"skipped":true}`.

## База знаний и пожелания

Ответы о лаунчере и сайте опираются на [копию пользовательских статей](kb/README.md), которую workflow загружает из `docs/user-guide/` обоих проектов. Когда ответа в статьях нет, бот предлагает `/wish`. Он также проверяет похожие на пожелания сообщения в разговоре и сохраняет обезличенные черновики.

В личке с ботом администратор открывает `/wishes` и копирует номер черновика. `/approve <номер>` создаёт задачу или возвращает ссылку на существующую. Для черновика с проектом `unknown` добавьте `launcher` или `site`. `/reject <номер>` отклоняет черновик. Перед публикацией прочитайте его и отклоните, если в тексте остались личные данные.

Для публикации создайте [fine-grained personal access token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token) с владельцем `egorka-dino`. Выберите только `mc-world-launcher` и `MC-World`, в правах репозиториев включите только **Issues → Read and write**. Проверьте, что в обоих репозиториях включены Issues и есть метка `wish`. Добавьте токен как секрет Worker `GITHUB_TOKEN` через Cloudflare Dashboard или интерактивно командой `npx wrangler secret put GITHUB_TOKEN`.

## Автоматическая сборка и деплой

Сначала влейте PR со статьями в обоих проектах-источниках. В GitHub настройте секреты на уровне репозиториев:

- В боте — `KB_READ_TOKEN`, fine-grained PAT с **Contents → Read-only** только для `egorka-dino/mc-world-launcher` и `egorka-dino/MC-World`. Этот доступ нужен для чтения приватного сайта.
- В обоих проектах-источниках — `BOT_DISPATCH_TOKEN`, отдельный fine-grained PAT с **Contents → Read and write** только для `egorka-dino/mc-tg-bot`. Это минимальное право GitHub API для `repository_dispatch`. Без токена отправка события пропускается.
- В боте — `CLOUDFLARE_ACCOUNT_ID` и `CLOUDFLARE_API_TOKEN` для деплоя. Для действующего Worker достаточно роли **Editor**, ограниченной этим Worker. [Права Cloudflare для Wrangler](https://developers.cloudflare.com/workers/authorization/#use-granular-permissions-with-wrangler).

Workflow **Cloudflare Worker** на `main` загружает статьи, проверяет их, запускает тесты и собирает Worker при push, ручном запуске и событии `kb-updated`. Wrangler публикует сборку, только когда заданы оба секрета Cloudflare. PR и запуск с другой ветки проверяют снимок из Git.

## Миграция и первый деплой

Рабочий адрес бота в Cloudflare Workers: https://mc-tg-bot.mcworld.workers.dev.

1. Создайте KV в своём аккаунте через `npx wrangler kv namespace create BOT_KV`. Укажите ID KV в [wrangler.jsonc](wrangler.jsonc), задайте реальный `TELEGRAM_BOT_USERNAME` без `@` и добавьте изменения конфигурации в `main`.
2. В игнорируемом Git файле `.env.production.local` задайте `DEEPSEEK_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, отдельный `MCP_BEARER_TOKEN` и `GITHUB_TOKEN`. При необходимости добавьте `TELEGRAM_ADMIN_IDS` со списком ID через запятую. Секрет вебхука должен содержать только буквы ASCII, цифры, дефис или подчёркивание.
3. Для первого локального деплоя выполните `npm run kb:sync && npm run kb:check && npm test`, затем `npx wrangler deploy --secrets-file .env.production.local`. Проверьте `GET /` по HTTPS-адресу Worker. Для автоматических деплоев настройте секреты GitHub из раздела ниже.
4. Переключите вебхук командой ниже с тем же секретом, что установили в Worker. Затем проверьте `getWebhookInfo` и отправьте боту тестовый вопрос в личке и обращение в группе.

```bash
curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=${WORKER_URL}/telegram" \
  --data-urlencode "secret_token=${TELEGRAM_WEBHOOK_SECRET}" \
  --data-urlencode 'allowed_updates=["message","my_chat_member"]'

curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo"
```

Подставьте в `WORKER_URL` адрес Worker без завершающего слеша. Новый KV начинается пустым. Старые пожелания и история остаются в Upstash. Если нужны старые пожелания для работы, выгрузите их из Upstash перед отключением старого проекта.

## Добавление в группы

1. Откройте @BotFather, отправьте `/setjoingroups`, выберите бота и нажмите **Enable**.
2. Отправьте `/setprivacy`, выберите бота и нажмите **Disable**. Если бот уже в группе, удалите и добавьте его заново, чтобы применить настройку.
3. После деплоя повторите `setWebhook` из раздела выше с прежними URL и секретом. Убедитесь через `getWebhookInfo`, что `allowed_updates` содержит `message` и `my_chat_member`.
4. Добавьте бота в группу. Он отправит подсказку по событию `my_chat_member`. Проверьте обычное сообщение, обращение через `@egorka_dino_steve_bot` и `/help@egorka_dino_steve_bot`. Обычное сообщение должно остаться без ответа. Каналы бот игнорирует.

В группах бот отвечает на упоминания, ответы на его сообщения, адресованные ему команды и поддерживаемые короткие команды вроде `/mc` и `/help`. Пересланные и служебные сообщения, сообщения ботов и публикации каналов он пропускает.

`/groups` в личке у администратора показывает до 40 наблюдавшихся групп с названием, ID и временем последнего ответа в UTC. Запись появляется после добавления или ответа, при событии удаления бота запись удаляется. Группы, в которых бот уже был на момент обновления, появятся в списке по мере ответов.

В [wrangler.jsonc](wrangler.jsonc) задайте `TELEGRAM_GROUP_REPLIES_PER_HOUR` для группы и `TELEGRAM_GROUP_USER_REPLIES_PER_HOUR` для одного участника в этой группе. По умолчанию это 24 и 6. Допустимы целые числа от 1 до 360. Окно сбрасывается в начале каждого часа UTC. Команды и обращения занимают квоту до вызова Telegram или DeepSeek. Первое превышение даёт короткую подсказку для участника или всей группы, следующие обращения в исчерпанной квоте остаются без ответа. Минутный ограничитель по-прежнему действует на всплески и может пропустить сообщение без подсказки.

Часовые квоты и отметки об уведомлениях хранятся в KV. Проверка и запись выполняются раздельно, поэтому параллельные обращения могут превысить квоту. Минутный ограничитель Cloudflare блокирует одновременные повторные уведомления в одной локации. Между локациями уведомление может повториться до синхронизации KV.

## MCP

```bash
codex mcp add mc-tg-bot \
  --url "${WORKER_URL}/mcp" \
  --bearer-token-env-var MCP_BEARER_TOKEN
```

`bot_status` сообщает конфигурацию без секретов, `list_website_wishes` читает до 20 последних пожеланий, `draft_minecraft_reply` готовит черновик ответа без отправки в Telegram.

## Хранение и расходы

История хранит до 12 реплик на чат, срок 14 дней обновляется при записи. KV хранит последние 100 пожеланий с фоновой для пользователя обработкой очистки при добавлении. Ссылки, почта и строки, похожие на номера телефонов, скрываются перед отправкой текста в модель и перед сохранением.

История группы общая и хранит только очищенные ответы бота. Старые записи групп с исходными сообщениями больше не читаются. В запрос модели не передаются профиль, название чата или текст сообщения, на которое ответили. В текущем обращении и ответе бот скрывает совпадения с именем, фамилией и ником из профиля отправителя, упоминания других аккаунтов и типичные фразы с личными данными. Промпт запрещает повторять или угадывать личные данные участников. Фильтр ориентирован на распространённые форматы и не распознаёт произвольные личные сведения.

Workers KV подходит для небольшого бота. Из-за eventual consistency параллельные ответы в одном чате могут потерять часть истории, а свежие записи и очистка пожеланий могут отображаться с задержкой между регионами. На KV Free действует общий лимит 1000 записей в сутки и одна запись в секунду на ключ. [Лимиты KV](https://developers.cloudflare.com/kv/platform/limits/) и [согласованность KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/).

Вход ограничен 2000 символами, ответ DeepSeek — 600 токенами. Worker применяет 6 запросов в минуту на чат и на пользователя (для групп отдельно по каждому чату), отдельно ограничивает черновики MCP. Cloudflare считает запросы по локациям, глобальный лимит расходов этим не задаётся. [Cloudflare Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

`DEEPSEEK_MODEL` задан в конфигурации как `deepseek-flash`. Запросы идут на OpenAI-совместимый `https://api.deepseek.com/chat/completions`. Cloudflare может работать на Free, а API DeepSeek тарифицируется отдельно. [Модели и цены DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/).
