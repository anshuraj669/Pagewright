// The dashboard API and the shop websites, against an in-memory KV and static files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { handleApi } from "../server/api.js";
import { handleShop } from "../server/shop-pages.js";
import { hashPassword, verifyPassword } from "../server/auth.js";
import { businessToDraft } from "../js/draft.js";

const ORIGIN = "https://shops.example";
const cafe = JSON.parse(await readFile(new URL("../../../sites/neighbourhood/shops/corner-cafe/business.json", import.meta.url), "utf8"));

/** A KV namespace in memory, with the calls the server uses. */
class MemoryKV {
  constructor() { this.data = new Map(); }
  async get(key) { return this.data.has(key) ? this.data.get(key) : null; }
  async put(key, value) { this.data.set(key, String(value)); }
  async delete(key) { this.data.delete(key); }
  async list({ prefix = "", limit = 1000 } = {}) {
    return { keys: [...this.data.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name })) };
  }
}

/** The site's static files: the demo café and the shop template. */
const ASSETS = {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/shops/corner-cafe/business.json") return new Response(JSON.stringify(cafe), { headers: { "Content-Type": "application/json" } });
    if (path === "/shop-site/index.html") return new Response(null, { status: 308, headers: { Location: "/shop-site/" } });
    if (path === "/shop-site/") return new Response("<!doctype html><title>shop</title>", { headers: { "Content-Type": "text/html" } });
    if (path === "/shop-site/styles.css") return new Response("body{}", { headers: { "Content-Type": "text/css" } });
    return new Response("not found", { status: 404 });
  },
};

function makeEnv() {
  return { SHOPKIT: new MemoryKV(), ASSETS };
}

/** One visitor: keeps their session cookie between calls. */
function visitor(env) {
  let cookie = "";
  const call = async (method, path, body, headers = {}) => {
    const response = await handleApi(new Request(`${ORIGIN}/api/${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
    const set = response.headers.get("Set-Cookie");
    if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    return { status: response.status, body: await response.json(), setCookie: set };
  };
  const page = (path) => handleShop(new Request(`${ORIGIN}${path}`, { headers: cookie ? { Cookie: cookie } : {} }), env);
  return { call, page, get cookie() { return cookie; } };
}

const SIGNUP = { email: "Owner@Example.com", password: "a long enough password", shopName: "Station Bakery" };

test("passwords are hashed with a salt and checked", async () => {
  const stored = await hashPassword("a long enough password");
  assert.ok(!JSON.stringify(stored).includes("a long enough password"));
  assert.equal(await verifyPassword("a long enough password", stored), true);
  assert.equal(await verifyPassword("a long enough passworD", stored), false);
  assert.notEqual((await hashPassword("same")).hash, (await hashPassword("same")).hash);
});

test("sign up: a shop with its own address, a secure session cookie, and no plain password stored", async () => {
  const env = makeEnv();
  const owner = visitor(env);
  const signed = await owner.call("POST", "signup", SIGNUP);
  assert.equal(signed.status, 201);
  assert.equal(signed.body.shop.id, "station-bakery");
  assert.match(signed.setCookie, /^__Host-shopkit_session=[0-9a-f]{64}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  const stored = await env.SHOPKIT.get("user:owner@example.com");
  assert.ok(stored && !stored.includes(SIGNUP.password));
  const again = await visitor(env).call("POST", "signup", SIGNUP);
  assert.equal(again.status, 409);
  const second = await visitor(env).call("POST", "signup", { ...SIGNUP, email: "two@example.com" });
  assert.equal(second.body.shop.id, "station-bakery-2", "a taken web name gets a number");
  const demo = await visitor(env).call("POST", "signup", { ...SIGNUP, email: "three@example.com", shopName: "Corner Cafe" });
  assert.equal(demo.body.shop.id, "corner-cafe-2", "a demo shop's web name is taken too");
});

test("sign up refuses bad emails, short passwords and missing names", async () => {
  const env = makeEnv();
  const v = visitor(env);
  assert.equal((await v.call("POST", "signup", { ...SIGNUP, email: "nope" })).body.field, "email");
  assert.equal((await v.call("POST", "signup", { ...SIGNUP, password: "short" })).body.field, "password");
  assert.equal((await v.call("POST", "signup", { ...SIGNUP, shopName: "x" })).body.field, "shopName");
});

test("log in and out: one message for any wrong detail, and logging out ends the session", async () => {
  const env = makeEnv();
  await visitor(env).call("POST", "signup", SIGNUP);
  const v = visitor(env);
  const wrong = await v.call("POST", "login", { email: SIGNUP.email, password: "wrong password!!" });
  const unknown = await v.call("POST", "login", { email: "nobody@example.com", password: "wrong password!!" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error, unknown.body.error);
  assert.equal((await v.call("POST", "login", { email: SIGNUP.email, password: SIGNUP.password })).status, 200);
  assert.equal((await v.call("GET", "me")).body.shop.id, "station-bakery");
  const token = v.cookie.split("=")[1];
  await v.call("POST", "logout", {});
  assert.equal(await env.SHOPKIT.get(`session:${token}`), null);
  assert.equal((await v.call("GET", "me")).status, 401);
});

test("requests from another site, and non-JSON bodies, are refused", async () => {
  const env = makeEnv();
  const v = visitor(env);
  assert.equal((await v.call("POST", "signup", SIGNUP, { Origin: "https://evil.example" })).status, 403);
  const form = await handleApi(new Request(`${ORIGIN}/api/login`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "email=a" }), env);
  assert.equal(form.status, 415);
});

test("draft, publish, directory, unpublish", async () => {
  const env = makeEnv();
  const owner = visitor(env);
  await owner.call("POST", "signup", SIGNUP);
  assert.equal((await owner.call("POST", "shop/publish", {})).status, 400, "nothing to publish yet");

  const draft = { ...businessToDraft({ ...cafe, name: "Station Bakery", theme: { primary: "#336699", style: "clinic" } }), id: "someone-else" };
  assert.equal((await owner.call("PUT", "shop/draft", { draft: { ...draft, address: "" } })).status, 200);
  const refused = await owner.call("POST", "shop/publish", {});
  assert.equal(refused.status, 422);
  assert.ok(refused.body.errors.some((e) => e.field === "address"));

  await owner.call("PUT", "shop/draft", { draft });
  const published = await owner.call("POST", "shop/publish", {});
  assert.equal(published.status, 200);
  assert.equal(published.body.link, "/s/station-bakery/");

  const listed = await visitor(env).call("GET", "shops");
  assert.equal(listed.body.shops.length, 1);
  assert.equal(listed.body.shops[0].business.id, "station-bakery", "the owner's web name, whatever the draft says");
  assert.equal(listed.body.shops[0].business.theme.style, "clinic");

  await owner.call("POST", "shop/unpublish", {});
  assert.equal((await visitor(env).call("GET", "shops")).body.shops.length, 0);
});

test("only the signed-in owner can change their own shop", async () => {
  const env = makeEnv();
  const owner = visitor(env);
  await owner.call("POST", "signup", SIGNUP);
  const stranger = visitor(env);
  assert.equal((await stranger.call("PUT", "shop/draft", { draft: { name: "Hacked" } })).status, 401);
  assert.equal((await stranger.call("POST", "shop/publish", {})).status, 401);
  const forged = await handleApi(new Request(`${ORIGIN}/api/me`, { headers: { Cookie: "__Host-shopkit_session=" + "0".repeat(64) } }), env);
  assert.equal(forged.status, 401);
});

test("shop websites: published details and agent files, drafts only for their owner", async () => {
  const env = makeEnv();
  const owner = visitor(env);
  await owner.call("POST", "signup", SIGNUP);
  await owner.call("PUT", "shop/draft", { draft: businessToDraft({ ...cafe, name: "Station Bakery" }) });
  const stranger = visitor(env);

  assert.equal((await stranger.page("/s/station-bakery/")).status, 404, "not published yet");
  assert.equal((await stranger.page("/s/station-bakery/business.json?preview=1")).status, 404, "nobody else sees the draft");
  const preview = await owner.page("/s/station-bakery/business.json?preview=1");
  assert.equal((await preview.json()).name, "Station Bakery");
  assert.equal((await owner.page("/s/station-bakery/?preview=1")).status, 200);
  assert.equal((await stranger.page("/s/station-bakery/styles.css")).status, 200, "the template's own files are shared");

  await owner.call("POST", "shop/publish", {});
  const home = await stranger.page("/s/station-bakery/");
  assert.equal(home.status, 200);
  assert.match(home.headers.get("Content-Security-Policy"), /script-src 'self'/);
  const manifest = await (await stranger.page("/s/station-bakery/agent-manifest.json")).json();
  assert.equal(manifest.networks[0].name, "station_bakery");
  assert.equal(manifest.llm_router.base_url, `${ORIGIN}/api/llm/v1`, "the site pays for the shop's assistant");
  assert.equal(manifest.llm_router.publisher_funded, true);
  const network = await stranger.page("/s/station-bakery/station_bakery.network.json");
  assert.equal(network.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal((await network.json()).tools[0].name, "shop_assistant");
  assert.equal((await stranger.page("/s/station-bakery/.well-known/nsdeploy.json")).status, 200);
  assert.equal((await stranger.page("/s/station-bakery/other.json")).status, 404);
});

test("demo shops get a website too, and bad addresses are refused", async () => {
  const env = makeEnv();
  const v = visitor(env);
  assert.equal((await v.page("/s/corner-cafe/")).status, 200);
  assert.equal((await (await v.page("/s/corner-cafe/business.json")).json()).id, "corner-cafe");
  assert.equal((await v.page("/s/Not_A_Shop/")).status, 404);
  assert.equal((await v.page("/s/corner-cafe/../../secret")).status, 404);
  assert.equal((await v.page("/s/corner-cafe")).status, 301);
});
