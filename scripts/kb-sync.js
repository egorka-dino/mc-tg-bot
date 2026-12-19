import { execFile } from "node:child_process";
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { projects, renderIndex } from "./kb-files.js";
import { renderSearchIndex, writeSearchIndex } from "./kb-build.js";

const exec = promisify(execFile);
const filename = /^[a-z0-9][a-z0-9._-]*\.md$/i;

export function makeGitHubReader(token, fetchImpl = fetch) {
  return async (path) => {
    if (!token) {
      try {
        const { stdout } = await exec("gh", ["api", path], { maxBuffer: 8 * 1024 * 1024, timeout: 30000 });
        return JSON.parse(stdout);
      } catch {
        throw new Error(`GitHub API: не удалось прочитать ${path} через gh. Проверь gh auth и доступ к репозиторию.`);
      }
    }

    const response = await fetchImpl(`https://api.github.com/${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      redirect: "manual",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`GitHub API: ${path} вернул ${response.status}.`);
    return response.json();
  };
}

export async function syncKnowledge(root, readApi) {
  const guides = await Promise.all(Object.entries(projects).map(async ([project, repo]) => {
    const base = `repos/egorka-dino/${repo}`;
    const entries = await readApi(`${base}/contents/docs/user-guide?ref=main`);
    if (!Array.isArray(entries)) throw new Error(`${repo}: docs/user-guide должен быть каталогом.`);

    const markdown = entries.filter(({ name }) => name?.endsWith(".md"));
    if (!markdown.length) throw new Error(`${repo}: в docs/user-guide нет статей.`);
    const articles = await Promise.all(markdown.map(async (entry) => {
      if (entry.type !== "file" || !filename.test(entry.name) || !/^[0-9a-f]{40}$/i.test(entry.sha)) {
        throw new Error(`${repo}: недопустимая запись в docs/user-guide.`);
      }

      // Read the exact blobs from the directory listing, even if main advances.
      const blob = await readApi(`${base}/git/blobs/${entry.sha}`);
      if (blob.encoding !== "base64" || typeof blob.content !== "string") {
        throw new Error(`${repo}: GitHub не вернул содержимое статьи.`);
      }
      return [entry.name, Buffer.from(blob.content, "base64")];
    }));
    return [project, new Map(articles)];
  }));

  const entries = guides.flatMap(([project, articles]) => [...articles].map(([name, content]) => [`${project}/${name}`, content]));
  const { code } = renderSearchIndex(entries);
  // Keep the previous copy intact if either source repository could not be read.
  for (const [project, articles] of guides) {
    const directory = join(root, project);
    await mkdir(directory, { recursive: true });
    const previous = await readdir(directory, { withFileTypes: true });
    for (const [name, content] of articles) await writeFile(join(directory, name), content);
    for (const entry of previous) {
      if (entry.isFile() && entry.name.endsWith(".md") && !articles.has(entry.name)) {
        await unlink(join(directory, entry.name));
      }
    }
  }

  const paths = entries.map(([path]) => path);
  await writeFile(join(root, "articles.js"), renderIndex(paths));
  await writeSearchIndex(root, code);
  return paths.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const count = await syncKnowledge(fileURLToPath(new URL("../kb/", import.meta.url)), makeGitHubReader(process.env.KB_READ_TOKEN));
    console.log(`База знаний обновлена: ${count} статей.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
