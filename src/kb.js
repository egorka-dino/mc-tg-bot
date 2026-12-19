import articles from "../kb/articles.js";

const aliases = new Map([
  ["launcher/install.md", /установ|скача|windows|macos|макбук|вход|войти|ник/u],
  ["launcher/play.md", /игра|игру|запус|сервер|спит|просну|сборк/u],
  ["launcher/mods.md", /мод[ыаов ]|каталог|fabric|шейдер|ресурс.?пак|датапак|пак мастерск/u],
  ["launcher/troubleshooting.md", /ошибк|не (?:скача|откры|работ|запус|нашли)|интернет|места|wifi|wi-fi|java/u],
  ["site/workshop.md", /мастерск|текстур|пластин|картин|предмет|набор|датапак|ресурс.?пак/u],
  ["site/profile.md", /профил|гардероб|плащ|скин|ник/u],
  ["site/browser-play.md", /mc world play|браузер|singleplayer|сохран/u],
]);
const topics = articles.map(([path, markdown]) => ({
  project: path.split("/")[0],
  keywords: aliases.get(path),
  chunks: markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim().split(/\r?\n(?:\r?\n)+/),
}));

function terms(value) {
  return new Set(value.toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu)
    ?.filter((word) => word.length >= 4) || []);
}

export function searchKnowledge(text) {
  const query = text.toLowerCase().replace(/ё/g, "е");
  const launcher = /лаунчер|launcher/u.test(query);
  const site = /сайт|мастерск|mc world play|игр\S* в браузер/u.test(query);
  const aboutProduct = launcher || site || /mc\s*world|гардероб/u.test(query);
  if (!aboutProduct) return { aboutProduct, chunks: [] };

  const projectFilter = launcher === site ? null : launcher ? "launcher" : "site";
  const wardrobe = /гардероб/u.test(query);
  const words = [...terms(query.replace(/mc\s*world|лаунчер\p{L}*|launcher/gu, ""))];
  const results = topics
    .filter(({ project, keywords }) => {
      const inProject = !projectFilter || project === projectFilter;
      return inProject || wardrobe && keywords?.test("гардероб");
    })
    .flatMap(({ keywords, chunks: [heading, ...paragraphs] }) => paragraphs.map((body) => {
      const match = [...terms(keywords ? body : heading + " " + body)];
      const score = words.filter((word) => match.some((term) => term.startsWith(word.slice(0, -1)))).length;
      return { chunk: heading + "\n" + body, score, relevant: keywords?.test(query) ?? score > 0 };
    }))
    .filter(({ relevant }) => relevant)
    .sort((left, right) => right.score - left.score)
    .slice(0, 4);
  return { aboutProduct, chunks: results.map(({ chunk }) => chunk) };
}
