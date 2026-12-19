import { cleanSourceText, fetchSourceJson, UNAVAILABLE } from "./sources.js";

const RELEASES = "https://api.github.com/repos/egorka-dino/mc-world-launcher/releases";

export const getLauncherRelease = {
  name: "get_launcher_release",
  description: "Последний релиз MC World Launcher (или релиз по тегу): версия, дата и список изменений. Вызывай для вопросов «что нового в лаунчере» и «когда вышла последняя версия лаунчера».",
  parameters: {
    type: "object",
    properties: { tag: { type: "string", maxLength: 40, description: "Тег релиза, например v0.18.1. Необязательно." } },
    additionalProperties: false,
  },
  availability: { private: true, group: true },
  async handler(env, args) {
    const tag = args.tag?.trim();
    if (tag && !/^[A-Za-z0-9._-]{1,40}$/.test(tag)) return { error: "Недопустимый тег." };
    const release = await fetchSourceJson(env, tag ? `${RELEASES}/tags/${tag}` : `${RELEASES}/latest`);
    if (!release || typeof release.tag_name !== "string") return UNAVAILABLE;
    return {
      tag: release.tag_name,
      published_at: release.published_at,
      name: cleanSourceText(release.name, 200),
      notes: cleanSourceText(release.body, 1500),
    };
  },
};
