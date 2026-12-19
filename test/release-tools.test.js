import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { availableTools, runTool } from "../src/tools/index.js";
import { cleanSourceText, isAllowedUrl } from "../src/tools/sources.js";

const realFetch = globalThis.fetch;
const realCaches = globalThis.caches;
let calls;
let routes;

beforeEach(() => {
  calls = [];
  routes = {};
  const store = new Map();
  globalThis.caches = { default: {
    async match(request) { return store.get(request.url)?.clone(); },
    async put(request, response) { store.set(request.url, response); },
  } };
  globalThis.fetch = async (href, init) => {
    calls.push({ href, init });
    const route = routes[href];
    if (!route) throw new Error("unexpected host");
    return typeof route === "function" ? route() : Response.json(route);
  };
});
afterEach(() => { globalThis.fetch = realFetch; globalThis.caches = realCaches; });

const tool = (name, chat = "private") => availableTools(chat).find((item) => item.name === name);
const call = (name, args = {}, env = {}, chat) => runTool(env, tool(name, chat), JSON.stringify(args), {});
const MANIFEST = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";
const PATCH_LIST = "https://launchercontent.mojang.com/v2/javaPatchNotes.json";
const LIST = "https://api.github.com/repos/egorka-dino/mc-world-launcher/releases?per_page=100";
const TAG = (v) => `https://api.github.com/repos/egorka-dino/mc-world-launcher/releases/tags/${v}`;
const LAUNCHER = "https://api.github.com/repos/egorka-dino/mc-world-launcher/releases/latest";

test("tools are available in private chats and groups", () => {
  for (const name of ["get_minecraft_versions", "get_minecraft_patch_notes", "get_launcher_release", "list_launcher_releases"]) {
    assert.ok(tool(name, "private") && tool(name, "group"), name);
  }
});

test("get_minecraft_versions returns latest versions and a short list", async () => {
  const versions = Array.from({ length: 30 }, (_, i) => ({
    id: i % 2 ? `26.${i}` : `26.${i}-snapshot-1`, type: i % 2 ? "release" : "snapshot",
    releaseTime: `2026-12-${String(30 - i).padStart(2, "0")}T00:00:00+00:00`, url: "https://piston-meta.mojang.com/x", sha1: "x",
  }));
  routes[MANIFEST] = { latest: { release: "26.1", snapshot: "26.0-snapshot-1" }, versions };
  const result = await call("get_minecraft_versions");
  assert.equal(result.latest_release.id, "26.1");
  assert.equal(result.latest_snapshot.id, "26.0-snapshot-1");
  assert.equal(result.recent_releases.length, 5);
  assert.equal(result.recent_snapshots.length, 5);
  assert.doesNotMatch(JSON.stringify(result), /piston-meta|sha1|https?:/);
  assert.equal(calls[0].init.method, "GET");
});

test("get_minecraft_patch_notes cleans HTML, drops links and limits length", async () => {
  routes[PATCH_LIST] = { entries: [
    { version: "26.4.1", type: "release", date: "2026-12-17T14:36:40.000Z", shortText: "Short <b>text</b>", contentPath: "javaPatchNotes/26-4-1.json", image: { url: "/img.jpg" } },
    { version: "26.4", type: "release", date: "2026-12-08T09:55:40.000Z", shortText: "Older", contentPath: "javaPatchNotes/26-4.json" },
  ] };
  routes["https://launchercontent.mojang.com/v2/javaPatchNotes/26-4-1.json"] = {
    body: `<h1>Changes</h1><ul><li>Fixed &amp; crashes<li><a href=https://bugs.mojang.com/x>MC-1</a> rain</ul><img src=https://evil/x.png><script>alert(1)</script>${"<p>long</p>".repeat(500)}`,
  };
  const result = await call("get_minecraft_patch_notes");
  assert.equal(result.notes.length, 1);
  const [note] = result.notes;
  assert.equal(note.version, "26.4.1");
  assert.equal(note.short_text, "Short text");
  assert.match(note.text, /Fixed & crashes\n- MC-1 rain|Fixed & crashes/);
  assert.ok(note.text.length <= 1500);
  assert.doesNotMatch(JSON.stringify(result), /<|https?:|alert|image|img\.jpg/);
});

test("get_minecraft_patch_notes finds a version and ignores unsafe content paths", async () => {
  routes[PATCH_LIST] = { entries: [
    { version: "1.0", type: "release", date: "2026-01-01T00:00:00Z", shortText: "x", contentPath: "https://evil.example/x.json" },
  ] };
  const result = await call("get_minecraft_patch_notes", { version: "1.0" });
  assert.equal(result.notes[0].text, undefined);
  assert.deepEqual(calls.map(({ href }) => href), [PATCH_LIST]);
  assert.deepEqual((await call("get_minecraft_patch_notes", { version: "9.9" })).notes, []);
  assert.ok((await call("get_minecraft_patch_notes", { limit: "9" })).error);
});

test("get_launcher_release returns a cleaned release without links", async () => {
  routes[LAUNCHER] = {
    tag_name: "v0.18.1", published_at: "2026-12-19T10:15:57Z", name: "MC World Launcher v0.18.1",
    html_url: "https://github.com/egorka-dino/mc-world-launcher/releases/tag/v0.18.1",
    body: `- Fix [login](https://x.example/y) ![img](https://x/i.png)\n${"слово ".repeat(600)}`,
  };
  const result = await call("get_launcher_release", {}, { GITHUB_READ_TOKEN: "read-token" });
  assert.equal(result.tag, "v0.18.1");
  assert.equal(result.published_at, "2026-12-19T10:15:57Z");
  assert.match(result.notes, /^- Fix login/);
  assert.ok(result.notes.length <= 1500);
  assert.doesNotMatch(JSON.stringify(result), /https?:|github\.com/);
  assert.equal(calls[0].init.headers.Authorization, "Bearer read-token");
  routes["https://api.github.com/repos/egorka-dino/mc-world-launcher/releases/tags/v0.18.0"] = { tag_name: "v0.18.0", body: "old" };
  assert.equal((await call("get_launcher_release", { tag: "v0.18.0" })).tag, "v0.18.0");
  assert.ok((await call("get_launcher_release", { tag: "../../x" })).error);
});

test("unavailable sources return a clear error and failures are not cached", async () => {
  routes[MANIFEST] = () => new Response("nope", { status: 503 });
  assert.match((await call("get_minecraft_versions")).error, /недоступен/);
  routes[MANIFEST] = () => new Response("{broken", { status: 200 });
  assert.match((await call("get_minecraft_versions")).error, /недоступен/);
  routes[MANIFEST] = () => new Response("x".repeat(2_100_000), { status: 200 });
  assert.match((await call("get_minecraft_versions")).error, /недоступен/);
  delete routes[LAUNCHER];
  assert.match((await call("get_launcher_release")).error, /недоступен/);
  routes[MANIFEST] = { latest: { release: "1", snapshot: "1" }, versions: [{ id: "1", type: "release", releaseTime: "t" }] };
  assert.equal((await call("get_minecraft_versions")).latest_release.id, "1");
});

test("a repeated request is served from the cache with a 5 second timeout", async () => {
  routes[LAUNCHER] = { tag_name: "v1", body: "b" };
  await call("get_launcher_release");
  await call("get_launcher_release");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test("only the three allowlisted sources can be fetched", async () => {
  for (const href of [
    "https://evil.example/mc/game/version_manifest_v2.json",
    "https://launchermeta.mojang.com/other.json",
    "https://api.github.com/repos/someone/else/releases/latest",
    "https://api.github.com/repos/egorka-dino/MC-World/releases/latest",
    "http://launchermeta.mojang.com/mc/game/version_manifest_v2.json",
    `${MANIFEST}?x=1`,
    `${LIST}?per_page=1`,
    `${LIST}?per_page=100&page=2`,
    `${LIST}/`,
    "https://api.github.com/repos/someone/else/releases?per_page=100",
    "https://launchercontent.mojang.com/v2/../secret.json",
  ]) assert.equal(isAllowedUrl(href), false, href);
  for (const href of [MANIFEST, PATCH_LIST, LAUNCHER, LIST]) assert.equal(isAllowedUrl(href), true);
  assert.equal(calls.length, 0);
});

test("cleanSourceText strips markup and bounds length", () => {
  assert.equal(cleanSourceText("<p>a<p>b &lt;c&gt;", 100), "a b <c>");
  assert.equal(cleanSourceText("x".repeat(50), 10).length, 10);
  assert.equal(cleanSourceText(null), "");
});

const rel = (tag, body = `- Изменение в ${tag}`, extra = {}) => ({ tag_name: tag, published_at: "2026-01-01T00:00:00Z", name: tag, body, ...extra });
const TAGS = ["v0.18.1", "v0.18.0", "v0.9.1", "v0.9.0", "v0.8.0", "v0.7.0", "v0.5.0", "v0.2.0"];

test("get_launcher_release normalises tags", async () => {
  routes[TAG("v0.8.0")] = rel("v0.8.0");
  for (const input of ["0.8.0", "v0.8.0", "версия 0.8.0"]) {
    assert.equal((await call("get_launcher_release", { tag: input })).tag, "v0.8.0", input);
  }
  assert.deepEqual(calls.map(({ href }) => href), [TAG("v0.8.0")]);
  routes[LIST] = TAGS.map((t) => rel(t));
  assert.equal((await call("get_launcher_release", { tag: "0.18" })).tag, "v0.18.1");
  assert.equal((await call("get_launcher_release", { tag: "версия 0.9" })).tag, "v0.9.1");
  assert.equal((await call("get_launcher_release", { tag: "v0.8" })).tag, "v0.8.0");
  assert.ok((await call("get_launcher_release", { tag: "latest" })).error);
});

test("a missing release is reported as not found, outages as unavailable", async () => {
  routes[TAG("v9.9.9")] = () => new Response("{}", { status: 404 });
  const missing = await call("get_launcher_release", { tag: "9.9.9" });
  assert.match(missing.error, /Такого релиза нет/);
  assert.doesNotMatch(missing.error, /недоступен/);
  routes[LIST] = TAGS.map((t) => rel(t));
  assert.match((await call("get_launcher_release", { tag: "3.1" })).error, /Такого релиза нет/);
  routes[TAG("v0.8.0")] = () => new Response("oops", { status: 503 });
  assert.match((await call("get_launcher_release", { tag: "0.8.0" })).error, /недоступен/);
  routes[TAG("v0.7.0")] = () => new Response("limit", { status: 403 });
  assert.match((await call("get_launcher_release", { tag: "0.7.0" })).error, /недоступен/);
  routes[TAG("v0.5.0")] = () => { throw new Error("network"); };
  assert.match((await call("get_launcher_release", { tag: "0.5.0" })).error, /недоступен/);
  routes[LIST] = () => new Response("x", { status: 500 });
  globalThis.caches = undefined;
  assert.match((await call("get_launcher_release", { tag: "0.18" })).error, /недоступен/);
});

test("list_launcher_releases with since returns newer releases, newest first, in one request", async () => {
  routes[LIST] = TAGS.slice().reverse().map((t) => rel(t, `## Что нового\n- Фича ${t}`)).concat(rel("v0.99.0", "draft", { draft: true }));
  const result = await call("list_launcher_releases", { since: "0.8.0" });
  assert.deepEqual(result.releases.map((r) => r.tag), ["v0.18.1", "v0.18.0", "v0.9.1", "v0.9.0"]);
  assert.equal(result.total_in_range, 4);
  assert.equal(result.note, undefined);
  assert.equal(result.releases[0].published_at, "2026-01-01T00:00:00Z");
  assert.equal(result.releases[0].summary, "Что нового; Фича v0.18.1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].href, LIST);
  const ranged = await call("list_launcher_releases", { since: "0.5.0", until: "0.9" });
  assert.deepEqual(ranged.releases.map((r) => r.tag), ["v0.9.1", "v0.9.0", "v0.8.0", "v0.7.0"]);
  assert.equal(calls.length, 1);
  assert.match((await call("list_launcher_releases", { since: "1.0.0" })).note, /нет/);
  assert.ok((await call("list_launcher_releases", { since: "abc" })).error);
});

test("list_launcher_releases limits count and size and says so", async () => {
  const many = Array.from({ length: 30 }, (_, i) => rel(`v0.${30 - i}.0`, `- ${"очень длинное описание ".repeat(100)}`));
  routes[LIST] = many;
  const result = await call("list_launcher_releases", { limit: "50" });
  assert.ok(result.releases.length <= 12);
  assert.equal(result.total_in_range, 30);
  assert.equal(result.releases[0].tag, "v0.30.0");
  assert.match(result.note, /последние \d+ из 30/);
  for (const { summary } of result.releases) assert.ok(summary.length <= 301);
  assert.ok(result.releases.reduce((sum, r) => sum + r.summary.length, 0) <= 4000);
  assert.equal((await call("list_launcher_releases", { limit: "2" })).releases.length, 2);
  assert.equal((await call("list_launcher_releases")).releases.length, 8);
  assert.ok((await call("list_launcher_releases", { limit: "-1" })).error);
  assert.doesNotMatch(JSON.stringify(result), /https?:/);
});

test("list_launcher_releases reports an unavailable source", async () => {
  routes[LIST] = () => new Response("x", { status: 502 });
  assert.match((await call("list_launcher_releases")).error, /недоступен/);
});

test("list_launcher_releases searches release texts oldest first and cleans GitHub boilerplate", async () => {
  const gh = (title) => `## What's Changed\n* ${title} by @egorka-dino in https://github.com/x/y/pull/1\n\n**Full Changelog**: https://github.com/x/y/compare/a...b`;
  routes[LIST] = [rel("v0.18.1", "- Вход открывает гардероб"), rel("v0.7.0", gh("Что-то другое")), rel("v0.6.0", gh("Добавить Гардероб скинов"))];
  const result = await call("list_launcher_releases", { query: "гардероб" });
  assert.deepEqual(result.releases.map((r) => r.tag), ["v0.6.0", "v0.18.1"]);
  assert.equal(result.releases[0].summary, "Добавить Гардероб скинов");
  assert.equal(result.order, "от старых к новым");
  assert.match((await call("list_launcher_releases", { query: "ракета" })).note, /нет/);
  const plain = await call("list_launcher_releases");
  assert.doesNotMatch(JSON.stringify(plain), /egorka-dino|Changelog|What's Changed|https?:/);
});
