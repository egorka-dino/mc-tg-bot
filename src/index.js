import { handleMcp } from "./mcp.js";
import { handleTelegram } from "./telegram.js";

export default {
  fetch(request, env, ctx) {
    switch (new URL(request.url).pathname) {
      case "/":
        return request.method === "GET"
          ? Response.json({ ok: true, service: "mc-tg-bot" })
          : new Response(null, { status: 405, headers: { Allow: "GET" } });
      case "/telegram":
        return handleTelegram(request, env, ctx);
      case "/mcp":
        return handleMcp(request, env);
      default:
        return Response.json({ ok: false, error: "Not found" }, { status: 404 });
    }
  },
};
