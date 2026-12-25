// The live preview's service worker. It makes preview/ look exactly like the shop site
// the owner will download:
//   - files generated from the form (business.json, the agent network, the manifest...)
//     come from the "shopkit-preview" cache, which the form page fills;
//   - every other file comes from the kit, by the same mapping the zip uses
//     (kit/files.json): runtime/ -> kit/runtime/, lib/webmcp-agentify/ ->
//     kit/webmcp-agentify/src/, everything else -> kit/shop-kit/template/.
// Nothing leaves the browser: the preview needs no server beyond these static files.

const CACHE = "shopkit-preview";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function kitPath(rel) {
  if (rel.startsWith("runtime/")) return `kit/${rel}`;
  if (rel.startsWith("lib/webmcp-agentify/")) return `kit/webmcp-agentify/src/${rel.slice("lib/webmcp-agentify/".length)}`;
  return `kit/shop-kit/template/${rel}`;
}

self.addEventListener("fetch", (event) => {
  const scope = self.registration.scope; // ends with /preview/
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || !url.href.startsWith(scope)) return;
  const rel = decodeURIComponent(url.pathname.slice(new URL(scope).pathname.length)) || "index.html";
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(new URL(rel, scope).href);
    if (hit) return hit;
    if (rel.split("/").includes("..")) return new Response("Not found", { status: 404 });
    const root = new URL("../", scope);
    const response = await fetch(new URL(kitPath(rel), root), { cache: "no-cache" });
    // A new Response has no URL of its own, so the page sees the preview/ address, and
    // modules resolve their relative imports (../lib/...) inside preview/, as in the
    // downloaded site, not inside kit/.
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
  })());
});
