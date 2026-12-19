export const DEFAULT_MODEL = "deepseek-flash";

export async function callDeepSeek(env, messages, options, timeoutMs = 15000) {
  return (await requestDeepSeekMessage(env, messages, options, timeoutMs))?.content;
}

export async function requestDeepSeekMessage(env, messages, options, timeoutMs = 15000) {
  if (!env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is not configured");

  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: env.DEEPSEEK_MODEL || DEFAULT_MODEL,
      thinking: { type: "disabled" },
      ...options,
      messages,
    }),
  });
  if (!response.ok) throw new Error(`DeepSeek request failed (${response.status})`);
  return (await response.json()).choices?.[0]?.message;
}
