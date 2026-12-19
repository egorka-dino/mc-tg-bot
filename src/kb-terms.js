// Grammatical words and question framing shared by all projects.
const stopWords = new Set("а без бы в во вот где для до его ее если еще же за и из или как какая какие какой когда ли мне можно мой мы на надо не него нет ну о об он она они от по под после почему при про с со там то тут у уже что чтобы это я есть чем куда пожалуйста нужно хочу пишет".split(" "));
const endings = /(?:иями|ями|ами|ого|ему|ому|ыми|ими|ения|ению|енный|аться|яться|иться|лись|лась|лось|овать|евать|ывать|ивать|ать|ять|ить|ает|яет|ует|ешь|ишь|ите|йте|уется|ется|ются|ится|али|яли|или|ала|ила|ало|ило|ался|ился|ись|иям|иях|ием|ией|ия|ию|ие|уй|ов|ев|ам|ям|ах|ях|ой|ей|ом|ем|ий|ый|ая|яя|ое|ее|ые|ую|юю|а|я|ы|и|у|ю|е|о)$/u;

export function normalize(text) {
  return text.toLowerCase().replace(/ё/g, "е");
}

function words(text) {
  return normalize(text)
    .replace(/\bwi[ -]?fi\b/g, "wifi")
    .replace(/вай[ -]?фай/gu, "wifi")
    .replace(/(?<![\p{L}\p{N}])[bб][eе][dд][rр][oо][cс]?[kк](?:[ -]издание)?(?![\p{L}\p{N}])/gu, "bedrock")
    .replace(/(?<![\p{L}\p{N}])мак(?![\p{L}\p{N}])/gu, "mac")
    .replace(/(?<![\p{L}\p{N}])(?:не|перестал[аио]?)\s+(?:запус|откры|работ)\p{L}*/gu, " сбой ")
    .replace(/(?<![\p{L}\p{N}])(?:скач|загруз|установ)\p{L}*/gu, " загрузка ")
    .replace(/(?<![\p{L}\p{N}])(?:вход|войти|подключ)\p{L}*/gu, " вход ")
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
