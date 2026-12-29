// The site-paid model route (spec §4, "Default inference"): visitors chat with the
// directory's and every shop's assistant without a key of their own. The browser calls
// /api/llm/v1/chat/completions on this site with no key; this adds the site's key from a
// server secret and streams the provider's reply back unchanged.
//
// Settings (Cloudflare Pages -> Settings -> Variables and secrets):
//   LLM_API_KEY        the site's provider key (a secret): a Gemini API key, unless
//                      LLM_UPSTREAM names another provider. Without it the route answers
//                      503 and the chat tells visitors to add their own key.
//   LLM_UPSTREAM       the provider's OpenAI-compatible base URL (default: Google's Gemini API)
//   LLM_PER_VISITOR    model calls per visitor (IP address) per day (default 80)
//
// Limits, because the route's address is public in agent-manifest.json:
//   - only this site's own pages (the Origin header), and only the one model the networks use;
//   - max_tokens set here, and a cap on the request's size;
//   - a daily count per visitor, kept in the edge cache, not in KV, so chatting uses none of
//     the storage's daily write allowance. The cache is per data centre, so this is a brake,
//     not an exact count: the hard spending cap belongs on the provider key itself.
// A visitor who adds their own key in ⚙ AI model settings goes to byok_router instead, and
// their key never comes here.

export const FREE_PATH = "/api/llm/v1";
export const BYOK_ROUTER = "https://api.otari.ai/api/v1";
/** The one model the directory's and the shops' networks use. */
export const FREE_MODELS = ["google/gemini-3.5-flash-lite"];

const GEMINI_UPSTREAM = "https://generativelanguage.googleapis.com/v1beta/openai";
const MAX_BODY = 150_000;
const MAX_TOKENS = 1200;
const DAY = 86_400;

/**
 * The manifest's llm_router for a site at this origin: the site pays by default, and a
 * visitor's own key goes to hosted Otari.
 */
export function freeRouter(origin) {
  return { base_url: `${String(origin).replace(/\/$/, "")}${FREE_PATH}`, publisher_funded: true, mock: false, byok_router: BYOK_ROUTER };
}

function text(status, message, headers = {}) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

/** Calls counted per isolate, for when the edge cache is not available. */
const memory = new Map();

/** Count one model call for this visitor today; false once they pass the limit. */
async function allowVisitor(request, env) {
  const max = Number(env.LLM_PER_VISITOR) || 80;
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const day = new Date().toISOString().slice(0, 10);
  const key = `${day}:${ip}`;
  let count = memory.get(key) ?? 0;
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`https://llm-limit.invalid/${encodeURIComponent(key)}`);
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) count = Math.max(count, Number(await hit.text()) || 0);
    } catch { /* the in-memory count still applies */ }
  }
  if (count >= max) return false;
  count += 1;
  if (memory.size > 5000) memory.clear();
  memory.set(key, count);
  if (cache) {
    try {
      await cache.put(cacheKey, new Response(String(count), { headers: { "Cache-Control": `max-age=${DAY}` } }));
    } catch { /* ignore */ }
  }
  return true;
}

const SORRY = "The free assistant on this site is not available right now. To keep chatting, add your own key in ⚙ AI model settings.";

/**
 * Answer one /api/llm/v1/... request.
 *
 * :param request: The Request.
 * :param env: {LLM_API_KEY?, LLM_UPSTREAM?, LLM_PER_VISITOR?}
 * :return: The Response.
 */
export async function handleLlm(request, env = {}) {
  const url = new URL(request.url);
  const rest = url.pathname.slice(FREE_PATH.length).replace(/\/$/, "");
  const origin = request.headers.get("Origin");
  // The browser sends Origin on every POST; other sites' pages are refused.
  if (origin && origin !== url.origin) return text(403, "This model route is only for this site's own pages.");
  const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "POST, GET", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });
  }
  if (request.method === "GET" && rest === "/models") {
    return new Response(JSON.stringify({ object: "list", data: FREE_MODELS.map((id) => ({ id, object: "model" })) }), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache", ...cors },
    });
  }
  if (request.method !== "POST" || rest !== "/chat/completions") return text(404, "No such model route.", cors);
  if (!origin) return text(403, "This model route is only for this site's own pages.");
  if (!env.LLM_API_KEY) return text(503, SORRY, cors);
  if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) return text(415, "Send JSON.", cors);

  const raw = await request.text();
  if (raw.length > MAX_BODY) return text(413, "This conversation is too long for the free assistant. Reload the page to start a new one, or add your own key in ⚙ AI model settings.", cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return text(400, "The request is not valid JSON.", cors);
  }
  if (!body || typeof body !== "object" || !Array.isArray(body.messages)) return text(400, "The request needs messages.", cors);
  if (!FREE_MODELS.includes(body.model)) return text(400, `The free assistant only runs ${FREE_MODELS.join(", ")}. To use another model, add your own key in ⚙ AI model settings.`, cors);
  if (!(await allowVisitor(request, env))) {
    return text(429, "Today's free allowance on this site is used up. To keep going, add your own key in ⚙ AI model settings.", cors);
  }

  const { model, messages, tools, tool_choice, stream, temperature, parallel_tool_calls } = body;
  const forward = { model, messages, max_tokens: MAX_TOKENS };
  if (tools !== undefined) forward.tools = tools;
  if (tool_choice !== undefined) forward.tool_choice = tool_choice;
  if (parallel_tool_calls !== undefined) forward.parallel_tool_calls = parallel_tool_calls;
  if (typeof temperature === "number") forward.temperature = temperature;
  if (stream === true) forward.stream = true;

  const upstream = String(env.LLM_UPSTREAM || GEMINI_UPSTREAM).replace(/\/$/, "");
  // The networks name the model as routers do (google/<model>), so a visitor's own Otari or
  // OpenRouter key can run it too. Google's own API takes the name without the vendor.
  if (upstream === GEMINI_UPSTREAM) forward.model = model.replace(/^google\//, "");
  let response;
  try {
    // Only the site's key: nothing from the browser's own headers is forwarded.
    response = await fetch(`${upstream}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.LLM_API_KEY}` },
      body: JSON.stringify(forward),
    });
  } catch (error) {
    console.error("llm proxy: upstream unreachable", error);
    return text(502, SORRY, cors);
  }
  if (!response.ok) {
    console.error("llm proxy: upstream", response.status, (await response.text()).slice(0, 300));
    return text(response.status === 429 ? 429 : 502, response.status === 429 ? "The free assistant is busy. Try again in a minute, or add your own key in ⚙ AI model settings." : SORRY, cors);
  }
  return new Response(response.body, {
    status: 200,
    headers: {
      "Content-Type": response.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...cors,
    },
  });
}
