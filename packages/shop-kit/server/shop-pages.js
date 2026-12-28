// Every shop's own website, at /s/<id>/ (functions/s/[[path]].js). The page itself is one
// static template (/shop-site/), the same for every shop; what makes it a shop's site is
// its business.json and agent files, which this handler makes from the published details.
// Demo shops that ship with the site (/shops/<id>/business.json) get a website the same way.
//
//   /s/<id>/                     the template's index.html, with the page's CSP
//   /s/<id>/business.json        the published details (?preview: the owner's draft)
//   /s/<id>/agent-manifest.json, <network>.network.json, links.json, .well-known/... (made here)
//   /s/<id>/runtime|lib|kit/...  the site's shared files
//   /s/<id>/anything-else        the template's own file

import { checkBusiness } from "../js/business.js";
import { sessionToken } from "./auth.js";
import { ID_PATTERN, businessFromDraft } from "./api.js";
import { siteFiles } from "./site-files.js";

/** The CSP of a shop's page: the same rules as the neighbourhood page. */
export const SHOP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "connect-src 'self' https:",
  "frame-src 'self'",
  "worker-src 'self' blob:",
  "base-uri 'self'",
  "form-action 'self' https://openrouter.ai https://otari.ai",
  "object-src 'none'",
].join("; ");

const SHARED = ["runtime/", "lib/", "kit/"];
const TYPES = { json: "application/json; charset=utf-8", hocon: "text/plain; charset=utf-8" };

/**
 * A static file of the site. Cloudflare Pages answers "x.html" with a redirect to "x", so
 * follow up to two same-site redirects.
 */
async function asset(env, path) {
  let url = new URL(path, "https://assets.local");
  for (let hop = 0; hop < 3; hop += 1) {
    const response = await env.ASSETS.fetch(new Request(url));
    const location = response.headers.get("Location");
    if (![301, 302, 307, 308].includes(response.status) || !location) return response;
    url = new URL(location, url);
    if (url.host !== "assets.local") return response;
  }
  return new Response("Too many redirects", { status: 508 });
}

/** A copy of a static response with extra headers. */
function withHeaders(response, headers) {
  const copy = new Response(response.body, response);
  for (const [key, value] of Object.entries(headers)) copy.headers.set(key, value);
  return copy;
}

function notFound(message = "There is no shop website at this address.") {
  return new Response(message, { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
}

/** The shop's published business: an owner's from storage, else a demo shop's file. */
async function publishedBusiness(env, id) {
  const stored = await env.SHOPKIT?.get(`pub:${id}`);
  if (stored) return JSON.parse(stored).business;
  const demo = await asset(env, `/shops/${id}/business.json`);
  if (!demo.ok) return null;
  try {
    const business = await demo.json();
    return checkBusiness(business).ok && business.id === id ? business : null;
  } catch {
    return null;
  }
}

/** The owner's working copy, for the dashboard's preview; null for anyone else. */
async function draftBusiness(env, request, id) {
  const token = sessionToken(request);
  const session = token ? JSON.parse((await env.SHOPKIT?.get(`session:${token}`)) ?? "null") : null;
  const user = session ? JSON.parse((await env.SHOPKIT.get(`user:${session.email}`)) ?? "null") : null;
  if (!user || user.shopId !== id) return null;
  const shop = JSON.parse((await env.SHOPKIT.get(`shop:${id}`)) ?? "null");
  return shop?.draft ? businessFromDraft(shop.draft, id) : null;
}

/**
 * Answer one /s/ request.
 *
 * :param request: The Request.
 * :param env: {SHOPKIT?: KV namespace, ASSETS: the site's static files}
 * :return: The Response.
 */
export async function handleShop(request, env) {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/s\/([^/]+)(\/.*)?$/);
  if (!match || !ID_PATTERN.test(match[1])) return notFound();
  const id = match[1];
  if (match[2] === undefined) return Response.redirect(`${url.origin}/s/${id}/${url.search}`, 301);
  const rest = match[2].slice(1);
  if (rest.includes("..")) return notFound();

  // Shared files do not depend on the shop.
  if (SHARED.some((prefix) => rest.startsWith(prefix))) return asset(env, `/${rest}`);

  const preview = url.searchParams.has("preview");
  if (rest === "business.json" && preview) {
    const draft = await draftBusiness(env, request, id);
    if (!draft) return notFound("Log in to the dashboard to preview this shop.");
    return new Response(`${JSON.stringify(draft, null, 2)}\n`, { headers: { "Content-Type": TYPES.json, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }

  // The page's own files (styles, scripts, the bridge page) are the same for every shop.
  const generated = rest === "" || rest.endsWith(".json") || rest.endsWith(".hocon");
  if (generated) {
    const business = await publishedBusiness(env, id);
    // An unpublished shop's owner may still open the page itself, for the preview.
    if (!business && !(rest === "" && preview)) return notFound("This shop has not published its website yet.");
    if (business) {
      const files = siteFiles(business, url.origin);
      if (Object.hasOwn(files, rest)) {
        const type = TYPES[rest.split(".").pop()] ?? "text/plain; charset=utf-8";
        return new Response(files[rest], {
          headers: { "Content-Type": type, "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" },
        });
      }
      if (rest !== "") return notFound();
    }
  }

  const file = rest === "" ? "index.html" : rest;
  const response = await asset(env, `/shop-site/${file}`);
  if (!response.ok) return notFound();
  if (file.endsWith(".html") || (response.headers.get("Content-Type") ?? "").startsWith("text/html")) {
    return withHeaders(response, { "Content-Security-Policy": SHOP_CSP, "Referrer-Policy": "strict-origin-when-cross-origin", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" });
  }
  return response;
}
