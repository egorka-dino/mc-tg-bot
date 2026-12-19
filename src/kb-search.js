import { normalize, queryTermGroups, tokenize } from "./kb-terms.js";

export const MAX_CONTEXT_LENGTH = 2_500;
const MAX_CHUNKS = 4;
const PROJECT_BOOST = 1.2;
const PRODUCT_WORDS = /(?<![\p{L}\p{N}])(?:mc[\s-]*world|launcher|лаунчер\p{L}*|сайт\p{L}*)(?![\p{L}\p{N}])/gu;
const PRODUCT_AREAS = /(?<![\p{L}\p{N}])(?:мастерск\p{L}*|гардероб\p{L}*)(?![\p{L}\p{N}])/u;
const COMMON_ACTIONS = new Set(tokenize("загрузка играть открыть войти сделать выбрать нажать найти изменить"));
const GAME_NAMES = new Set(tokenize("Minecraft майнкрафт Java Edition"));
const [download] = tokenize("загрузка");
const EMPTY_RESULT = { aboutProduct: false, chunks: [] };

function oneEditAway(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  let start = 0;
  while (left[start] === right[start] && start < left.length) start++;
  if (left.length === right.length) {
    return left.slice(start + 1) === right.slice(start + 1)
      || left[start] === right[start + 1] && left[start + 1] === right[start]
        && left.slice(start + 2) === right.slice(start + 2);
  }
  const [short, long] = left.length < right.length ? [left, right] : [right, left];
  return short.slice(start) === long.slice(start + 1);
}

function termSimilarity(query, term) {
  if (query === term) return 1;
  if (Math.min(query.length, term.length) < 4) return 0;
  if (oneEditAway(query, term)) return 0.8;
  // Allow an extra ending when one stem is a sufficiently long prefix of the other.
  if (Math.abs(query.length - term.length) <= 3 && (query.startsWith(term) || term.startsWith(query))) return 0.65;
  return 0;
}

export function createKnowledgeSearch({ documents, chunks, averageLength, postings }) {
  const prefixes = new Map();
  for (const word of Object.keys(postings)) {
    const prefix = word.slice(0, 2);
    if (!prefixes.has(prefix)) prefixes.set(prefix, []);
    prefixes.get(prefix).push(word);
  }

  return function searchKnowledge(text) {
    const query = normalize(text);
    const productWords = query.match(PRODUCT_WORDS) ?? [];
    const launcher = productWords.some((word) => word === "launcher" || word.startsWith("лаунчер"));
    const site = productWords.some((word) => word.startsWith("сайт"));
    const explicit = productWords.length > 0 || PRODUCT_AREAS.test(query);
    const project = launcher === site ? "" : launcher ? "launcher/" : "site/";
    const terms = queryTermGroups(query.replace(PRODUCT_WORDS, " ")).slice(0, 32);
    if (!terms.length) return explicit ? { aboutProduct: true, chunks: [] } : EMPTY_RESULT;
    const meaningfulTerms = terms.filter(([term]) => !COMMON_ACTIONS.has(term)).length;

    const candidates = new Map();
    for (const [queryTerm, forms] of terms) {
      const byChunk = new Map();
      const similarities = new Map();
      for (const form of forms) {
        const words = form.length < 4 ? [form] : prefixes.get(form.slice(0, 2)) ?? [];
        for (const word of words) {
          const similarity = termSimilarity(form, word);
          if (similarity > (similarities.get(word) ?? 0)) similarities.set(word, similarity);
        }
      }
      for (const [term, similarity] of similarities) {
        if (!Object.hasOwn(postings, term)) continue;
        const row = postings[term];
        const frequency = row.length / 3;
        const idf = Math.log1p((chunks.length - frequency + 0.5) / (frequency + 0.5));
        for (let i = 0; i < row.length; i += 3) {
          const [id, count, heading] = [row[i], row[i + 1], row[i + 2]];
          const length = chunks[id][3];
          const tf = count + 1.8 * heading;
          const bm25 = idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / (averageLength || 1)));
          const score = bm25 * similarity;
          const previous = byChunk.get(id);
          if (!previous || score > previous.score) byChunk.set(id, { score, term, similarity, heading });
        }
      }

      for (const [id, hit] of byChunk) {
        if (!candidates.has(id)) candidates.set(id, new Map());
        const matches = candidates.get(id);
        // Two query variants matching a single indexed word count as one piece of evidence.
        const previous = matches.get(hit.term);
        if (!previous || hit.score > previous.score) matches.set(hit.term, { ...hit, queryTerm });
      }
    }

    const ranked = [];
    for (const [id, matches] of candidates) {
      const hits = [...matches.values()];
      const meaningful = hits.filter(({ queryTerm }) => !COMMON_ACTIONS.has(queryTerm));
      const score = hits.reduce((sum, hit) => sum + hit.score, 0) * (chunks[id][4] ? 1.2 : 1);
      if (meaningful.length < meaningfulTerms * 0.8) continue;
      const downloadHeading = terms.length === 1 && terms[0][0] === download && hits[0].heading;
      if (explicit) {
        if ((!meaningful.length && !downloadHeading) || score < 0.7) continue;
      } else {
        const distinct = meaningful.filter(({ queryTerm }) => !GAME_NAMES.has(queryTerm));
        if (distinct.length < 2 || !distinct.some(({ similarity }) => similarity === 1) || score < 3.2) continue;
      }
      const path = documents[chunks[id][0]][0];
      ranked.push({ id, score: project && path.startsWith(project) ? score * PROJECT_BOOST : score });
    }
    ranked.sort((a, b) => b.score - a.score || a.id - b.id);

    const results = [];
    let remaining = MAX_CONTEXT_LENGTH;
    for (const { id } of ranked) {
      const [documentId, section, body] = chunks[id];
      const [path, title] = documents[documentId];
      const label = path.startsWith("launcher/") ? "Лаунчер" : "Сайт";
      const passage = `[${label}] ${title}${section ? "\n" + section : ""}\n${body}`;
      const cost = passage.length + (results.length ? 2 : 0);
      if (cost > remaining) continue;
      results.push(passage);
      remaining -= cost;
      if (results.length === MAX_CHUNKS) break;
    }
    return { aboutProduct: explicit || results.length > 0, chunks: results };
  };
}
