// Builds the two Wrenford example sites in examples/ (the project's first demo of
// webmcp-agentify) for a target ("local" by default, or "public"):
//   1. copies the webmcp-agentify library and the vendored browser runtime into each site;
//   2. fills each site's templates (*.tmpl, *.tmpl.json) with the partner addresses from
//      sites.config.json and writes js/site-config.js;
//   3. writes a _headers file (CORS on the public agent files, CSP on the pages);
//   4. runs the reference build_network.mjs, which writes <network>.network.json, the
//      discovery files and the action bridge, and checks everything with the runtime.
//
// Usage: node scripts/build.mjs [--target local|public] [--check]
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const target = args.includes("--target") ? args[args.indexOf("--target") + 1] : "local";
const checkOnly = args.includes("--check");

const SITES = {
  "renters-guide": { network: "wrenford_renters_guide", partners: ["library"] },
  library: { network: "wrenford_library", partners: ["renters-guide"] },
};
const NETWORK_OF = { "renters-guide": "wrenford_renters_guide", library: "wrenford_library" };

const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const origins = config[target];
if (!origins) throw new Error(`No target "${target}" in sites.config.json`);

function substitutions(site) {
  const subs = {};
  for (const [name, origin] of Object.entries(origins)) {
    const key = name.toUpperCase().replace(/-/g, "_");
    subs[`${key}_ORIGIN`] = origin;
    subs[`${key}_URL`] = `${origin}/`;
    subs[`${key}_NETWORK`] = `${origin}/${NETWORK_OF[name]}`;
  }
  subs.SELF_ORIGIN = origins[site];
  return subs;
}

function fill(text, subs) {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => {
    if (!(key in subs)) throw new Error(`Unknown placeholder ${match}`);
    return subs[key];
  });
}

async function syncSite(site) {
  const dir = path.join(ROOT, "examples", site);
  await rm(path.join(dir, "runtime"), { recursive: true, force: true });
  await cp(path.join(ROOT, "vendor/agentify-website/runtime"), path.join(dir, "runtime"), { recursive: true });
  await rm(path.join(dir, "lib/webmcp-agentify"), { recursive: true, force: true });
  await mkdir(path.join(dir, "lib/webmcp-agentify"), { recursive: true });
  await cp(path.join(ROOT, "packages/webmcp-agentify/src"), path.join(dir, "lib/webmcp-agentify"), { recursive: true });
  await cp(path.join(ROOT, "packages/webmcp-agentify/README.md"), path.join(dir, "lib/webmcp-agentify/README.md"));
  await cp(path.join(ROOT, "packages/webmcp-agentify/studio"), path.join(dir, "lib/webmcp-agentify/studio"), { recursive: true });
  await rm(path.join(dir, "lib/webmcp-agentify/studio/studio.html"));
  await cp(path.join(ROOT, "packages/webmcp-agentify/studio/studio.html"), path.join(dir, "studio.html"));
}

async function fillTemplates(site) {
  const dir = path.join(ROOT, "examples", site);
  const subs = substitutions(site);
  for (const file of await readdir(dir)) {
    const match = file.match(/^(.*)\.tmpl(\.json)?$/);
    if (!match) continue;
    const out = `${match[1]}${match[2] || ""}`;
    const text = fill(await readFile(path.join(dir, file), "utf8"), subs);
    if (out.endsWith(".json")) JSON.parse(text);
    await writeFile(path.join(dir, out), text);
  }
  const peers = Object.fromEntries(SITES[site].partners.map((p) => [p, { url: `${origins[p]}/`, network: `${origins[p]}/${NETWORK_OF[p]}` }]));
  await writeFile(path.join(dir, "js/site-config.js"), `// Written by scripts/build.mjs for target "${target}". Do not edit.\nexport const SITE_CONFIG = ${JSON.stringify({ target, self: `${origins[site]}/`, peers }, null, 2)};\n`);
}

async function writeHeaders(site) {
  const dir = path.join(ROOT, "examples", site);
  const network = SITES[site].network;
  const partnerOrigins = SITES[site].partners.map((p) => origins[p]).join(" ");
  const cors = ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json"];
  // The runtime calls the visitor's chosen LLM provider from the browser, so connect-src
  // must allow any HTTPS origin. Scripts stay first-party only.
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    `connect-src 'self' https: ${partnerOrigins}`,
    `frame-src 'self' ${partnerOrigins}`,
    "worker-src 'self' blob:",
    "base-uri 'self'",
    "form-action 'self' https://openrouter.ai https://otari.ai",
    "object-src 'none'",
  ].join("; ");
  const lines = [];
  for (const file of cors) lines.push(file, "  Access-Control-Allow-Origin: *", "");
  lines.push("/runtime/sandbox-worker.js", "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'", "");
  for (const page of ["/", "/index.html", "/studio.html"]) {
    lines.push(page, `  Content-Security-Policy: ${csp}`, "  Referrer-Policy: strict-origin-when-cross-origin", "  X-Content-Type-Options: nosniff", "");
  }
  await writeFile(path.join(dir, "_headers"), lines.join("\n"));
}

function buildNetwork(site) {
  const dir = path.join("examples", site);
  const network = SITES[site].network;
  const cmd = ["vendor/agentify-website/scripts/build_network.mjs", `${dir}/${network}.hocon`, "--manifest", `${dir}/agent-manifest.json`];
  if (checkOnly) cmd.push("--check");
  const run = spawnSync(process.execPath, cmd, { cwd: ROOT, encoding: "utf8" });
  process.stdout.write(`\n=== ${site}: build_network.mjs${checkOnly ? " --check" : ""}\n${run.stdout}${run.stderr}`);
  return run.status === 0;
}

let ok = true;
for (const site of Object.keys(SITES)) {
  if (!checkOnly) {
    await syncSite(site);
    await fillTemplates(site);
    await writeHeaders(site);
  }
  ok = buildNetwork(site) && ok;
}
console.log(`\nTarget: ${target} (${Object.entries(origins).map(([k, v]) => `${k} ${v}`).join(", ")})`);
process.exit(ok ? 0 : 1);
