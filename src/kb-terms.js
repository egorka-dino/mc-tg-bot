// Grammatical words and question framing shared by all projects.
const stopWords = new Set("а без бы в во вот где для до его ее если еще же за и из или как какая какие какой когда ли мне можно мой мы на надо не него нет ну о об он она они от по под после почему при про с со там то тут у уже что чтобы это я есть чем куда пожалуйста нужно хочу пишет".split(" "));
const endings = /(?:иями|ями|ами|ого|ему|ому|ыми|ими|ения|ению|енный|аться|яться|иться|лись|лась|лось|овать|евать|ывать|ивать|ать|ять|ить|ает|яет|ует|ешь|ишь|ите|йте|уется|ется|ются|ится|али|яли|или|ала|ила|ало|ило|ался|ился|ись|иям|иях|ием|ией|ия|ию|ие|уй|ов|ев|ам|ям|ах|ях|ой|ей|ом|ем|ий|ый|ая|яя|ое|ее|ые|ую|юю|а|я|ы|и|у|ю|е|о)$/u;

export function normalize(text) {
  return text.toLowerCase().replace(/ё/g, "е");
}

// Synonyms describe player actions. Keep project names and article topics out of this list.
export function tokenize(text) {
  const words = normalize(text)
    .replace(/\bwi[ -]?fi\b/g, "wifi")
    .replace(/вай[ -]?фай/gu, "wifi")
    .replace(/(?<![\p{L}\p{N}])(?:не|перестал[аио]?)\s+(?:запус|откры|работ)\p{L}*/gu, " сбой ")
    .replace(/(?<![\p{L}\p{N}])(?:скач|загруз|установ)\p{L}*/gu, " загрузка ")
    .replace(/(?<![\p{L}\p{N}])(?:вход|войти|подключ)\p{L}*/gu, " вход ")
    .replace(/(?<![\p{L}\p{N}])(?:смен|поменя|измен)\p{L}*/gu, " изменить ")
    .match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.filter((word) => word.length >= 2 && !stopWords.has(word) && !/^\d+$/.test(word)).map((word) => {
    const stem = word.replace(endings, "");
    return stem.length >= 3 ? stem : word;
  });
}
