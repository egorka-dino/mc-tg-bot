import index from "../kb/search-index.js";
import { createKnowledgeSearch } from "./kb-search.js";

export const searchKnowledge = createKnowledgeSearch(index);
export const knowledgeTopics = index.topics;
