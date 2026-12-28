// The JSON API behind the owners' dashboard and the neighbourhood directory, for
// Cloudflare Pages Functions (functions/api/[[path]].js). Storage is one KV namespace,
// bound as SHOPKIT:
//   user:<email>    {email, salt, hash, iterations, shopId, created}
//   session:<token> {email}                       expires after SESSION_SECONDS
//   shop:<id>       {id, owner, draft, updatedAt}  the dashboard's working copy
//   pub:<id>        {business, publishedAt}        what the shop's website shows
//   rate:<what>:<ip> a counter that expires, to slow down guessing and spam (off when
//                    SHOPKIT_LOCAL_DEV is "1", which only npm run serve sets)
// Anyone can create an account; a site goes live the moment its owner publishes it.
// /api/llm/v1/... is the site-paid model route (llm-proxy.js), which uses no storage.

import { THEMES, checkBusiness } from "../js/business.js";
import { draftToBusiness, slugFor } from "../js/draft.js";
import { FREE_PATH, handleLlm } from "./llm-proxy.js";
import { SESSION_SECONDS, cleanEmail, clearedCookie, hashPassword, passwordProblem, randomHex, sessionCookie, sessionToken, verifyPassword } from "./auth.js";

const MAX_BODY = 200_000;
const MAX_DIRECTORY = 200;
/** Web names that would be confusing as shop addresses. */
const RESERVED = new Set(["admin", "api", "dashboard", "login", "shops", "shop-site", "s", "www", "help", "support", "millbrook"]);

export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function reply(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

/** Read a JSON body, refusing other content types, other sites and large bodies. */
async function readJson(request) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, "Requests must come from this site.");
  if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) throw new HttpError(415, "Send JSON.");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, "That is too much data.");
  try {
    const value = JSON.parse(text || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new HttpError(400, "The request is not valid JSON.");
  }
}

/** Count an action for this visitor; refuse once it passes the limit in the window. */
async function limit(env, request, what, max, seconds) {
  // Local development only (npm run serve sets it): the browser tests sign up many times.
  if (env.SHOPKIT_LOCAL_DEV === "1") return;
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const key = `rate:${what}:${ip}`;
  const count = Number(await env.SHOPKIT.get(key)) || 0;
  if (count >= max) throw new HttpError(429, "Too many tries. Wait a few minutes and try again.");
  await env.SHOPKIT.put(key, String(count + 1), { expirationTtl: Math.max(60, seconds) });
}

const getJson = async (env, key) => {
  const text = await env.SHOPKIT.get(key);
  return text ? JSON.parse(text) : null;
};
const putJson = (env, key, value, options) => env.SHOPKIT.put(key, JSON.stringify(value), options);

/** Whether a web name is free: not reserved, not a demo shop, not another owner's. */
async function idIsFree(env, id) {
  if (!ID_PATTERN.test(id) || id.length > 40 || RESERVED.has(id)) return false;
  if (await env.SHOPKIT.get(`shop:${id}`)) return false;
  if (env.ASSETS) {
    const demo = await env.ASSETS.fetch(new Request(`https://assets.local/shops/${id}/business.json`));
    if (demo.ok) return false;
  }
  return true;
}

/** A free web name made from the shop's name: corner-cafe, then corner-cafe-2 and so on. */
async function freeIdFor(env, name) {
  const base = (slugFor(name) || "my-shop").slice(0, 34).replace(/-+$/, "") || "my-shop";
  for (let n = 1; n <= 50; n += 1) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (await idIsFree(env, id)) return id;
  }
  return `${base}-${randomHex(3)}`;
}

async function startSession(env, email) {
  const token = randomHex(32);
  await putJson(env, `session:${token}`, { email }, { expirationTtl: SESSION_SECONDS });
  return sessionCookie(token);
}

/** The signed-in owner and their shop, or an error when nobody is signed in. */
async function owner(env, request) {
  const token = sessionToken(request);
  const session = token ? await getJson(env, `session:${token}`) : null;
  const user = session ? await getJson(env, `user:${session.email}`) : null;
  if (!user) throw new HttpError(401, "Please log in.");
  const shop = await getJson(env, `shop:${user.shopId}`);
  return { token, user, shop };
}

async function shopState(env, shop) {
  const published = await getJson(env, `pub:${shop.id}`);
  return {
    id: shop.id,
    link: `/s/${shop.id}/`,
    draft: shop.draft,
    updatedAt: shop.updatedAt,
    published: Boolean(published),
    publishedAt: published?.publishedAt ?? null,
  };
}

/** The business a draft makes, with the owner's web name whatever the draft says. */
export function businessFromDraft(draft, id) {
  const { business } = draftToBusiness({ ...draft, id, idEdited: true });
  business.id = id;
  if (business.theme?.style && !Object.hasOwn(THEMES, business.theme.style)) delete business.theme.style;
  return business;
}

const routes = {
  async "POST signup"(request, env) {
    const body = await readJson(request);
    // Generous enough for a room of judges or a class behind one network address.
    await limit(env, request, "signup", 40, 3600);
    const email = cleanEmail(body.email);
    if (!email) throw new HttpError(400, "Enter a valid email address.", { field: "email" });
    const problem = passwordProblem(body.password);
    if (problem) throw new HttpError(400, problem, { field: "password" });
    const name = String(body.shopName ?? "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 80) throw new HttpError(400, "Enter your shop's name (2 to 80 characters).", { field: "shopName" });
    if (await env.SHOPKIT.get(`user:${email}`)) throw new HttpError(409, "There is already an account with this email. Log in instead.", { field: "email" });
    const id = await freeIdFor(env, name);
    const now = new Date().toISOString();
    await putJson(env, `user:${email}`, { email, ...(await hashPassword(body.password)), shopId: id, created: now });
    await putJson(env, `shop:${id}`, { id, owner: email, draft: null, updatedAt: now, name });
    return reply(201, { email, shop: { id, name, link: `/s/${id}/`, draft: null, published: false } }, { "Set-Cookie": await startSession(env, email) });
  },

  async "POST login"(request, env) {
    const body = await readJson(request);
    await limit(env, request, "login", 40, 600);
    const email = cleanEmail(body.email);
    const user = email ? await getJson(env, `user:${email}`) : null;
    // The same message for an unknown email and a wrong password.
    if (!user || !(await verifyPassword(String(body.password ?? ""), user))) throw new HttpError(401, "That email and password do not match.");
    return reply(200, { email }, { "Set-Cookie": await startSession(env, email) });
  },

  async "POST logout"(request, env) {
    const token = sessionToken(request);
    if (token) await env.SHOPKIT.delete(`session:${token}`);
    return reply(200, { ok: true }, { "Set-Cookie": clearedCookie() });
  },

  async "GET me"(request, env) {
    const { user, shop } = await owner(env, request);
    return reply(200, { email: user.email, shop: { ...(await shopState(env, shop)), name: shop.name } });
  },

  async "PUT shop/draft"(request, env) {
    const body = await readJson(request);
    const { shop } = await owner(env, request);
    if (!body.draft || typeof body.draft !== "object" || Array.isArray(body.draft)) throw new HttpError(400, "The draft must be an object.");
    const next = { ...shop, draft: { ...body.draft, id: shop.id, idEdited: true }, updatedAt: new Date().toISOString() };
    if (typeof next.draft.name === "string" && next.draft.name.trim()) next.name = next.draft.name.trim().slice(0, 80);
    await putJson(env, `shop:${shop.id}`, next);
    return reply(200, { savedAt: next.updatedAt });
  },

  async "POST shop/publish"(request, env) {
    await readJson(request);
    const { shop } = await owner(env, request);
    if (!shop.draft) throw new HttpError(400, "Fill in your shop's details first.");
    const business = businessFromDraft(shop.draft, shop.id);
    const check = checkBusiness(business);
    if (!check.ok) throw new HttpError(422, "Some details need fixing before your site can go live.", { errors: check.errors });
    const publishedAt = new Date().toISOString();
    await putJson(env, `pub:${shop.id}`, { business, publishedAt });
    return reply(200, { published: true, publishedAt, link: `/s/${shop.id}/` });
  },

  async "POST shop/unpublish"(request, env) {
    await readJson(request);
    const { shop } = await owner(env, request);
    await env.SHOPKIT.delete(`pub:${shop.id}`);
    return reply(200, { published: false });
  },

  async "GET shops"(request, env) {
    const listed = await env.SHOPKIT.list({ prefix: "pub:", limit: MAX_DIRECTORY });
    const shops = [];
    for (const key of listed.keys) {
      const entry = await getJson(env, key.name);
      if (entry && checkBusiness(entry.business).ok) {
        const id = entry.business.id;
        shops.push({ id, link: `/s/${id}/`, data: `/s/${id}/business.json`, business: entry.business, publishedAt: entry.publishedAt });
      }
    }
    return reply(200, { version: 1, shops }, { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" });
  },
};

/**
 * Answer one /api/ request.
 *
 * :param request: The Request.
 * :param env: {SHOPKIT: KV namespace, ASSETS?: the site's static files}
 * :return: The Response.
 */
export async function handleApi(request, env) {
  const url = new URL(request.url);
  // The site-paid model route needs no storage: it counts in the edge cache.
  if (url.pathname === FREE_PATH || url.pathname.startsWith(`${FREE_PATH}/`)) return handleLlm(request, env ?? {});
  const route = routes[`${request.method} ${url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "")}`];
  if (!route) return reply(404, { error: "No such API." });
  if (!env?.SHOPKIT) return reply(503, { error: "Storage is not set up on this server." });
  try {
    return await route(request, env);
  } catch (error) {
    if (error instanceof HttpError) return reply(error.status, { error: error.message, ...error.extra });
    console.error(error);
    return reply(500, { error: "Something went wrong. Try again." });
  }
}
