import { cleanSourceText, fetchSourceResult, NOT_FOUND, UNAVAILABLE } from "./sources.js";
import { fetchReleaseList, newestInSeries, parseVersion, RELEASES } from "./launcher-releases.js";

const toResult = (release) => ({
  tag: release.tag_name,
  published_at: release.published_at,
  name: cleanSourceText(release.name, 200),
  notes: cleanSourceText(release.body, 1500),
});

export const getLauncherRelease = {
  name: "get_launcher_release",
  description: "Одна версия MC World Launcher: последняя (без tag) или конкретная. Возвращает версию, дату и список изменений. Для «что нового в лаунчере», «что нового в 0.18», «когда вышла версия». tag можно писать как 0.5.0, v0.5.0 или 0.18 (без патча = самый свежий релиз серии 0.18). Для сравнения версий и истории используй list_launcher_releases.",
  parameters: {
    type: "object",
    properties: { tag: { type: "string", maxLength: 40, description: "Версия, например 0.18.1, v0.8.0 или 0.18. Необязательно." } },
    additionalProperties: false,
  },
  availability: { private: true, group: true },
  async handler(env, args) {
    const tag = args.tag?.trim();
    if (!tag) {
      const { status, data } = await fetchSourceResult(env, `${RELEASES}/latest`);
      if (status !== "ok" || typeof data?.tag_name !== "string") return UNAVAILABLE;
      return toResult(data);
    }
    const version = parseVersion(tag);
    if (!version) return { error: "Недопустимая версия. Нужен вид 0.18.1 или 0.18." };
    if (version.patch === null) {
      const list = await fetchReleaseList(env);
      if (list.status !== "ok") return UNAVAILABLE;
      const found = newestInSeries(list.releases, version);
      return found ? toResult(found.item) : NOT_FOUND;
    }
    const { status, data } = await fetchSourceResult(env, `${RELEASES}/tags/v${version.major}.${version.minor}.${version.patch}`);
    if (status === "not_found") return NOT_FOUND;
    if (status !== "ok" || typeof data?.tag_name !== "string") return UNAVAILABLE;
    return toResult(data);
  },
};
