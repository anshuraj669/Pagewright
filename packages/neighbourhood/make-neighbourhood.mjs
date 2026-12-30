// Builds the neighbourhood site (sites/neighbourhood): one site, one page, for every shop.
//   1. For each shop in the member list: read shops/<id>/business.json and check it with
//      Storefront Wright's own checkBusiness(). A shop is listed when it passes, keeps the
//      neighbourhood's time zone and its folder matches its web name. Refused shops go in
//      the index too, with every reason, so the page can say why they are missing.
//   2. Write shops-index.json, and generate the site's agent from it (agent-files.js):
//      the network, manifest, links.json and _headers.
//   3. Copy the page (packages/neighbourhood/site), the Storefront Wright modules it uses (kit/),
//      webmcp-agentify (lib/) and the runtime, and run the reference build_network.mjs,
//      which checks the network with the runtime and writes the discovery and bridge files.
//
// The organiser's files are never touched: neighbourhood.members.json, and each shop's
// shops/<id>/business.json (the owner's, made with the page's "Add your shop" form).
//
// Usage: node packages/neighbourhood/make-neighbourhood.mjs [--target local|public] [--check]
//   With --check, writes nothing and fails when the built files are out of date.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkBusiness } from "../shop-kit/js/business.js";
import { parseHocon } from "../../vendor/agentify-website/runtime/hocon.js";
import { headersForHelper, helperNetwork, hoconForHelper, linksForHelper, manifestForHelper } from "./agent-files.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const SITE = path.join(ROOT, "sites/neighbourhood");
const MEMBERS = path.join(SITE, "neighbourhood.members.json");
/** The Storefront Wright modules the page uses, copied to kit/. */
const KIT = [["js", "business.js"], ["js", "hours.js"], ["js", "search.js"], ["js", "booking.js"], ["js", "shared-tools.js"], ["js", "draft.js"]];
/** The page's own files, copied from packages/neighbourhood/site. */
const OWNED = ["index.html", "404.html", "styles.css", "assistant.css", "favicon.svg", "site.js", "site-actions.js", "js", "bridge", "dashboard"];

/** The most reasons to keep for one problem. */
const MAX_REASONS = 10;

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Read one shop's business.json.
 *
 * :param id: The shop's folder name under shops/.
 * :param site: The site's folder.
 * :return: {business?, problems: [{problem, reasons}]}
 */
export async function readShop(id, site = SITE) {
  if (typeof id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) return { problems: [{ problem: "Not a shop folder", reasons: [`"${id}" is not a web name like corner-cafe.`] }] };
  let text;
  try {
    text = await readFile(path.join(site, "shops", id, "business.json"), "utf8");
  } catch (error) {
    return { problems: [{ problem: "business.json could not be read", reasons: [error.code === "ENOENT" ? `There is no shops/${id}/business.json.` : `${error.message}.`] }] };
  }
  let business;
  try {
    business = JSON.parse(text);
  } catch (error) {
    return { problems: [{ problem: "business.json is not valid JSON", reasons: [error.message] }] };
  }
  const check = checkBusiness(business);
  if (!check.ok) return { business, problems: [{ problem: "business.json needs fixing", reasons: check.errors.map((e) => e.message) }] };
  if (business.id !== id) return { business, problems: [{ problem: "Wrong folder", reasons: [`Its web name is "${business.id}", so it belongs in shops/${business.id}/, not shops/${id}/.`] }] };
  return { business, problems: [] };
}

/**
 * Build the index from the shops' files.
 *
 * :param list: The parsed member list.
 * :param read: The shops as readShop gives them, in the list's order.
 * :param origin: The site's address for the target, such as http://localhost:8200.
 * :param target: "local" or "public".
 * :return: The shops-index.json object.
 */
export function buildIndex(list, read, origin, target) {
  const shops = [];
  const notListed = [];
  const seen = new Set();
  const base = new URL("/", origin).href;
  list.shops.forEach((id, i) => {
    const { business, problems: found } = read[i];
    const problems = [...found];
    if (!problems.length && business.timezone !== list.timezone) problems.push({ problem: "Another time zone", reasons: [`The shop keeps time in ${business.timezone}, not the neighbourhood's ${list.timezone}.`] });
    if (!problems.length && seen.has(business.id)) problems.push({ problem: "Listed twice", reasons: [`"${business.id}" is in the member list more than once.`] });
    if (problems.length) {
      const name = typeof business?.name === "string" ? business.name.slice(0, 80) : undefined;
      notListed.push({ id: String(id), ...(name ? { name } : {}), problems: problems.map((p) => ({ problem: p.problem, reasons: p.reasons.slice(0, MAX_REASONS) })) });
      return;
    }
    seen.add(business.id);
    shops.push({ id: business.id, link: `${base}s/${business.id}/`, data: `${base}shops/${business.id}/business.json`, demo: true, business });
  });
  return { version: 2, name: list.name, about: list.about, timezone: list.timezone, target, page: base, shops, not_listed: notListed };
}

/**
 * Every file generated from the index, keyed by its path in the site.
 */
export function generatedFiles(index) {
  const network = helperNetwork(index);
  const hocon = hoconForHelper(index);
  return new Map([
    ["shops-index.json", json(index)],
    [`${network}.hocon`, hocon],
    [`${network}.network.json`, json(parseHocon(hocon))],
    ["agent-manifest.json", json(manifestForHelper(index))],
    ["links.json", json(linksForHelper(index))],
    ["_headers", headersForHelper(index)],
  ]);
}

async function copyCode() {
  for (const name of OWNED) {
    await rm(path.join(SITE, name), { recursive: true, force: true });
    await cp(path.join(HERE, "site", name), path.join(SITE, name), { recursive: true });
  }
  await rm(path.join(SITE, "kit"), { recursive: true, force: true });
  await mkdir(path.join(SITE, "kit"), { recursive: true });
  for (const [folder, file] of KIT) await cp(path.join(ROOT, "packages/shop-kit", folder, file), path.join(SITE, "kit", file));
  await rm(path.join(SITE, "lib/webmcp-agentify"), { recursive: true, force: true });
  await mkdir(path.join(SITE, "lib/webmcp-agentify"), { recursive: true });
  await cp(path.join(ROOT, "packages/webmcp-agentify/src"), path.join(SITE, "lib/webmcp-agentify"), { recursive: true });
  // Every shop's own website: one template, served at /s/<id>/ by functions/s/.
  await rm(path.join(SITE, "shop-site"), { recursive: true, force: true });
  await cp(path.join(ROOT, "packages/shop-kit/site"), path.join(SITE, "shop-site"), { recursive: true });
  await cp(path.join(ROOT, "vendor/agentify-website/templates/bridge/action-bridge.html"), path.join(SITE, "shop-site/bridge/action-bridge.html"));
  await rm(path.join(SITE, "runtime"), { recursive: true, force: true });
  await cp(path.join(ROOT, "vendor/agentify-website/runtime"), path.join(SITE, "runtime"), { recursive: true });
  // Files of earlier layouts and names.
  for (const old of ["helper.css", "millbrook_helper.hocon", "millbrook_helper.network.json"]) await rm(path.join(SITE, old), { force: true });
}

function buildNetwork(network, checkOnly) {
  const cmd = [path.join(ROOT, "vendor/agentify-website/scripts/build_network.mjs"), path.join(SITE, `${network}.hocon`), "--manifest", path.join(SITE, "agent-manifest.json")];
  if (checkOnly) cmd.push("--check");
  const run = spawnSync(process.execPath, cmd, { cwd: ROOT, encoding: "utf8" });
  return { ok: run.status === 0, output: `${run.stdout}${run.stderr}`.trim() };
}

async function main() {
  const args = process.argv.slice(2);
  const target = args.includes("--target") ? args[args.indexOf("--target") + 1] : "local";
  const checkOnly = args.includes("--check");
  const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
  const origin = config[target]?.neighbourhood;
  if (!origin) throw new Error(`sites.config.json has no "neighbourhood" address for target "${target}"`);
  const list = JSON.parse(await readFile(MEMBERS, "utf8"));
  const read = [];
  for (const id of list.shops) read.push(await readShop(id));
  const index = buildIndex(list, read, origin, target);
  const files = generatedFiles(index);
  const network = helperNetwork(index);

  if (checkOnly) {
    for (const [file, text] of files) {
      const built = await readFile(path.join(SITE, file), "utf8").catch(() => "");
      if (built !== text) {
        console.error(`✗ sites/neighbourhood: ${file} is out of date. Run npm run build.`);
        process.exit(1);
      }
    }
  } else {
    await copyCode();
    for (const [file, text] of files) await writeFile(path.join(SITE, file), text);
  }
  const built = buildNetwork(network, checkOnly);
  if (!built.ok) {
    console.error(`✗ sites/neighbourhood: build_network.mjs found problems:\n${built.output.replace(/^/gm, "    ")}`);
    process.exit(1);
  }
  console.log(`✓ sites/neighbourhood: ${list.name}, ${index.shops.length} shop(s) listed (target ${target}, ${index.page})`);
  for (const shop of index.shops) console.log(`    listed      ${shop.business.name}  ${shop.link}`);
  for (const refused of index.not_listed) {
    console.log(`    not listed  ${refused.name ?? refused.id}`);
    for (const p of refused.problems) console.log(`                ${p.problem}: ${p.reasons.length} reason(s), first: ${p.reasons[0]}`);
  }
  if (process.env.VERBOSE) console.log(built.output.replace(/^/gm, "    "));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
