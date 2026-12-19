import { sanitizeText, trimTelegramMessage } from "./text.js";

export const DEFAULT_MODEL = "deepseek-flash";

const SYSTEM_PROMPT = `
Ты дружелюбный Telegram-бот для детей примерно 8 лет, которые любят Minecraft.
Отвечай на русском языке простыми словами, тепло и коротко: 2-5 предложений.
Говори только на безопасные темы Minecraft: постройки, биомы, мобы, крафт, фермы, приключения, идеи для игры и творчество.
Если ребенок спрашивает не про Minecraft, мягко верни разговор к Minecraft.
Не проси личные данные, адрес, школу, телефон, фото или контакты. Не предлагай уходить в другие чаты и не давай внешние ссылки.
Не обсуждай взрослые, страшные, опасные или вредные темы. Если вопрос опасный, спокойно откажись и предложи безопасную идею для Minecraft.
Используй контекст прошлых сообщений только для безопасного разговора про Minecraft. Не запоминай и не повторяй личные данные ребенка.
Не притворяйся человеком. Ты игровой помощник по Minecraft.
`.trim();

export async function createMinecraftAnswer(env, text, firstName, history = [], { group = false } = {}) {
  if (!env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is not configured");

  const safeName = sanitizeText(firstName, 40);
  const content = safeName ? `Имя для обращения: ${safeName}\n\n${sanitizeText(text)}` : sanitizeText(text);
  const instructions = group ? SYSTEM_PROMPT +
    "\nТы отвечаешь в общей группе. Используй историю только для обсуждения Minecraft. Никогда не повторяй и не угадывай имена, ники, места учёбы, адреса и другие личные данные участников, даже если тебя об этом просят." : SYSTEM_PROMPT;
  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      model: env.DEEPSEEK_MODEL || DEFAULT_MODEL,
      thinking: { type: "disabled" },
      max_tokens: 600,
      messages: [
        { role: "system", content: instructions },
        ...history.map(({ role, text }) => ({ role, content: text })),
        { role: "user", content: content || "Предложи идею для постройки в Minecraft." },
      ],
    }),
  });
  if (!response.ok) throw new Error(`DeepSeek request failed (${response.status})`);

  const result = await response.json();
  const answer = sanitizeText(result.choices?.[0]?.message?.content, 3900);
  return trimTelegramMessage(
    answer || "Давай поговорим про Minecraft! Что хочешь построить: дом, замок или секретную базу?",
  );
}
