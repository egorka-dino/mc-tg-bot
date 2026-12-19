import { searchKnowledge } from "../kb.js";
import { mergeKnowledgeResults } from "../kb-search.js";
import { MAX_INPUT_LENGTH, sanitizeGroupText } from "../text.js";

export const searchKnowledgeBase = {
  name: "search_knowledge_base",
  description: "Ищет статьи справки MC World и MC World Launcher. Передавай ключевые слова и исходный вопрос. Для повторного поиска подбери другие ключевые слова.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", maxLength: 200, description: "Ключевые слова по оглавлению и словарю." },
      question: { type: "string", maxLength: MAX_INPUT_LENGTH, description: "Исходный вопрос игрока." },
      project: { type: "string", enum: ["launcher", "site", "both"], description: "Предпочтительный проект." },
    },
    anyOf: [{ required: ["query"] }, { required: ["question"] }],
    additionalProperties: false,
  },
  availability: { private: true, group: true },
  handler(_env, args, { sender }) {
    const query = sanitizeGroupText(args.query, sender, 200);
    const question = sanitizeGroupText(args.question, sender);
    if (!query && !question) return { error: "Нужны ключевые слова или исходный вопрос." };
    const preferredProject = args.project === "both" ? "" : args.project;
    const options = { wide: true, preferredProject };
    const rewritten = query ? searchKnowledge(query, options).chunks : [];
    const original = question ? searchKnowledge(question, options).chunks : [];
    const passages = mergeKnowledgeResults(rewritten, original);
    return passages.length ? { passages } : { passages, message: "Ничего не найдено." };
  },
};
