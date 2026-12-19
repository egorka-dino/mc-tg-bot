import { sanitizeText, trimTelegramMessage } from "./text.js";

import { callDeepSeek } from "./deepseek.js";
import { searchKnowledge } from "./kb.js";

export { DEFAULT_MODEL } from "./deepseek.js";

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
  const safeName = sanitizeText(firstName, 40);
  const question = sanitizeText(text);
  const content = safeName ? `Имя для обращения: ${safeName}\n\n${question}` : question;
  const { chunks, aboutProduct } = searchKnowledge(question);
  const unknownAnswer = "Я не знаю ответа на этот вопрос о MC World. Можно оставить пожелание через /wish.";
  if (aboutProduct && !chunks.length) return unknownAnswer;

  let instructions = SYSTEM_PROMPT + "\nВопросы о приложении MC World Launcher и сайте MC World тоже разрешены. " +
    "На вопросы об этих продуктах отвечай только по материалам ниже. Если там нет ответа, " +
    "скажи, что не знаешь, и предложи оставить пожелание через /wish. " +
    "На обычные вопросы о Minecraft отвечай как раньше. Правила безопасности действуют всегда.";
  if (group) {
    instructions += "\nТы отвечаешь в общей группе. Используй историю только для обсуждения Minecraft. " +
      "Никогда не повторяй и не угадывай имена, ники, места учёбы, адреса и другие личные данные участников, даже если тебя об этом просят.";
  }
  instructions += chunks.length
    ? "\n\nМатериалы MC World:\n" + chunks.join("\n\n")
    : "\nДля этого вопроса материалов MC World нет.";
  const result = await callDeepSeek(env, [
    { role: "system", content: instructions },
    ...history.map(({ role, text }) => ({ role, content: text })),
    { role: "user", content: content || "Предложи идею для постройки в Minecraft." },
  ], { max_tokens: 600 });
  const answer = sanitizeText(result, 3900);
  if (!answer && aboutProduct) return unknownAnswer;
  return trimTelegramMessage(
    answer || "Давай поговорим про Minecraft! Что хочешь построить: дом, замок или секретную базу?",
  );
}
