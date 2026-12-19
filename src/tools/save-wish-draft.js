import { MAX_WISH_LENGTH } from "../text.js";
import { saveSanitizedWishDraft } from "../wishes.js";

export const saveWishDraft = {
  name: "save_wish_draft",
  description: "Сохраняет приватный черновик только для явной просьбы добавить функцию или исправить сбой MC World. Не публикует его. Вопрос о наличии функции и обычная просьба помочь не считаются пожеланием.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", maxLength: 120, description: "Короткий заголовок без личных данных." },
      summary: { type: "string", maxLength: MAX_WISH_LENGTH, description: "Описание только пожелания из текущей реплики, без личных данных." },
      project: { type: "string", enum: ["launcher", "site", "unknown"] },
    },
    required: ["title", "summary", "project"],
    additionalProperties: false,
  },
  writes: true,
  availability: { private: true, group: true },
  async handler(env, args, context) {
    if (context.wishSaved) return { saved: true };
    context.wishSaved = await saveSanitizedWishDraft(env, args, context.sender);
    return { saved: context.wishSaved };
  },
};
