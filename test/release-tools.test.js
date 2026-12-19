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
const LAUNCHER = "https://api.github.com/repos/egorka-dino/mc-world-launcher/releases/latest";

test("tools are available in private chats and groups", () => {
  for (const name of ["get_minecraft_versions", "get_minecraft_patch_notes", "get_launcher_release"]) {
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
    "https://launchercontent.mojang.com/v2/../secret.json",
  ]) assert.equal(isAllowedUrl(href), false, href);
  for (const href of [MANIFEST, PATCH_LIST, LAUNCHER]) assert.equal(isAllowedUrl(href), true);
  assert.equal(calls.length, 0);
});

test("cleanSourceText strips markup and bounds length", () => {
  assert.equal(cleanSourceText("<p>a<p>b &lt;c&gt;", 100), "a b <c>");
  assert.equal(cleanSourceText("x".repeat(50), 10).length, 10);
  assert.equal(cleanSourceText(null), "");
});
