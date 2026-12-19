// Grammatical words and question framing shared by all projects.
const stopWords = new Set("а без бы быть в ведь во вот где да для до его ее если еще же за и из или как какая какие какой когда ли меня мне могу может могут можно мой мы на надо не него нет ну о об он она они от по под после постоянно почему при привет приветик приходится приходилось просто про расскажи расскажите скажи скажите подскажи подскажите помоги помогите здравствуй здравствуйте салют с со сам сама само сами так там то тут у уже что чтобы это я есть чем куда пожалуйста нужно хочу пишет через".split(" "));
const endings = /(?:иями|ями|ами|ого|ему|ому|ыми|ими|ения|ению|енный|аться|яться|иться|лись|лась|лось|овать|евать|ывать|ивать|ать|ять|ить|ает|яет|ует|ешь|ишь|ите|йте|уется|ется|ются|ится|али|яли|или|ала|ила|ало|ило|ался|ился|ись|иям|иях|ием|ией|ия|ию|ие|уй|ов|ев|ам|ям|ах|ях|ой|ей|ом|ем|ий|ый|ая|яя|ое|ее|ые|ую|юю|а|я|ы|и|у|ю|е|о)$/u;

export function normalize(text) {
  return text.toLowerCase().replace(/ё/g, "е")
    .replace(/(?<![\p{L}\p{N}])(?:mc[\s-]*world|м[сc][\s-]*ворлд)(?![\p{L}\p{N}])/gu, "mc world");
}

export const MC_WORLD_ACCOUNT = /(?<![\p{L}\p{N}])(?:через|аккаунт\p{L}*)\s+mc world(?![\p{L}\p{N}])/gu;
export const RELEASE_NOTES = /(?<![\p{L}\p{N}])(?:что (?:нового|изменилось|добавили)|(?:список|истори[яию]) изменений|чейнджлог|changelog)(?![\p{L}\p{N}])/gu;

function words(text) {
  return normalize(text)
    .replace(/\bwi[ -]?fi\b/g, "wifi")
    .replace(/вай[ -]?фай/gu, "wifi")
    .replace(/(?<![\p{L}\p{N}])[bб][eе][dд][rр][oо][cс]?[kк](?:[ -]издание)?(?![\p{L}\p{N}])/gu, "bedrock")
    .replace(/(?<![\p{L}\p{N}])(?:[mм][aа][cс](?:os|ос)?|мак(?:ос|е|а|бук\p{L}*)?)(?![\p{L}\p{N}])/gu, "mac")
    .replace(MC_WORLD_ACCOUNT, " аккаунтmcworld ")
    .replace(RELEASE_NOTES, "релизноты")
    .replace(/(?<![\p{L}\p{N}])последн\p{L}*\s+верси\p{L}*/gu, "версия")
    .replace(/(?<![\p{L}\p{N}])(?:не|перестал[аио]?)\s+(?:запус|откры|работ)\p{L}*/gu, " сбой ")
    .replace(/(?<![\p{L}\p{N}])(?:скач|загруз|установ|поставить|поставь)\p{L}*/gu, " загрузка ")
    .replace(/(?<![\p{L}\p{N}])откр(?:ы|о)\p{L}*/gu, " открыть ")
    .replace(/(?<![\p{L}\p{N}])(?:вход|войти|подключ|авториз|залогин|логин)\p{L}*/gu, " вход ")
    .replace(/(?<![\p{L}\p{N}])(?:авто)?обнов\p{L}*/gu, " обновление ")
    .replace(/(?<![\p{L}\p{N}])(?:смен|поменя|измен)\p{L}*/gu, " изменить ")
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

function stemWord(word) {
  if (word.length < 2 || stopWords.has(word) || /^\d+$/.test(word)) return "";
  const stem = word.replace(endings, "");
  return stem.length >= 3 ? stem : word;
}

export function tokenize(text) {
  return words(text).map(stemWord).filter(Boolean);
}

const cyrillic = "авекмнорстухіјѕ";
const latin = "abekmhopctyxijs";

function convertLookalikes(word, from, to) {
  return word.replace(/./gu, (letter) => to[from.indexOf(letter)] ?? letter);
}

export function queryTermGroups(text) {
  const groups = new Map();
  for (const word of words(text)) {
    const term = stemWord(word);
    if (!term) continue;
    if (!groups.has(term)) groups.set(term, new Set([term]));
    if (!/\p{Script=Latin}/u.test(word) || !/\p{Script=Cyrillic}/u.test(word)) continue;
    const forms = groups.get(term);
    for (const variant of [convertLookalikes(word, cyrillic, latin), convertLookalikes(word, latin, cyrillic)]) {
      for (const token of tokenize(variant)) forms.add(token);
    }
  }
  return [...groups];
}
