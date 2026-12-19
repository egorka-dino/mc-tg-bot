import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { makeGitHubReader, syncKnowledge } from "../scripts/kb-sync.js";

const launcherSha = "a".repeat(40);
const siteSha = "b".repeat(40);
const launcherGuide = "# Руководство по лаунчеру\n\nТекст для игрока.\n";
const siteGuide = "# Руководство по сайту\n\nТекст для игрока.\n";

async function makeCopy(t) {
  const root = await mkdtemp(join(tmpdir(), "bot-kb-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(join(root, "launcher"));
  await writeFile(join(root, "launcher", "old.md"), "Предыдущая копия");
  await writeFile(join(root, "README.md"), "Инструкция");
  return root;
}

function readMock({ missingSite = false } = {}) {
  const listings = new Map([
    ["/repos/egorka-dino/mc-world-launcher/contents/docs/user-guide?ref=main", [
      { name: "install.md", type: "file", sha: launcherSha },
      { name: "notes.txt", type: "file" },
    ]],
    ["/repos/egorka-dino/MC-World/contents/docs/user-guide?ref=main", [
      { name: "workshop.md", type: "file", sha: siteSha },
    ]],
  ]);
  const blobs = new Map([
    ["/repos/egorka-dino/mc-world-launcher/git/blobs/" + launcherSha, launcherGuide],
    ["/repos/egorka-dino/MC-World/git/blobs/" + siteSha, siteGuide],
  ]);
  return makeGitHubReader("fake-read-token", async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.github.com");
    assert.equal(options.headers.Authorization, "Bearer fake-read-token");
    if (missingSite && url.pathname.includes("/MC-World/")) return new Response(null, { status: 404 });
    const path = url.pathname + url.search;
    if (listings.has(path)) return Response.json(listings.get(path));
    assert.ok(blobs.has(path), `Unexpected API call: ${path}`);
    return Response.json({ encoding: "base64", content: Buffer.from(blobs.get(path)).toString("base64") });
  });
}

test("KB sync copies pinned GitHub blobs and replaces stale articles and imports", async (t) => {
  const root = await makeCopy(t);
  assert.equal(await syncKnowledge(root, readMock()), 2);
  assert.deepEqual(await readdir(join(root, "launcher")), ["install.md"]);
  assert.equal(await readFile(join(root, "launcher/install.md"), "utf8"), launcherGuide);
  assert.equal(await readFile(join(root, "site/workshop.md"), "utf8"), siteGuide);
  assert.equal(await readFile(join(root, "README.md"), "utf8"), "Инструкция");
  const index = await readFile(join(root, "articles.js"), "utf8");
  assert.match(index, /"\.\/launcher\/install\.md"/);
  assert.match(index, /"\.\/site\/workshop\.md"/);
  assert.doesNotMatch(index, /old\.md/);
  const search = await readFile(join(root, "search-index.js"), "utf8");
  assert.match(search, /launcher\/install\.md/);
  assert.match(search, /site\/workshop\.md/);
  assert.doesNotMatch(search, /old\.md/);
});

test("KB sync keeps the previous copy if a source repository is unavailable", async (t) => {
  const root = await makeCopy(t);
  await assert.rejects(syncKnowledge(root, readMock({ missingSite: true })), /MC-World.*404/);
  assert.deepEqual(await readdir(join(root, "launcher")), ["old.md"]);
  assert.equal(await readFile(join(root, "launcher/old.md"), "utf8"), "Предыдущая копия");
  await assert.rejects(readFile(join(root, "articles.js")), { code: "ENOENT" });
  await assert.rejects(readFile(join(root, "search-index.js")), { code: "ENOENT" });
});
