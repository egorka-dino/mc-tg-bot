// Shared read-only fetching for external release sources: host allowlist,
// timeout, size cap and Cloudflare Cache API (not KV) so sources are hit rarely.
const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 5000;
export const CACHE_TTL_SECONDS = 20 * 60;
export const UNAVAILABLE = { error: "Источник недоступен. Скажи, что сейчас не можешь это проверить." };
export const NOT_FOUND = { error: "Такого релиза нет в списке. Честно скажи, что такой версии не нашёл, и не придумывай её изменения." };

const ALLOWED = [
  { host: "launchermeta.mojang.com", path: /^\/mc\/game\/version_manifest_v2\.json$/ },
  { host: "launchercontent.mojang.com", path: /^\/v2\/(?:javaPatchNotes|javaPatchNotes\/[A-Za-z0-9._-]{1,60})\.json$/ },
  { host: "api.github.com", path: /^\/repos\/egorka-dino\/mc-world-launcher\/releases\/(?:latest|tags\/[A-Za-z0-9._-]{1,40})$/ },
  // The only query string allowed: the whole release list in one request.
  { host: "api.github.com", path: /^\/repos\/egorka-dino\/mc-world-launcher\/releases$/, search: "?per_page=100" },
];

export function isAllowedUrl(href) {
  try {
    const url = new URL(href);
    return url.protocol === "https:" && !url.username && !url.port && !url.hash
      && ALLOWED.some(({ host, path, search = "" }) => url.hostname === host && path.test(url.pathname) && url.search === search);
  } catch {
    return false;
  }
}

async function readLimited(response) {
  if (Number(response.headers.get("Content-Length")) > MAX_BYTES) throw new Error("too large");
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error("too large"); }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

// Returns { status: "ok", data } | { status: "not_found" } | { status: "unavailable" }.
// Only a real 404 is "not_found"; network errors, 5xx, rate limits and bad bodies are "unavailable".
export async function fetchSourceResult(env, href) {
  if (!isAllowedUrl(href)) return { status: "unavailable" };
  const key = new Request(href);
  const cache = globalThis.caches?.default;
  try {
    const hit = await cache?.match(key);
    if (hit) return { status: "ok", data: JSON.parse(await readLimited(hit)) };
  } catch { /* a broken cache entry is treated as a miss */ }
  try {
    const headers = { Accept: "application/json", "User-Agent": "mc-tg-bot" };
    if (new URL(href).hostname === "api.github.com") {
      headers.Accept = "application/vnd.github+json";
      if (env.GITHUB_READ_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_READ_TOKEN}`;
    }
    const response = await fetch(href, { method: "GET", headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 404) return { status: "not_found" };
    if (!response.ok) return { status: "unavailable" };
    const text = await readLimited(response);
    const data = JSON.parse(text);
    try {
      await cache?.put(key, new Response(text, {
        headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}` },
      }));
    } catch { /* caching is best effort */ }
    return { status: "ok", data };
  } catch {
    return { status: "unavailable" };
  }
}

// Returns parsed JSON or null when the source cannot be read.
export async function fetchSourceJson(env, href) {
  const result = await fetchSourceResult(env, href);
  return result.status === "ok" ? result.data : null;
}

// Turns source HTML/markdown into plain bounded text without links or images.
export function cleanSourceText(input, maxLength = 1500) {
  if (typeof input !== "string") return "";
  return input
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|h\d|li|ul|ol|div|tr)>|<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&")
    // GitHub auto-generated notes: drop the header, authors and the changelog link line.
    .replace(/^\s*\*{0,2}Full Changelog\*{0,2}:.*$/gim, "")
    .replace(/^\s*#+\s*What'?s Changed\s*$/gim, "")
    .replace(/\s+by @[\w-]+(?:\s+in\s+\S+)?/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+|www\.\S+/gi, "")
    .replace(/[\r\t ]+/g, " ")
    .replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLength);
}
