import install from "../kb/launcher/install.md";
import play from "../kb/launcher/play.md";
import mods from "../kb/launcher/mods.md";
import troubleshooting from "../kb/launcher/troubleshooting.md";
import workshop from "../kb/site/workshop.md";
import profile from "../kb/site/profile.md";
import browserPlay from "../kb/site/browser-play.md";

const topics = [
  ["launcher", install, /установ|скача|windows|macos|макбук|вход|войти|ник/u],
  ["launcher", play, /игра|игру|запус|сервер|спит|просну|сборк/u],
  ["launcher", mods, /мод[ыаов ]|каталог|fabric|шейдер|ресурс.?пак|датапак|пак мастерск/u],
  ["launcher", troubleshooting, /ошибк|не (?:скача|откры|работ|запус|нашли)|интернет|места|wifi|wi-fi|java/u],
  ["site", workshop, /мастерск|текстур|пластин|картин|предмет|набор|датапак|ресурс.?пак/u],
  ["site", profile, /профил|гардероб|плащ|скин|ник/u],
  ["site", browserPlay, /mc world play|браузер|singleplayer|сохран/u],
].map(([project, markdown, keywords]) => ({
  project, keywords, chunks: markdown.replace(/^---\n[\s\S]*?\n---\n/, "").trim().split(/\n\n+/),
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
      return keywords.test(query) && (inProject || wardrobe && keywords.test("гардероб"));
    })
    .flatMap(({ chunks: [heading, ...paragraphs] }) => paragraphs.map((body) => {
      const match = [...terms(body)];
      const score = words.filter((word) => match.some((term) => term.startsWith(word.slice(0, -1)))).length;
      return { chunk: heading + "\n" + body, score };
    }))
    .sort((left, right) => right.score - left.score)
    .slice(0, 4);
  return { aboutProduct, chunks: results.map(({ chunk }) => chunk) };
}
