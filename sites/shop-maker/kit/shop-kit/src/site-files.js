// Every file of a shop site that comes from business.json, as text, keyed by its path in
// the site. make-shop.mjs writes them in Node; the shop form (maker) puts them in the
// downloaded zip and the live preview. Both get the same bytes, and the reference
// build_network.mjs then rewrites the network and discovery files identically (a test
// checks this), so a shop made with the form is the same as one built from the repo.
//
// parseHocon comes from the browser runtime (runtime/hocon.js). It is passed in, so this
// module has no path to the runtime and works from both the repo and the maker site.

import { hoconForShop, linksForShop, manifestForShop, networkFor } from "./agent-files.js";

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * The _headers file for Cloudflare Pages or Netlify: CORS on the public agent files, so
 * other sites' browsers can load this shop's network, and a CSP on the page.
 *
 * :param network: The network name.
 * :return: The file's text.
 */
export function headersFor(network) {
  const cors = ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/business.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json"];
  // The runtime calls the visitor's chosen LLM provider from the browser, so connect-src
  // allows any HTTPS origin. Scripts stay first-party only. A shop calls no partner site.
  const csp = [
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
  const lines = [];
  for (const file of cors) lines.push(file, "  Access-Control-Allow-Origin: *", "");
  lines.push("/runtime/sandbox-worker.js", "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'", "");
  for (const page of ["/", "/index.html"]) {
    lines.push(page, `  Content-Security-Policy: ${csp}`, "  Referrer-Policy: strict-origin-when-cross-origin", "  X-Content-Type-Options: nosniff", "");
  }
  return lines.join("\n");
}

/**
 * The files generated from a checked business.json.
 *
 * :param business: A checked business.
 * :param parseHocon: The runtime's HOCON parser.
 * :return: A Map of site path -> text.
 */
export function generatedFiles(business, parseHocon) {
  const network = networkFor(business);
  const hocon = hoconForShop(business);
  const manifest = manifestForShop(business);
  const files = new Map();
  files.set("business.json", json(business));
  files.set(`${network}.hocon`, hocon);
  // What build_network.mjs writes: the parsed network, and copies of manifest parts.
  files.set(`${network}.network.json`, json(parseHocon(hocon)));
  files.set("agent-manifest.json", json(manifest));
  files.set("links.json", json(linksForShop(business)));
  files.set("agent-mcp.json", json(manifest.agent_mcp));
  files.set(".well-known/nsdeploy.json", json(manifest.linking));
  files.set(".well-known/nsdeploy-agent.json", json(manifest.agent_mcp));
  files.set("bridge/agent-manifest.json", json({ networks: [{ name: network }], actions: { version: 1, module: "./bridge-actions.js" } }));
  files.set("_headers", headersFor(network));
  return files;
}
