import { readFile, readdir } from "node:fs/promises";

const projects = { launcher: "mc-world-launcher", site: "MC-World" };
const index = await readFile(new URL("../src/kb.js", import.meta.url), "utf8");
const imported = new Set([...index.matchAll(/"\.\.\/kb\/((?:launcher|site)\/[^"]+\.md)"/g)].map((match) => match[1]));
const forbidden = [
  ["URL или внутренний адрес", /(?:https?:\/\/|www\.|localhost\b|\b(?:10|127)\.\d+\.\d+\.\d+\b|\b192\.168\.\d+\.\d+\b|\b172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+\b|\b[\w-]+\.(?:internal|local|lan)\b|\/(?:api\/admin|admin)(?:\b|\/))/iu],
  ["ключ или токен", /(?:\b(?:gh[pousr]_|github_pat_|sk-)[\w-]{12,}|\b\d{6,}:AA[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[\w.~-]{8,}|\b(?:[\w-]*TOKEN|[\w-]*SECRET|[\w-]*API[_-]?KEY|PASSWORD)\s*[:=])/iu],
  ["почта", /[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu],
];

const errors = [];
for (const [project, repo] of Object.entries(projects)) {
  const directory = new URL(`../kb/${project}/`, import.meta.url);
  const files = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"));
  if (!files.length) errors.push(`kb/${project}: нет документов`);

  for (const { name } of files) {
    const path = `${project}/${name}`;
    const content = (await readFile(new URL(name, directory), "utf8")).replace(/\r\n/g, "\n");
    const header = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    let valid = false;
    if (header) {
      const fields = header[1].match(/^verified: (\d{4}-\d{2}-\d{2})\nsource: (\S+)$/);
      if (fields) {
        const date = new Date(fields[1] + "T00:00:00Z");
        const source = new RegExp(`^egorka-dino/${repo}@(?:[0-9a-f]{7,40}|v?\\d+\\.\\d+\\.\\d+(?:-[\\w.-]+)?)$`);
        valid = !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === fields[1] && source.test(fields[2]);
      }
    }
    if (!valid) errors.push(`kb/${path}: укажи verified и source в начале файла`);
    if (!header?.[2].replace(/^\s*#.*$/gm, "").trim()) errors.push(`kb/${path}: нет текста статьи`);
    if (!imported.delete(path)) errors.push(`kb/${path}: добавь импорт в src/kb.js`);
    for (const [reason, pattern] of forbidden) {
      if (pattern.test(content)) errors.push(`kb/${path}: найдено запрещённое содержимое (${reason})`);
    }
  }
}

for (const path of imported) errors.push(`kb/${path}: импортирован отсутствующий документ`);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log("База знаний прошла проверку.");
}
