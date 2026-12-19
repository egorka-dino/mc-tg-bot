const REPOS = {
  launcher: "egorka-dino/mc-world-launcher",
  site: "egorka-dino/MC-World",
};

function comparable(title) {
  return title.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export async function publishWish(env, id, wish, project) {
  const repo = REPOS[project];
  const endpoint = `https://api.github.com/repos/${repo}/issues`;
  const marker = `<!-- mc-tg-bot-wish:${id} -->`;
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "mc-tg-bot",
  };
  const request = async (url, options) => {
    const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(8000), redirect: "manual" });
    if (!response.ok) throw new Error(`GitHub Issues API returned ${response.status}`);
    return response.json();
  };

  let page = 1;
  for (;;) {
    const issues = await request(`${endpoint}?state=all&labels=wish&per_page=100&page=${page}`);
    const match = issues.find((issue) => !issue.pull_request && (
      issue.body?.endsWith(marker) || issue.state === "open" && comparable(issue.title) === comparable(wish.title)
    ));
    if (match) return { url: issueUrl(repo, match), duplicate: true };
    if (issues.length < 100) break;
    page++;
  }

  await request(`https://api.github.com/repos/${repo}/labels/wish`);
  const issue = await request(endpoint, {
    method: "POST",
    body: JSON.stringify({
      title: wish.title,
      body: `${wish.summary}\n\nПожелание игрока из Telegram-бота\n\n${marker}`,
      labels: ["wish"],
    }),
  });
  return { url: issueUrl(repo, issue), duplicate: false };
}

function issueUrl(repo, issue) {
  if (!Number.isSafeInteger(issue.number) || issue.number < 1) throw new Error("Missing GitHub issue number");
  return `https://github.com/${repo}/issues/${issue.number}`;
}
