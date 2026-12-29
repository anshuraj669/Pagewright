// The server's limits and failures: too many tries, broken input, expired sessions, missing
// storage, one owner against another, and the Cloudflare entry points.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { handleApi } from "../server/api.js";
import { handleShop } from "../server/shop-pages.js";
import { cleanEmail, passwordProblem, sessionToken } from "../server/auth.js";
import { businessToDraft } from "../js/draft.js";
import { onRequest as apiEntry } from "../../../functions/api/[[path]].js";
import { onRequest as shopEntry } from "../../../functions/s/[[path]].js";

const ORIGIN = "https://shops.example";
const cafe = JSON.parse(await readFile(new URL("../../../sites/neighbourhood/shops/corner-cafe/business.json", import.meta.url), "utf8"));
const PASSWORD = "a long enough password";

/** An environment with storage in memory; files maps a path to a body or a Response maker. */
function makeEnv(files = {}) {
  const data = new Map();
  return {
    data,
    SHOPKIT: {
      async get(key) { return data.get(key) ?? null; },
      async put(key, value, options) { data.set(key, String(value)); this.options.set(key, options); },
      async delete(key) { data.delete(key); },
      async list({ prefix }) { return { keys: [...data.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; },
      options: new Map(),
    },
    ASSETS: {
      async fetch(request) {
        const file = files[new URL(request.url).pathname];
        if (file === undefined) return new Response("not found", { status: 404 });
        return typeof file === "function" ? file() : new Response(file);
      },
    },
  };
}

function api(env, method, path, body, headers = {}) {
  return handleApi(new Request(`${ORIGIN}/api/${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
  }), env);
}

/** Create an account and return its shop and cookie. */
async function signUp(env, email, shopName) {
  const response = await api(env, "POST", "signup", { email, password: PASSWORD, shopName });
  assert.equal(response.status, 201);
  return { id: (await response.json()).shop.id, headers: { Cookie: response.headers.get("Set-Cookie").split(";")[0] } };
}

const page = (env, path, headers = {}) => handleShop(new Request(`${ORIGIN}${path}`, { headers }), env);

test("rate limit: the 41st log-in try is refused, for that visitor only", async () => {
  const env = makeEnv();
  const attempt = (ip) => api(env, "POST", "login", { email: "a@example.com", password: "x" }, { "CF-Connecting-IP": ip });
  for (let i = 0; i < 40; i += 1) assert.equal((await attempt("1.1.1.1")).status, 401);
  assert.equal((await attempt("1.1.1.1")).status, 429);
  assert.equal((await attempt("2.2.2.2")).status, 401);
  assert.equal(env.SHOPKIT.options.get("rate:login:1.1.1.1").expirationTtl, 600, "the count expires");
  env.SHOPKIT_LOCAL_DEV = "1";
  assert.equal((await attempt("1.1.1.1")).status, 401, "off for local development");
});

test("api: broken, oversized and non-object bodies are refused", async () => {
  const env = makeEnv();
  for (const body of ["{oops", "[]", "null", '"text"']) assert.equal((await api(env, "POST", "login", body)).status, 400, body);
  assert.equal((await api(env, "POST", "login", JSON.stringify({ pad: "x".repeat(200_001) }))).status, 413);
});

test("api: unknown routes, missing storage and storage failures give plain JSON errors", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal((await api(makeEnv(), "GET", "nope")).status, 404);
  assert.equal((await api(makeEnv(), "GET", "signup")).status, 404, "the wrong method");
  assert.equal((await api({}, "GET", "shops")).status, 503);
  const env = makeEnv();
  env.SHOPKIT.list = async () => { throw new Error("KV secret detail"); };
  const failed = await api(env, "GET", "shops");
  assert.equal(failed.status, 500);
  assert.doesNotMatch(await failed.text(), /secret detail/);
});

test("sign up: reserved names are not given out, and a name with no Latin letters still works", async () => {
  const env = makeEnv();
  assert.equal((await signUp(env, "a@example.com", "Admin")).id, "admin-2");
  assert.equal((await signUp(env, "b@example.com", "寿司")).id, "my-shop");
  assert.equal((await signUp(env, "c@example.com", "寿司")).id, "my-shop-2");
  assert.ok((await signUp(env, "d@example.com", "Very long ".repeat(8).trim())).id.length <= 40);
});

test("sessions: stored with an expiry, and an expired one is signed out", async () => {
  const env = makeEnv();
  const owner = await signUp(env, "a@example.com", "Bakery");
  assert.equal((await api(env, "GET", "me", undefined, owner.headers)).status, 200);
  const key = [...env.data.keys()].find((k) => k.startsWith("session:"));
  assert.equal(env.SHOPKIT.options.get(key).expirationTtl, 14 * 24 * 60 * 60);
  env.data.delete(key);
  assert.equal((await api(env, "GET", "me", undefined, owner.headers)).status, 401);
});

test("owners: one owner cannot change, preview or take down another's shop", async () => {
  const env = makeEnv();
  const ana = await signUp(env, "ana@example.com", "Ana Bakery");
  const bob = await signUp(env, "bob@example.com", "Bob Bakery");
  await api(env, "PUT", "shop/draft", { draft: businessToDraft({ ...cafe, name: "Ana Bakery" }) }, ana.headers);
  assert.equal((await api(env, "POST", "shop/publish", {}, ana.headers)).status, 200);
  const before = env.data.get(`pub:${ana.id}`);

  await api(env, "PUT", "shop/draft", { draft: { ...businessToDraft({ ...cafe, name: "Taken over" }), id: ana.id } }, bob.headers);
  await api(env, "POST", "shop/publish", {}, bob.headers);
  await api(env, "POST", "shop/unpublish", {}, bob.headers);
  assert.equal(env.data.get(`pub:${ana.id}`), before);
  assert.equal((await page(env, `/s/${ana.id}/business.json?preview`, bob.headers)).status, 404);
  assert.equal((await page(env, `/s/${ana.id}/business.json?preview`, ana.headers)).status, 200);
});

test("drafts: only an object is saved", async () => {
  const env = makeEnv();
  const { headers } = await signUp(env, "a@example.com", "Bakery");
  for (const draft of [undefined, null, [], "text"]) assert.equal((await api(env, "PUT", "shop/draft", { draft }, headers)).status, 400);
});

test("directory: a stored shop that no longer passes the checks is left out", async () => {
  const env = makeEnv();
  env.data.set("pub:good", JSON.stringify({ business: { ...cafe, id: "good" }, publishedAt: "x" }));
  env.data.set("pub:bad", JSON.stringify({ business: { ...cafe, id: "bad", kind: "casino" }, publishedAt: "x" }));
  const { shops } = await (await api(env, "GET", "shops")).json();
  assert.deepEqual(shops.map((s) => s.id), ["good"]);
});

test("shop pages: broken demo files, encoded paths and redirect loops never get through", async () => {
  const env = makeEnv({
    "/shops/broken/business.json": "{oops",
    "/shops/other/business.json": JSON.stringify(cafe),
    "/shop-site/loop": () => new Response(null, { status: 308, headers: { Location: "/shop-site/loop" } }),
    "/runtime/index.js": "export {};",
  });
  assert.equal((await page(env, "/s/broken/")).status, 404);
  assert.equal((await page(env, "/s/other/")).status, 404, "a file whose web name is not its folder");
  assert.equal((await page(env, "/s/any/loop")).status, 404);
  assert.equal((await page(env, "/s/any/%2e%2e/%2e%2e/secret")).status, 404);
  assert.equal(await (await page(env, "/s/any/runtime/index.js")).text(), "export {};");
});

test("shop pages: the address without a slash keeps its query", async () => {
  const response = await page(makeEnv(), "/s/corner-cafe?now=1");
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("Location"), `${ORIGIN}/s/corner-cafe/?now=1`);
});

test("auth: emails, passwords and cookies at their edges", () => {
  assert.equal(cleanEmail("  Ana@Example.COM "), "ana@example.com");
  for (const bad of ["", null, "a@b", "a b@c.d", "a@@b.c", `${"x".repeat(250)}@a.bc`]) assert.equal(cleanEmail(bad), "", String(bad));
  assert.equal(passwordProblem("x".repeat(10)), "");
  assert.equal(passwordProblem("x".repeat(200)), "");
  for (const bad of ["x".repeat(9), "x".repeat(201), undefined, 1234567890]) assert.ok(passwordProblem(bad));
  const token = "ab".repeat(32);
  const read = (cookie) => sessionToken(new Request(ORIGIN, { headers: { Cookie: cookie } }));
  assert.equal(read(`theme=dark; __Host-shopkit_session=${token}; x=1`), token);
  assert.equal(read(`shopkit_session=${token}`), "", "only the __Host- cookie counts");
  assert.equal(read("__Host-shopkit_session=../../user:a@example.com"), "");
});

test("Cloudflare entry points reach the API, the model route and the shop pages", async () => {
  const env = makeEnv({ "/shops/corner-cafe/business.json": JSON.stringify(cafe) });
  const at = (entry, path) => entry({ request: new Request(`${ORIGIN}${path}`), env });
  assert.deepEqual((await (await at(apiEntry, "/api/shops")).json()).shops, []);
  assert.equal((await at(apiEntry, "/api/llm/v1/models")).status, 200);
  assert.equal((await (await at(shopEntry, "/s/corner-cafe/business.json")).json()).name, cafe.name);
});
