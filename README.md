# Minecraft Telegram Bot

Cloudflare Worker для детского Telegram-бота про Minecraft. Отвечает по-русски в личке, а в группе реагирует на упоминания, ответы боту и команды. `GET /` проверяет доступность Worker, `POST /telegram` принимает вебхук, `/mcp` открывает инструменты администратора по Bearer-токену.

Поддерживаются `/start`, `/help`, `/mc`, `/minecraft`, `/myid`, `/wish`, `/wishes` и `/clear_wishes`. Например, `/mc как построить ферму?` задаёт вопрос про Minecraft, а `/wish хочу карту сервера` сохраняет пожелание. Команды просмотра и очистки доступны только администраторам в личке. `/myid` показывает ID отправителя в личке.

## Разработка

Нужен Node.js 24.

```bash
npm ci
npm test
npm start
```

Для `npm start` задайте четыре тестовых значения в игнорируемом Git файле `.dev.vars`: `DEEPSEEK_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (в примере ниже `fake-webhook`) и `MCP_BEARER_TOKEN`. Wrangler использует локальный KV. Тест в Miniflare подменяет оба внешних API и проверяет полный цикл ответа. Для проверки маршрутов через Wrangler с фиктивными ключами используйте группу без обращения к боту:

```bash
curl -fsS http://localhost:8787/
curl -fsS http://localhost:8787/telegram \
  -H 'Content-Type: application/json' \
  -H 'X-Telegram-Bot-Api-Secret-Token: fake-webhook' \
  -d '{"message":{"message_id":1,"chat":{"id":-123,"type":"group"},"text":"Строим дом"}}'
```

Второй запрос возвращает `{"ok":true,"skipped":true}`.

## Миграция и первый деплой

Рабочий адрес бота в Cloudflare Workers: https://mc-tg-bot.mcworld.workers.dev.

1. Создайте KV в своём аккаунте через `npx wrangler kv namespace create BOT_KV`. Замените нулевой ID в [wrangler.jsonc](wrangler.jsonc) на ID KV, задайте реальный `TELEGRAM_BOT_USERNAME` без `@` и добавьте изменения конфигурации в `main`. Для группы проверьте доставку упоминаний в BotFather через `/setprivacy`.
2. В игнорируемом Git файле `.env.production.local` задайте `DEEPSEEK_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` и отдельный `MCP_BEARER_TOKEN`. При необходимости добавьте `TELEGRAM_ADMIN_IDS` со списком ID через запятую. Секрет вебхука должен содержать только буквы ASCII, цифры, дефис или подчёркивание.
3. Выполните `npx wrangler deploy --secrets-file .env.production.local` и проверьте `GET /` по HTTPS-адресу Worker. Для следующих запусков из GitHub задайте секреты репозитория `CLOUDFLARE_API_TOKEN` и `CLOUDFLARE_ACCOUNT_ID`, затем запускайте workflow **Cloudflare Worker** вручную с `main`. PR запускает тесты и dry-run.
4. Переключите вебхук командой ниже с тем же секретом, что установили в Worker. Затем проверьте `getWebhookInfo` и отправьте боту тестовый вопрос в личке и обращение в группе.

```bash
curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=${WORKER_URL}/telegram" \
  --data-urlencode "secret_token=${TELEGRAM_WEBHOOK_SECRET}" \
  --data-urlencode 'allowed_updates=["message"]'

curl -fsS "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo"
```

Подставьте в `WORKER_URL` адрес Worker без завершающего слеша. Новый KV начинается пустым. Старые пожелания и история остаются в Upstash. Если нужны старые пожелания для работы, выгрузите их из Upstash перед отключением старого проекта.

## MCP

```bash
codex mcp add mc-tg-bot \
  --url "${WORKER_URL}/mcp" \
  --bearer-token-env-var MCP_BEARER_TOKEN
```

`bot_status` сообщает конфигурацию без секретов, `list_website_wishes` читает до 20 последних пожеланий, `draft_minecraft_reply` готовит черновик ответа без отправки в Telegram.

## Хранение и расходы

История хранит до 12 реплик на чат, срок 14 дней обновляется при записи. KV хранит последние 100 пожеланий с фоновой для пользователя обработкой очистки при добавлении. Ссылки, почта и строки, похожие на номера телефонов, скрываются перед отправкой текста в модель и перед сохранением. Имя из профиля Telegram в запрос модели не передаётся.

Workers KV подходит для небольшого бота. Из-за eventual consistency параллельные ответы в одном чате могут потерять часть истории, а свежие записи и очистка пожеланий могут отображаться с задержкой между регионами. На KV Free действует общий лимит 1000 записей в сутки и одна запись в секунду на ключ. [Лимиты KV](https://developers.cloudflare.com/kv/platform/limits/) и [согласованность KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/).

Вход ограничен 2000 символами, ответ DeepSeek — 600 токенами. Worker применяет 6 запросов в минуту на чат и на пользователя, отдельно ограничивает черновики MCP. Cloudflare считает запросы по локациям, глобальный лимит расходов этим не задаётся. [Cloudflare Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

`DEEPSEEK_MODEL` задан в конфигурации как `deepseek-flash`. Запросы идут на OpenAI-совместимый `https://api.deepseek.com/chat/completions`. Cloudflare может работать на Free, а API DeepSeek тарифицируется отдельно. [Модели и цены DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/).
