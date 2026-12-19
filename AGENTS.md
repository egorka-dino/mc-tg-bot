# Repository Guidelines

This repository hosts a single Cloudflare Worker for a kid-friendly Russian Minecraft Telegram bot. Use Node.js ESM and keep dependencies minimal. The entry point is `src/index.js`. Telegram uses `POST /telegram`, MCP uses `/mcp`, and the health check uses `GET /`.

Respond to private text and captions. In groups respond only to direct mentions, supported commands, commands addressed to the bot, or replies to the bot. Keep conversations safe and Minecraft-related for children around age 8. Avoid asking for personal data, photos, contacts, locations, school names, or external chats.

Run `npm ci`, `npm test`, and `npm start` for local development. The smoke test uses local KV and fake Telegram and DeepSeek responses. Keep live credentials out of Git, including `.env` and `.dev.vars` files. Use `.env.example` for names only.

Configure `BOT_KV`, `DEEPSEEK_MODEL` and `TELEGRAM_BOT_USERNAME` in `wrangler.jsonc`. Production secrets are `DEEPSEEK_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `MCP_BEARER_TOKEN`, and `GITHUB_TOKEN`. Set `TELEGRAM_ADMIN_IDS` for private admin commands. Keep provider calls, text cleaning, and KV operations shared between routes.

See [README.md](README.md) for deployment and webhook configuration. If group mentions do not reach the webhook, check BotFather privacy mode with `/setprivacy`.

## Ведение базы знаний

`kb/launcher/` и `kb/site/` — единственный источник ответов о лаунчере и сайте. Если изменилось поведение для игрока, обнови соответствующую статью и её поля `verified` и `source`. Сверяй факты с пользовательской документацией и интерфейсом указанного коммита. Правила и проверка описаны в [kb/README.md](kb/README.md).
