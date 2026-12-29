// The site-paid model route: only this site's pages, one model, the site's key, limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleApi } from "../server/api.js";
import { FREE_MODELS, freeRouter, handleLlm } from "../server/llm-proxy.js";

const ORIGIN = "https://shops.example";
const URL_ = `${ORIGIN}/api/llm/v1/chat/completions`;
const body = (extra = {}) => JSON.stringify({ model: FREE_MODELS[0], messages: [{ role: "user", content: "hi" }], stream: true, ...extra });
const call = (env, { origin = ORIGIN, text = body(), headers = {}, ip = "1.2.3.4" } = {}) => handleLlm(new Request(URL_, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}), "CF-Connecting-IP": ip, ...headers },
  body: text,
}), env);

/** Replace fetch for one test: record what the proxy sends upstream. */
function fakeUpstream(t, reply = () => new Response("data: {}\n\n", { headers: { "Content-Type": "text/event-stream" } })) {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), init }); return reply(); };
  t.after(() => { globalThis.fetch = real; });
  return sent;
}

test("llm route: the manifest router is the site's own route, with BYOK elsewhere", () => {
  assert.deepEqual(freeRouter("https://shops.example/"), {
    base_url: "https://shops.example/api/llm/v1", publisher_funded: true, mock: false, byok_router: "https://api.otari.ai/api/v1",
  });
});

test("llm route: forwards with the site's key only, sets max_tokens and streams back", async (t) => {
  const sent = fakeUpstream(t);
  const env = { LLM_API_KEY: "site-key", LLM_UPSTREAM: "https://up.example/v1/" };
  const response = await call(env, { headers: { Authorization: "Bearer visitor-key" }, text: body({ max_tokens: 99999, user: "x" }), ip: "9.9.9.1" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "text/event-stream");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://up.example/v1/chat/completions");
  assert.equal(sent[0].init.headers.Authorization, "Bearer site-key");
  const forwarded = JSON.parse(sent[0].init.body);
  assert.equal(forwarded.max_tokens, 1200);
  assert.equal(forwarded.stream, true);
  assert.equal(forwarded.user, undefined);
});

test("llm route: calls Gemini directly by default, with Google's name for the model", async (t) => {
  const sent = fakeUpstream(t);
  assert.equal((await call({ LLM_API_KEY: "k" }, { ip: "9.9.9.2" })).status, 200);
  assert.equal(sent[0].url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(JSON.parse(sent[0].init.body).model, FREE_MODELS[0].replace("google/", ""));
  await call({ LLM_API_KEY: "k", LLM_UPSTREAM: "https://router.example/v1" }, { ip: "9.9.9.2" });
  assert.equal(JSON.parse(sent[1].init.body).model, FREE_MODELS[0]);
});

test("llm route: refuses other sites, no Origin, other models, big bodies and a missing key", async (t) => {
  const sent = fakeUpstream(t);
  const env = { LLM_API_KEY: "k" };
  assert.equal((await call(env, { origin: "https://evil.example" })).status, 403);
  assert.equal((await call(env, { origin: null })).status, 403);
  assert.equal((await call(env, { text: body({ model: "openai/gpt-big" }) })).status, 400);
  assert.equal((await call(env, { text: body({ pad: "x".repeat(200_000) }) })).status, 413);
  const off = await call({});
  assert.equal(off.status, 503);
  assert.match(off.headers.get("Content-Type"), /^text\/plain/);
  assert.match(await off.text(), /add your own key/);
  assert.equal(sent.length, 0);
});

test("llm route: a daily limit per visitor, with a plain message", async (t) => {
  fakeUpstream(t);
  const env = { LLM_API_KEY: "k", LLM_PER_VISITOR: "2" };
  assert.equal((await call(env, { ip: "5.5.5.5" })).status, 200);
  assert.equal((await call(env, { ip: "5.5.5.5" })).status, 200);
  const third = await call(env, { ip: "5.5.5.5" });
  assert.equal(third.status, 429);
  assert.match(await third.text(), /free allowance/);
  assert.equal((await call(env, { ip: "5.5.5.6" })).status, 200);
});

test("llm route: upstream errors become a plain message; the route needs no storage", async (t) => {
  fakeUpstream(t, () => new Response("boom", { status: 500 }));
  const response = await handleApi(new Request(URL_, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, "CF-Connecting-IP": "7.7.7.7" }, body: body() }), { LLM_API_KEY: "k" });
  assert.equal(response.status, 502);
  assert.match(await response.text(), /not available right now/);
  const models = await handleApi(new Request(`${ORIGIN}/api/llm/v1/models`), {});
  assert.deepEqual((await models.json()).data.map((m) => m.id), FREE_MODELS);
});
