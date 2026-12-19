import { cleanSourceText, fetchSourceJson, UNAVAILABLE } from "./sources.js";

const LIST = "https://launchercontent.mojang.com/v2/javaPatchNotes.json";
const CONTENT_PATH = /^javaPatchNotes\/[A-Za-z0-9._-]{1,60}\.json$/;

export const getMinecraftPatchNotes = {
  name: "get_minecraft_patch_notes",
  description: "Заметки об обновлениях Minecraft: Java Edition (на английском): версия, тип, дата, краткий текст и основной текст. Без version возвращает последние записи. Вызывай для вопросов «что нового в Minecraft».",
  parameters: {
    type: "object",
    properties: {
      version: { type: "string", maxLength: 40, description: "Точная версия, например 26.4.1. Необязательно." },
      limit: { type: "string", enum: ["1", "2", "3"], description: "Сколько последних записей вернуть, по умолчанию 1." },
    },
    additionalProperties: false,
  },
  availability: { private: true, group: true },
  async handler(env, args) {
    const list = await fetchSourceJson(env, LIST);
    if (!Array.isArray(list?.entries)) return UNAVAILABLE;
    const limit = Number(args.limit ?? 1);
    let entries = list.entries.filter((entry) => entry && typeof entry.version === "string");
    if (args.version) entries = entries.filter(({ version }) => version === args.version.trim());
    else entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    entries = entries.slice(0, limit);
    if (!entries.length) return { notes: [], message: "Такой версии в заметках нет." };
    const notes = await Promise.all(entries.map(async (entry) => {
      const content = CONTENT_PATH.test(entry.contentPath ?? "")
        ? await fetchSourceJson(env, `https://launchercontent.mojang.com/v2/${entry.contentPath}`) : null;
      return {
        version: entry.version, type: entry.type, date: entry.date,
        short_text: cleanSourceText(entry.shortText, 400),
        text: cleanSourceText(content?.body, 1500) || undefined,
      };
    }));
    return { notes };
  },
};
