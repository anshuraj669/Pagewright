// Builds shop sites. For each shop folder holding a business.json, it:
//   1. checks business.json and stops on the owner's mistakes;
//   2. copies the Shop Kit template, the webmcp-agentify library and the vendored
//      browser runtime next to it;
//   3. writes every file generated from business.json (src/site-files.js, the same code
//      the shop form uses): the network, manifest, links.json, discovery files and
//      _headers (CORS on the public agent files, CSP on the page);
//   4. runs the reference build_network.mjs, which checks everything with the runtime
//      and rewrites the network, discovery and bridge files (identically: a test checks).
//
// Usage: node packages/shop-kit/make-shop.mjs [--check] [shop folder ...]
//   With no folders, builds every folder in sites/shops/ that has a business.json.
//   With --check, writes nothing and only runs step 1 and build_network.mjs --check.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkBusiness } from "./template/js/business.js";
import { networkFor } from "./src/agent-files.js";
import { generatedFiles } from "./src/site-files.js";
import { parseHocon } from "../../vendor/agentify-website/runtime/hocon.js";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(KIT, "../..");
// The template's files and folders that the build owns. business.json is the owner's
// and is never touched.
const OWNED = ["index.html", "styles.css", "assistant.css", "favicon.svg", "site.js", "site-actions.js", "js", "bridge"];
// Written from business.json or by build_network.mjs.
const GENERATED = ["agent-manifest.json", "links.json", "agent-mcp.json", ".well-known", "_headers"];

async function exists(file) {
  return stat(file).then(() => true, () => false);
}

async function shopFolders(args) {
  if (args.length) return args.map((a) => path.resolve(a));
  const base = path.join(ROOT, "sites/shops");
  const found = [];
  for (const entry of await readdir(base, { withFileTypes: true })) {
    if (entry.isDirectory() && await exists(path.join(base, entry.name, "business.json"))) found.push(path.join(base, entry.name));
  }
  return found;
}

async function copyCode(dir) {
  for (const name of OWNED) {
    await rm(path.join(dir, name), { recursive: true, force: true });
    await cp(path.join(KIT, "template", name), path.join(dir, name), { recursive: true });
  }
  const lib = path.join(dir, "lib/webmcp-agentify");
  await rm(lib, { recursive: true, force: true });
  await mkdir(lib, { recursive: true });
  await cp(path.join(ROOT, "packages/webmcp-agentify/src"), lib, { recursive: true });
  await rm(path.join(dir, "runtime"), { recursive: true, force: true });
  await cp(path.join(ROOT, "vendor/agentify-website/runtime"), path.join(dir, "runtime"), { recursive: true });
}

async function writeAgentFiles(dir, business) {
  // A renamed shop must not keep serving its old network.
  for (const entry of await readdir(dir)) {
    if (/\.(hocon|network\.json)$/.test(entry)) await rm(path.join(dir, entry));
  }
  for (const name of GENERATED) await rm(path.join(dir, name), { recursive: true, force: true });
  for (const [file, text] of generatedFiles(business, parseHocon)) {
    // business.json is the owner's: keep their file exactly as they wrote it.
    if (file === "business.json") continue;
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await writeFile(path.join(dir, file), text);
  }
}

function buildNetwork(dir, network, checkOnly) {
  const cmd = [path.join(ROOT, "vendor/agentify-website/scripts/build_network.mjs"), path.join(dir, `${network}.hocon`), "--manifest", path.join(dir, "agent-manifest.json")];
  if (checkOnly) cmd.push("--check");
  const run = spawnSync(process.execPath, cmd, { cwd: ROOT, encoding: "utf8" });
  return { ok: run.status === 0, output: `${run.stdout}${run.stderr}`.trim() };
}

/**
 * Build one shop folder.
 *
 * :param dir: The shop folder, holding business.json.
 * :param checkOnly: Check without writing.
 * :return: True when the shop built and passed every check.
 */
async function makeShop(dir, checkOnly) {
  const label = path.relative(ROOT, dir);
  let business;
  try {
    business = JSON.parse(await readFile(path.join(dir, "business.json"), "utf8"));
  } catch (error) {
    console.error(`✗ ${label}: business.json could not be read: ${error.message}`);
    return false;
  }
  const check = checkBusiness(business);
  if (!check.ok) {
    console.error(`✗ ${label}: business.json needs fixing:`);
    for (const e of check.errors) console.error(`    ${e.field || "(file)"}: ${e.message}`);
    return false;
  }
  const network = networkFor(business);
  if (!checkOnly) {
    await copyCode(dir);
    await writeAgentFiles(dir, business);
  }
  const built = buildNetwork(dir, network, checkOnly);
  if (!built.ok) {
    console.error(`✗ ${label}: build_network.mjs found problems:\n${built.output.replace(/^/gm, "    ")}`);
    return false;
  }
  console.log(`✓ ${label}: ${business.name} (network ${network})`);
  if (process.env.VERBOSE) console.log(built.output.replace(/^/gm, "    "));
  return true;
}

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const folders = await shopFolders(args.filter((a) => a !== "--check"));
if (!folders.length) {
  console.error("No shop folders found. Put a business.json in sites/shops/<name>/.");
  process.exit(1);
}
let ok = true;
for (const dir of folders) ok = (await makeShop(dir, checkOnly)) && ok;
process.exit(ok ? 0 : 1);
