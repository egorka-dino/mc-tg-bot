import { cleanSourceText, UNAVAILABLE } from "./sources.js";
import { compareVersions, fetchReleaseList, newestInSeries, parseVersion } from "./launcher-releases.js";

const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 12;
const SUMMARY_CHARS = 300;
const TOTAL_CHARS = 4000;

// With a query the summary starts at the first line that mentions it.
function summarize(body, query) {
  let text = cleanSourceText(body, 2000);
  if (query) {
    const lines = text.split("\n");
    const at = lines.findIndex((line) => line.toLowerCase().includes(query));
    text = lines.slice(Math.max(at, 0)).join("\n");
  }
  text = text.split("\n").map((line) => line.replace(/^\s*(?:#+|[-*•])\s*/, "").trim()).filter(Boolean).join("; ");
  if (text.length <= SUMMARY_CHARS) return text;
  const cut = text.slice(0, SUMMARY_CHARS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), SUMMARY_CHARS - 40))}…`;
}

export const listLauncherReleases = {
  name: "list_launcher_releases",
  description: "История и сравнение версий MC World Launcher: несколько релизов сразу, от новых к старым, с тегом, датой и коротким резюме. since = «что нового по сравнению с 0.8.0» (все релизы новее этой версии), until = верхняя граница включительно, query = слово для поиска по текстам релизов («в какой версии появился гардероб»; тогда релизы идут от старых к новым, первый из них и есть появление), limit = сколько показать (до 12). Версии можно писать как 0.8.0 или 0.18. Для подробностей одной версии используй get_launcher_release.",
  parameters: {
    type: "object",
    properties: {
      since: { type: "string", maxLength: 40, description: "Показать релизы новее этой версии, например 0.8.0." },
      until: { type: "string", maxLength: 40, description: "Не новее этой версии включительно, например 0.12." },
      query: { type: "string", maxLength: 40, description: "Слово или фраза, которую ищем в текстах релизов, например гардероб." },
      limit: { type: "string", maxLength: 3, description: "Сколько релизов показать, от 1 до 12. По умолчанию 8." },
    },
    additionalProperties: false,
  },
  availability: { private: true, group: true },
  async handler(env, args) {
    const since = args.since?.trim() ? parseVersion(args.since) : null;
    const until = args.until?.trim() ? parseVersion(args.until) : null;
    if ((args.since?.trim() && !since) || (args.until?.trim() && !until)) return { error: "Недопустимая версия. Нужен вид 0.8.0 или 0.8." };
    if (args.limit !== undefined && !/^\d{1,2}$/.test(args.limit.trim())) return { error: "Недопустимый limit." };
    const query = args.query?.trim().toLowerCase() ?? "";
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number(args.limit?.trim() || DEFAULT_LIMIT)));

    const list = await fetchReleaseList(env);
    if (list.status !== "ok") return UNAVAILABLE;
    // A version without a patch stands for the newest release of its series.
    const bound = (version) => (version.patch === null ? newestInSeries(list.releases, version)?.version ?? { ...version, patch: 0 } : version);
    const sinceVersion = since && bound(since);
    const untilVersion = until && bound(until);
    const matching = list.releases.filter(({ version }) =>
      (!sinceVersion || compareVersions(version, sinceVersion) > 0) && (!untilVersion || compareVersions(version, untilVersion) <= 0));

    // A text search lists the oldest hits first: the first one is where the feature appeared.
    const hits = query ? matching.filter(({ item }) => cleanSourceText(item.body, 2000).toLowerCase().includes(query)).reverse() : matching;
    const releases = [];
    let used = 0;
    for (const { item } of hits.slice(0, limit)) {
      const summary = summarize(item.body, query);
      if (releases.length && used + summary.length > TOTAL_CHARS) break;
      used += summary.length;
      releases.push({ tag: item.tag_name, published_at: item.published_at, summary });
    }
    const result = { total_in_range: hits.length, shown: releases.length, order: query ? "от старых к новым" : "от новых к старым", releases };
    if (releases.length < hits.length) {
      result.note = `Показаны только ${query ? "самые ранние" : "последние"} ${releases.length} из ${hits.length}. Скажи об этом и предложи уточнить диапазон версий.`;
    }
    if (!hits.length) result.note = query ? "В текстах релизов этого слова нет. Не утверждай, что функции нет: просто нет записи в релизах." : "В этом диапазоне релизов нет.";
    return result;
  },
};
