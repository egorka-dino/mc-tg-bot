export const DEFAULT_MODEL = "deepseek-flash";

export async function callDeepSeek(env, messages, options) {
  if (!env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is not configured");

  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      model: env.DEEPSEEK_MODEL || DEFAULT_MODEL,
      thinking: { type: "disabled" },
      ...options,
      messages,
    }),
  });
  if (!response.ok) throw new Error(`DeepSeek request failed (${response.status})`);
  return (await response.json()).choices?.[0]?.message?.content;
}
