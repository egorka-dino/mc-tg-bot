import { getBotUsername } from "./addressing.js";
import { createTelegramAnswer, DEFAULT_MODEL } from "./model.js";
import { matchesSecret } from "./security.js";
import { loadWishes, MAX_LISTED_WISHES } from "./storage.js";
import { MAX_INPUT_LENGTH, sanitizeText } from "./text.js";

const MCP_PROTOCOL_VERSION = "2025-06-18";

export async function handleMcp(request, env) {
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!matchesSecret(token, env.MCP_BEARER_TOKEN)) {
    return Response.json({
      ok: false,
      error: env.MCP_BEARER_TOKEN ? "Unauthorized" : "MCP_BEARER_TOKEN is not configured",
    }, {
      status: env.MCP_BEARER_TOKEN ? 401 : 503,
      headers: { "WWW-Authenticate": 'Bearer realm="mc-tg-bot-mcp"' },
    });
  }

  if (request.method === "GET") {
    return Response.json({
      ok: true,
      service: "mc-tg-bot-mcp",
      transport: "streamable-http",
      protocolVersion: MCP_PROTOCOL_VERSION,
    });
  }

  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, {
      status: 405,
      headers: { Allow: "GET, POST" },
    });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return Response.json(createError(null, -32700, "Parse error"), { status: 400 });
  }

  const requests = Array.isArray(payload) ? payload : [payload];
  const responses = [];
  for (const rpc of requests) {
    const response = await handleJsonRpcRequest(rpc, env);
    if (response) responses.push(response);
  }

  if (responses.length === 0) return new Response(null, { status: 204 });
  return Response.json(Array.isArray(payload) ? responses : responses[0]);
}

function getBotStatus(env) {
  return {
    botUsername: getBotUsername(env),
    deepseekModel: env.DEEPSEEK_MODEL || DEFAULT_MODEL,
    deepseekConfigured: Boolean(env.DEEPSEEK_API_KEY),
    telegramConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
    telegramWebhookSecretConfigured: Boolean(env.TELEGRAM_WEBHOOK_SECRET),
    kvConfigured: Boolean(env.BOT_KV),
    mcpAuthConfigured: Boolean(env.MCP_BEARER_TOKEN),
  };
}

function createResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function createError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

const TOOLS = [
  {
    name: "bot_status",
    description:
      "Return non-secret configuration status for the Minecraft Telegram bot.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "list_website_wishes",
    description:
      "List recent website wishes collected by the Telegram bot. Does not expose personal contact data.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_LISTED_WISHES,
          description: "Maximum number of wishes to return.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "draft_minecraft_reply",
    description:
      "Draft a kid-friendly Russian Minecraft reply exactly as the bot would answer in a private Telegram chat: same agent, knowledge base search and read-only release tools (live Minecraft and launcher versions). No history, nothing is sent to Telegram and no wish drafts are saved.",
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          minLength: 1,
          maxLength: MAX_INPUT_LENGTH,
          description: "Message to answer as the Minecraft bot.",
        },
        firstName: {
          type: "string",
          maxLength: 40,
          description: "Optional first name; only used to hide it in the text.",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
];

async function handleJsonRpcRequest(request, env) {
  if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return createError(request?.id ?? null, -32600, "Invalid Request");
  }

  if (request.id === undefined) {
    return null;
  }

  try {
    if (request.method === "initialize") {
      return createResult(request.id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: "mc-tg-bot",
          version: "1.0.0",
        },
      });
    }

    if (request.method === "tools/list") {
      return createResult(request.id, { tools: TOOLS });
    }

    if (request.method === "tools/call") {
      const result = await callTool(request.params, env);

      return createResult(request.id, result);
    }

    if (request.method === "ping") {
      return createResult(request.id, {});
    }

    return createError(request.id, -32601, "Method not found");
  } catch (error) {
    console.error("mcp request failed", error.name);

    return createError(request.id, -32603, "Internal error");
  }
}

async function callTool(params, env) {
  const name = params?.name;
  const args = params?.arguments || {};

  if (name === "bot_status") {
    return createToolResult(getBotStatus(env));
  }

  if (name === "list_website_wishes") {
    const limit = clampInteger(args.limit, 1, MAX_LISTED_WISHES, MAX_LISTED_WISHES);
    const wishes = await loadWishes(env, limit);

    return createToolResult({
      count: wishes.length,
      wishes,
      storageConfigured: Boolean(env.BOT_KV),
    });
  }

  if (name === "draft_minecraft_reply") {
    const text = sanitizeText(args.text);

    if (!text) {
      return createToolResult(
        { error: "text is required" },
        "The text argument is required.",
        true,
      );
    }

    const limit = await env.REQUEST_LIMITER.limit({ key: "mcp:draft" });
    if (!limit.success) return createToolResult({ error: "Rate limit exceeded" }, undefined, true);

    const answer = await createTelegramAnswer(env, text, [], {
      group: false, sender: { first_name: args.firstName }, dryRun: true,
    });

    return createToolResult({ answer }, answer);
  }

  return createToolResult({ error: `Unknown tool: ${name}` }, `Unknown tool: ${name}`, true);
}

function createToolResult(structuredContent, text, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: text || JSON.stringify(structuredContent, null, 2),
      },
    ],
    structuredContent,
    isError,
  };
}

function clampInteger(value, min, max, fallback) {
  const number = Number(value);

  if (!Number.isInteger(number)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, number));
}
