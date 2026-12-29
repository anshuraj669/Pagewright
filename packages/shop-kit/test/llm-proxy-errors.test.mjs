// The site-paid model route when things go wrong: bad requests, a busy or broken provider,
// and the daily limit in the edge cache. No network: fetch and caches are replaced.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FREE_MODELS, handleLlm } from "../server/llm-proxy.js";

const ORIGIN = "https://shops.example";
const CHAT = `${ORIGIN}/api/llm/v1/chat/completions`;
const KEY = "site-secret-key";
const valid = { model: FREE_MODELS[0], messages: [{ role: "user", content: "hi" }] };
let nextIp = 0;

/** One chat request, from a new visitor unless an ip is given. */
function chat(body = valid, { ip = `10.0.0.${nextIp += 1}`, env = {}, type = "application/json" } = {}) {
  const request = new Request(CHAT, {
    method: "POST",
    headers: { "Content-Type": type, Origin: ORIGIN, "CF-Connecting-IP": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return handleLlm(request, { LLM_API_KEY: KEY, ...env });
}

function mockFetch(t, reply = () => Response.json({ choices: [] })) {
  t.mock.method(console, "error", () => {});
  return t.mock.method(globalThis, "fetch", async () => reply());
}

/** Replace the edge cache for one test. */
function mockCache(t, cache) {
  const before = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", { value: { default: cache }, configurable: true, writable: true });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, "caches", before);
    else delete globalThis.caches;
  });
}

test("llm route: malformed requests are refused without spending the site's key", async (t) => {
  const fetched = mockFetch(t);
  assert.equal((await chat("{not json")).status, 400);
  assert.equal((await chat("null")).status, 400);
  assert.equal((await chat({ model: FREE_MODELS[0] })).status, 400, "no messages");
  assert.equal((await chat({ ...valid, messages: "hi" })).status, 400, "messages must be a list");
  assert.equal((await chat({ ...valid, model: undefined })).status, 400, "no model");
  assert.equal((await chat(valid, { type: "text/plain" })).status, 415);
  assert.equal(fetched.mock.callCount(), 0);
});

test("llm route: a preflight is answered for this site only, and other paths do not exist", async (t) => {
  const fetched = mockFetch(t);
  const ask = (method, path, origin) => handleLlm(new Request(`${ORIGIN}/api/llm/v1${path}`, { method, headers: origin ? { Origin: origin } : {} }), { LLM_API_KEY: KEY });
  const preflight = await ask("OPTIONS", "/chat/completions", ORIGIN);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal((await ask("OPTIONS", "/chat/completions", "https://evil.example")).status, 403);
  assert.equal((await ask("GET", "/chat/completions", ORIGIN)).status, 404);
  assert.equal((await ask("POST", "/embeddings", ORIGIN)).status, 404);
  assert.equal(fetched.mock.callCount(), 0);
});

test("llm route: tool calls reach the provider unchanged, and unknown fields do not", async (t) => {
  const fetched = mockFetch(t);
  // Gemini refuses the next turn when its thought signature does not come back.
  const messages = [
    { role: "user", content: "What is open?" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "find_shops", arguments: "{}" }, extra_content: { google: { thought_signature: "abc" } } }] },
    { role: "tool", tool_call_id: "c1", content: "{}" },
  ];
  const tools = [{ type: "function", function: { name: "find_shops", parameters: { type: "object", properties: {} } } }];
  await chat({ ...valid, messages, tools, tool_choice: "auto", parallel_tool_calls: false, temperature: 0.2, n: 50, metadata: { a: 1 } });
  const sent = JSON.parse(fetched.mock.calls[0].arguments[1].body);
  assert.deepEqual(sent.messages, messages);
  assert.deepEqual(sent.tools, tools);
  assert.deepEqual([sent.tool_choice, sent.parallel_tool_calls, sent.temperature], ["auto", false, 0.2]);
  assert.deepEqual(["n", "metadata", "stream"].filter((k) => k in sent), []);

  await chat({ ...valid, temperature: "hot", stream: "yes" });
  const second = JSON.parse(fetched.mock.calls[1].arguments[1].body);
  assert.deepEqual(["temperature", "stream"].filter((k) => k in second), [], "values of the wrong type are left out");
});

test("llm route: a busy provider says try again; any other failure hides the provider's words", async (t) => {
  let status = 429;
  mockFetch(t, () => new Response(`quota for ${KEY}`, { status }));
  const busy = await chat();
  assert.equal(busy.status, 429);
  assert.match(await busy.text(), /busy. Try again in a minute/);
  for (status of [400, 401, 402, 403, 404, 500, 503]) {
    const failed = await chat();
    assert.equal(failed.status, 502, `provider ${status}`);
    assert.equal(failed.headers.get("Access-Control-Allow-Origin"), ORIGIN, "the page can read the message");
    const said = await failed.text();
    assert.match(said, /add your own key/);
    assert.ok(!said.includes(KEY));
  }
});

test("llm route: an unreachable provider is a plain message, not a crash", async (t) => {
  mockFetch(t, () => { throw new TypeError("fetch failed"); });
  const response = await chat();
  assert.equal(response.status, 502);
  assert.match(await response.text(), /not available right now/);
});

test("llm route: the daily limit is 80 unless a valid one is set", async (t) => {
  const fetched = mockFetch(t);
  const ip = "10.9.9.9";
  const statuses = [];
  for (let i = 0; i < 81; i += 1) statuses.push((await chat(valid, { ip, env: { LLM_PER_VISITOR: "lots" } })).status);
  assert.deepEqual([statuses[0], statuses[79], statuses[80]], [200, 200, 429]);
  assert.equal(fetched.mock.callCount(), 80, "a refused call never reaches the provider");
});

test("llm route: the edge cache's count applies to a visitor this server has not seen", async (t) => {
  mockFetch(t);
  const stored = new Map();
  mockCache(t, {
    match: async (request) => stored.get(request.url)?.clone(),
    put: async (request, response) => { stored.set(request.url, response); },
  });
  const ip = "10.8.8.8";
  const env = { LLM_PER_VISITOR: "3" };
  assert.equal((await chat(valid, { ip, env })).status, 200);
  const [[url, saved]] = [...stored];
  assert.match(url, new RegExp(encodeURIComponent(ip)));
  assert.equal(await saved.clone().text(), "1");
  assert.equal(saved.headers.get("Cache-Control"), "max-age=86400");
  stored.set(url, new Response("3")); // other servers counted two more
  assert.equal((await chat(valid, { ip, env })).status, 429);
});

test("llm route: the limit still holds when the edge cache fails", async (t) => {
  mockFetch(t);
  const broken = async () => { throw new Error("cache down"); };
  mockCache(t, { match: broken, put: broken });
  const visitor = { ip: "10.7.7.7", env: { LLM_PER_VISITOR: "1" } };
  assert.equal((await chat(valid, visitor)).status, 200);
  assert.equal((await chat(valid, visitor)).status, 429);
});
