// The neighbourhood's join check: what a resident's browser on the helper would find when
// it calls a member shop. It runs the agentify-website skill's own check_partner.mjs
// (PartnerCheck) against the shop's network.
//
// A shop in this repo is checked from its folder, with the headers its own _headers file
// gives, as Cloudflare Pages or Netlify would send them. That is stricter than
// serve_site.mjs, which adds CORS itself: a shop whose _headers forgets CORS fails here,
// as it would once deployed. A shop with only an address is checked over HTTP.
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { PartnerCheck } from "../../vendor/agentify-website/scripts/check_partner.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".hocon": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

/**
 * Parse a _headers file (the Cloudflare Pages and Netlify format): a path pattern on its
 * own line, then indented "Name: value" lines. A "*" in a pattern matches anything.
 *
 * :param text: The file's text.
 * :return: [{pattern: RegExp, headers: [[name, value]]}]
 */
export function parseHeadersFile(text) {
  const rules = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      const source = line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
      rules.push({ pattern: new RegExp(`^${source}$`), headers: [] });
    } else if (rules.length) {
      const at = line.indexOf(":");
      if (at > 0) rules.at(-1).headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    }
  }
  return rules;
}

/**
 * A fetch that serves one site folder as a static host would, at the site's address.
 * Requests to any other origin are refused, like a host that is not there.
 *
 * :param folder: The site's folder.
 * :param base: The site's address, such as http://127.0.0.1:8190/.
 * :return: A fetch(url, init) function.
 */
export function folderFetch(folder, base) {
  const root = path.resolve(folder);
  const origin = new URL(base).origin;
  let rules = null;
  return async (input) => {
    const url = new URL(String(input));
    if (url.origin !== origin) throw new TypeError(`fetch failed: ${url.origin} is not served here`);
    rules ??= parseHeadersFile(await readFile(path.join(root, "_headers"), "utf8").catch(() => ""));
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) return new Response("", { status: 404 });
    if (await stat(file).then((s) => s.isDirectory(), () => false)) file = path.join(file, "index.html");
    const body = await readFile(file).catch(() => null);
    if (body === null) return new Response("Not found", { status: 404 });
    const headers = new Headers({ "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    for (const rule of rules) {
      if (rule.pattern.test(url.pathname)) for (const [name, value] of rule.headers) headers.set(name, value);
    }
    return new Response(body, { status: 200, headers });
  };
}

/**
 * Run check_partner.mjs's checks on one network, without printing.
 *
 * :param networkUrl: The shop's network address, such as http://127.0.0.1:8190/corner_cafe.
 * :param callerOrigin: The helper's own origin, sent as Origin.
 * :param fetchImpl: The fetch to use.
 * :return: {ok, errors, warnings}
 */
export async function checkPartner(networkUrl, callerOrigin, fetchImpl) {
  const check = new PartnerCheck({ url: networkUrl, origin: callerOrigin }, fetchImpl, () => {});
  try {
    await check.run();
  } catch (error) {
    check.errors.push(`The check stopped: ${error.message}`);
  }
  return { ok: check.errors.length === 0, errors: [...check.errors], warnings: [...check.warnings] };
}
