// Builds the neighbourhood helper (sites/neighbourhood) from its member list. This is the
// "join" step: a shop is in when it passes, and the helper's agent is regenerated to match.
//   1. For each member: read its business.json and check it with the Shop Kit's own
//      checkBusiness(); then run check_partner.mjs's checks on its network, as a
//      resident's browser on the helper would (join.js). A shop in this repo is read from
//      its folder with the headers its own _headers file gives; one with only an address,
//      over HTTP.
//   2. List the shops that pass every check and keep the neighbourhood's time zone.
//      Refused shops go in the index too, with every problem, so the page can say why.
//   3. Write shops-index.json, and generate the helper's agent from it (agent-files.js):
//      one partner tool per listed shop, allowed_peers, link_labels, links.json, _headers.
//   4. Copy the page, the Shop Kit modules it reuses, webmcp-agentify and the runtime, and
//      run the reference build_network.mjs, which checks the network with the runtime and
//      writes the discovery and bridge files.
//
// The member list, sites/neighbourhood/neighbourhood.members.json, is the organiser's
// file, and is never touched. Each member names a site in sites.config.json, or gives a url.
//
// Usage: node packages/neighbourhood/make-neighbourhood.mjs [--target local|public] [--check]
//   With --check, writes nothing and fails when the built files are out of date.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkBusiness } from "../shop-kit/template/js/business.js";
import { networkFor } from "../shop-kit/src/agent-files.js";
import { parseHocon } from "../../vendor/agentify-website/runtime/hocon.js";
import { headersForHelper, helperNetwork, hoconForHelper, linksForHelper, manifestForHelper } from "./agent-files.js";
import { checkPartner, folderFetch } from "./join.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const SITE = path.join(ROOT, "sites/neighbourhood");
const MEMBERS = path.join(SITE, "neighbourhood.members.json");
const KIT_MODULES = ["business.js", "hours.js", "search.js"];
const OWNED = ["index.html", "helper.css", "favicon.svg", "site.js", "site-actions.js", "js", "bridge"];

/** The most reasons to keep for one problem. */
const MAX_REASONS = 10;

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function readJson(fetchImpl, url, what) {
  let response;
  try {
    response = await fetchImpl(url);
  } catch (error) {
    return { problem: `${what} could not be read`, reasons: [`${error.message}.`] };
  }
  if (!response.ok) return { problem: `${what} could not be read`, reasons: [response.status === 404 ? `There is no ${what}.` : `It answered ${response.status}, not 200.`] };
  try {
    return { value: JSON.parse(await response.text()) };
  } catch (error) {
    return { problem: `${what} is not valid JSON`, reasons: [error.message] };
  }
}

/**
 * Check one member as the helper would call it.
 *
 * :param member: {site?, url?, folder?} from the member list.
 * :param origins: The target's site addresses from sites.config.json.
 * :param helperOrigin: The helper's own origin, sent as Origin.
 * :param httpFetch: The fetch for members with no folder.
 * :return: {url, business?, network?, problems: [{problem, reasons}]}
 */
export async function joinMember(member, origins, helperOrigin, httpFetch = fetch) {
  const base = member.url ?? (member.site && origins[member.site] ? `${origins[member.site]}/` : null);
  if (!base) return { url: null, problems: [{ problem: "No address", reasons: [`"${member.site ?? "?"}" has no address in sites.config.json and no url.`] }] };
  const url = new URL(base).href;
  const fetchImpl = member.folder ? folderFetch(path.resolve(ROOT, member.folder), url) : httpFetch;
  const problems = [];

  const read = await readJson(fetchImpl, new URL("business.json", url), "business.json");
  const business = read.value;
  if (read.problem) problems.push({ problem: read.problem, reasons: read.reasons });
  else {
    const check = checkBusiness(business);
    if (!check.ok) problems.push({ problem: "business.json needs fixing", reasons: check.errors.map((e) => e.message) });
  }

  // The network named in the shop's own manifest: what a caller would run.
  const manifest = await readJson(fetchImpl, new URL("agent-manifest.json", url), "agent-manifest.json");
  const name = manifest.value?.networks?.[0]?.name;
  let network = null;
  if (manifest.problem) problems.push({ problem: "Its assistant can't be called", reasons: manifest.reasons.map((r) => `agent-manifest.json: ${r}`) });
  else if (typeof name !== "string" || !/^[a-z0-9_]+$/.test(name)) problems.push({ problem: "Its assistant can't be called", reasons: ["agent-manifest.json names no network."] });
  else {
    network = `${url}${name}`;
    const partner = await checkPartner(network, helperOrigin, fetchImpl);
    if (!partner.ok) problems.push({ problem: "Its assistant can't be called", reasons: partner.errors });
    else if (!problems.length && name !== networkFor(business)) problems.push({ problem: "Its assistant can't be called", reasons: [`Its manifest names the network "${name}", but its web name "${business.id}" gives "${networkFor(business)}". Rebuild the shop.`] });
  }
  return { url, ...(business && typeof business === "object" ? { business } : {}), network, problems };
}

/**
 * Build the index from the joined members.
 *
 * :param list: The parsed member list.
 * :param joined: The members as joinMember gives them, in the same order.
 * :param target: "local" or "public".
 * :return: The shops-index.json object.
 */
export function buildIndex(list, joined, target) {
  const shops = [];
  const notListed = [];
  const seen = new Set();
  list.members.forEach((member, i) => {
    const got = joined[i];
    const problems = [...got.problems];
    const business = got.business;
    if (!problems.length && business.timezone !== list.timezone) problems.push({ problem: "Another time zone", reasons: [`The shop keeps time in ${business.timezone}, not the neighbourhood's ${list.timezone}.`] });
    if (!problems.length && seen.has(business.id)) problems.push({ problem: "Web name taken", reasons: [`Another shop already uses the web name "${business.id}".`] });
    if (problems.length) {
      const name = typeof business?.name === "string" ? business.name.slice(0, 80) : undefined;
      notListed.push({ site: member.site ?? null, url: got.url, ...(name ? { name } : {}), problems: problems.map((p) => ({ problem: p.problem, reasons: p.reasons.slice(0, MAX_REASONS) })) });
      return;
    }
    seen.add(business.id);
    shops.push({ url: got.url, network: got.network, ask_tool: networkFor(business), business });
  });
  return { version: 1, name: list.name, about: list.about, timezone: list.timezone, target, shops, not_listed: notListed };
}

/**
 * Every file generated from the index, keyed by its path in the site.
 */
export function generatedFiles(index) {
  const network = helperNetwork(index);
  const manifest = manifestForHelper(index);
  const hocon = hoconForHelper(index);
  return new Map([
    ["shops-index.json", json(index)],
    [`${network}.hocon`, hocon],
    [`${network}.network.json`, json(parseHocon(hocon))],
    ["agent-manifest.json", json(manifest)],
    ["links.json", json(linksForHelper(index))],
    ["_headers", headersForHelper(index)],
  ]);
}

async function copyCode() {
  for (const name of OWNED) {
    await rm(path.join(SITE, name), { recursive: true, force: true });
    await cp(path.join(HERE, "site", name), path.join(SITE, name), { recursive: true });
  }
  await cp(path.join(ROOT, "packages/shop-kit/template/assistant.css"), path.join(SITE, "assistant.css"));
  await rm(path.join(SITE, "kit"), { recursive: true, force: true });
  await mkdir(path.join(SITE, "kit"), { recursive: true });
  for (const file of KIT_MODULES) await cp(path.join(ROOT, "packages/shop-kit/template/js", file), path.join(SITE, "kit", file));
  await rm(path.join(SITE, "lib/webmcp-agentify"), { recursive: true, force: true });
  await mkdir(path.join(SITE, "lib/webmcp-agentify"), { recursive: true });
  await cp(path.join(ROOT, "packages/webmcp-agentify/src"), path.join(SITE, "lib/webmcp-agentify"), { recursive: true });
  await rm(path.join(SITE, "runtime"), { recursive: true, force: true });
  await cp(path.join(ROOT, "vendor/agentify-website/runtime"), path.join(SITE, "runtime"), { recursive: true });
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
  const origins = config[target];
  if (!origins) throw new Error(`No target "${target}" in sites.config.json`);
  if (!origins.neighbourhood) throw new Error(`sites.config.json has no "neighbourhood" address for target "${target}"`);
  const helperOrigin = new URL(origins.neighbourhood).origin;
  const list = JSON.parse(await readFile(MEMBERS, "utf8"));
  const joined = [];
  for (const member of list.members) joined.push(await joinMember(member, origins, helperOrigin));
  const index = buildIndex(list, joined, target);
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
  console.log(`✓ sites/neighbourhood: ${list.name}, ${index.shops.length} shop(s) listed (target ${target}, network ${network})`);
  for (const shop of index.shops) console.log(`    listed      ${shop.business.name}  ${shop.network}  (tool ${shop.ask_tool})`);
  for (const refused of index.not_listed) {
    console.log(`    not listed  ${refused.name ?? refused.site}  ${refused.url ?? ""}`);
    for (const p of refused.problems) console.log(`                ${p.problem}: ${p.reasons.length} reason(s), first: ${p.reasons[0]}`);
  }
  if (process.env.VERBOSE) console.log(built.output.replace(/^/gm, "    "));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
